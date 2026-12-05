// Package centraladmin verifies Edgicode administrator sessions against the
// central identity server (server.edgicode.com).
//
// Administrators sign in only on the central server, which sets the
// edgicode_admin_at cookie on .edgicode.com with Path=/api/v1/admin. This
// product never trusts that cookie by itself: every token is checked with
// POST /api/v1/m2m/admin/verify, authenticated with this product's own RS256
// M2M key. Administrator auth is separate from user auth and never accepts
// user tokens.
package centraladmin

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

const (
	DefaultCookieName = "edgicode_admin_at"
	cacheTTL          = 30 * time.Second
	maxCacheEntries   = 4096
)

var (
	ErrUnauthenticated = errors.New("administrator authentication required")
	ErrNotConfigured   = errors.New("central administrator verification is not configured")
)

// Admin is the verified administrator principal.
type Admin struct {
	AdminID   string `json:"admin_id"`
	Username  string `json:"username"`
	Role      string `json:"role"`
	SessionID string `json:"session_id"`
}

// Roles allowed to change data. auditor is read-only.
func (a Admin) CanWrite() bool { return a.Role == "super_admin" || a.Role == "admin" }

type Config struct {
	ServerURL  string // e.g. https://server.edgicode.com
	ServiceKey string // product M2M service key registered in Company Admin
	PrivateKey string // PEM RSA private key for ServiceKey
	CookieName string
}

// ConfigFromEnv reads EDGICODE_SERVER_URL, EDGICODE_M2M_SERVICE_KEY,
// EDGICODE_M2M_PRIVATE_KEY and ADMIN_COOKIE_NAME.
func ConfigFromEnv() Config {
	return Config{
		ServerURL:  strings.TrimRight(envOr("EDGICODE_SERVER_URL", "https://server.edgicode.com"), "/"),
		ServiceKey: strings.TrimSpace(os.Getenv("EDGICODE_M2M_SERVICE_KEY")),
		PrivateKey: strings.ReplaceAll(strings.TrimSpace(os.Getenv("EDGICODE_M2M_PRIVATE_KEY")), `\n`, "\n"),
		CookieName: envOr("ADMIN_COOKIE_NAME", DefaultCookieName),
	}
}

func envOr(k, d string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return d
}

type cached struct {
	admin Admin
	until time.Time
}

type Verifier struct {
	cfg    Config
	key    *rsa.PrivateKey
	client *http.Client
	now    func() time.Time

	mu    sync.Mutex
	cache map[[32]byte]cached
}

// New returns a Verifier. A Verifier without M2M credentials rejects every
// request with ErrNotConfigured, so admin routes fail closed.
func New(cfg Config) (*Verifier, error) {
	if cfg.CookieName == "" {
		cfg.CookieName = DefaultCookieName
	}
	v := &Verifier{cfg: cfg, client: &http.Client{Timeout: 10 * time.Second}, now: time.Now, cache: map[[32]byte]cached{}}
	if cfg.ServiceKey == "" || cfg.PrivateKey == "" {
		return v, nil
	}
	key, err := parseRSAPrivateKey(cfg.PrivateKey)
	if err != nil {
		return nil, err
	}
	v.key = key
	return v, nil
}

func (v *Verifier) Configured() bool { return v != nil && v.key != nil }

func parseRSAPrivateKey(pemStr string) (*rsa.PrivateKey, error) {
	block, _ := pem.Decode([]byte(pemStr))
	if block == nil {
		return nil, errors.New("EDGICODE_M2M_PRIVATE_KEY is not valid PEM")
	}
	if k, err := x509.ParsePKCS1PrivateKey(block.Bytes); err == nil {
		return k, nil
	}
	k, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, fmt.Errorf("parse EDGICODE_M2M_PRIVATE_KEY: %w", err)
	}
	rk, ok := k.(*rsa.PrivateKey)
	if !ok {
		return nil, errors.New("EDGICODE_M2M_PRIVATE_KEY must be an RSA key")
	}
	return rk, nil
}

func (v *Verifier) m2mToken() (string, error) {
	now := v.now().UTC()
	jti := make([]byte, 16)
	_, _ = rand.Read(jti)
	header, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT"})
	claims, _ := json.Marshal(map[string]any{
		"iss": v.cfg.ServiceKey, "sub": v.cfg.ServiceKey, "aud": v.cfg.ServerURL,
		"scopes": []string{"admin:verify"}, "iat": now.Unix(), "exp": now.Add(2 * time.Minute).Unix(),
		"jti": base64.RawURLEncoding.EncodeToString(jti),
	})
	unsigned := base64.RawURLEncoding.EncodeToString(header) + "." + base64.RawURLEncoding.EncodeToString(claims)
	digest := sha256.Sum256([]byte(unsigned))
	sig, err := rsa.SignPKCS1v15(rand.Reader, v.key, crypto.SHA256, digest[:])
	if err != nil {
		return "", err
	}
	return unsigned + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

// TokenFromRequest returns the admin token from the admin cookie or an
// Authorization: Bearer header.
func (v *Verifier) TokenFromRequest(r *http.Request) string {
	if c, err := r.Cookie(v.cfg.CookieName); err == nil && strings.TrimSpace(c.Value) != "" {
		return strings.TrimSpace(c.Value)
	}
	if h := strings.TrimSpace(r.Header.Get("Authorization")); len(h) > 7 && strings.EqualFold(h[:7], "Bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

// Verify checks an admin token with the central server. Positive results are
// cached for 30 seconds; failures are never cached.
func (v *Verifier) Verify(ctx context.Context, token string) (Admin, error) {
	if !v.Configured() {
		return Admin{}, ErrNotConfigured
	}
	token = strings.TrimSpace(token)
	if token == "" || len(token) > 8192 {
		return Admin{}, ErrUnauthenticated
	}
	key := sha256.Sum256([]byte(token))
	now := v.now()
	v.mu.Lock()
	if c, ok := v.cache[key]; ok && now.Before(c.until) {
		v.mu.Unlock()
		return c.admin, nil
	}
	v.mu.Unlock()

	m2m, err := v.m2mToken()
	if err != nil {
		return Admin{}, err
	}
	body, _ := json.Marshal(map[string]string{"token": token})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, v.cfg.ServerURL+"/api/v1/m2m/admin/verify", bytes.NewReader(body))
	if err != nil {
		return Admin{}, err
	}
	req.Header.Set("Authorization", "Bearer "+m2m)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	res, err := v.client.Do(req)
	if err != nil {
		return Admin{}, fmt.Errorf("central admin verify: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden {
		return Admin{}, ErrUnauthenticated
	}
	var env struct {
		Success bool `json:"success"`
		Data    struct {
			Valid bool `json:"valid"`
			Admin
		} `json:"data"`
	}
	if res.StatusCode != http.StatusOK || json.NewDecoder(res.Body).Decode(&env) != nil {
		return Admin{}, fmt.Errorf("central admin verify: unexpected status %d", res.StatusCode)
	}
	if !env.Data.Valid || env.Data.AdminID == "" || env.Data.Role == "" {
		return Admin{}, ErrUnauthenticated
	}
	adm := env.Data.Admin
	v.mu.Lock()
	if len(v.cache) >= maxCacheEntries {
		v.cache = map[[32]byte]cached{}
	}
	v.cache[key] = cached{admin: adm, until: now.Add(cacheTTL)}
	v.mu.Unlock()
	return adm, nil
}

type ctxKey struct{}

func WithAdmin(ctx context.Context, a Admin) context.Context { return context.WithValue(ctx, ctxKey{}, a) }

func FromContext(ctx context.Context) (Admin, bool) {
	a, ok := ctx.Value(ctxKey{}).(Admin)
	return a, ok
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "error": map[string]string{"code": code, "message": msg}})
}

// Middleware requires a centrally verified administrator. Unsafe methods
// additionally require a write role (super_admin or admin).
func (v *Verifier) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		adm, err := v.Verify(r.Context(), v.TokenFromRequest(r))
		switch {
		case errors.Is(err, ErrNotConfigured):
			writeErr(w, http.StatusServiceUnavailable, "ADMIN_AUTH_UNAVAILABLE", "Administrator sign-in is not configured for this service.")
			return
		case errors.Is(err, ErrUnauthenticated):
			writeErr(w, http.StatusUnauthorized, "UNAUTHORIZED", "Administrator authentication required.")
			return
		case err != nil:
			writeErr(w, http.StatusBadGateway, "ADMIN_AUTH_UPSTREAM", "Unable to verify administrator session right now.")
			return
		}
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
		default:
			if !adm.CanWrite() {
				writeErr(w, http.StatusForbidden, "FORBIDDEN", "Your administrator role is read-only.")
				return
			}
		}
		next.ServeHTTP(w, r.WithContext(WithAdmin(r.Context(), adm)))
	})
}

// MeHandler answers GET /api/v1/admin/auth/me for this product.
func MeHandler(w http.ResponseWriter, r *http.Request) {
	adm, _ := FromContext(r.Context())
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": map[string]any{"admin": adm}})
}
