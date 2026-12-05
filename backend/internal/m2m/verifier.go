package m2m

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

type contextKey string

const claimsContextKey contextKey = "m2m_claims"

var (
	ErrMissingToken    = errors.New("missing bearer token")
	ErrInvalidToken    = errors.New("invalid m2m token")
	ErrTokenExpired    = errors.New("m2m token expired")
	ErrInvalidIssuer   = errors.New("invalid m2m token issuer")
	ErrInvalidAudience = errors.New("invalid m2m token audience")
	ErrMissingScope    = errors.New("insufficient m2m scope")
)

type CentralVerifierConfig struct {
	JWKSURL            string
	PublicKeyURL       string
	StaticPublicKeyPEM string
	AllowedIssuers     []string
	AllowedAudiences   []string
	CacheTTL           time.Duration
	HTTPClient         *http.Client
}

type TokenHeader struct {
	Alg string `json:"alg"`
	Typ string `json:"typ"`
	Kid string `json:"kid"`
}

// AudienceList accepts either a single JWT string audience or an array of strings.
type AudienceList []string

func (a *AudienceList) UnmarshalJSON(data []byte) error {
	trimmed := strings.TrimSpace(string(data))
	if trimmed == "" || trimmed == "null" {
		*a = nil
		return nil
	}
	var single string
	if err := json.Unmarshal(data, &single); err == nil {
		if s := strings.TrimSpace(single); s != "" {
			*a = AudienceList{s}
		}
		return nil
	}
	var multi []string
	if err := json.Unmarshal(data, &multi); err != nil {
		return err
	}
	out := make([]string, 0, len(multi))
	for _, item := range multi {
		if s := strings.TrimSpace(item); s != "" {
			out = append(out, s)
		}
	}
	*a = AudienceList(out)
	return nil
}

type TokenClaims struct {
	Issuer    string       `json:"iss"`
	Subject   string       `json:"sub"`
	Audience  AudienceList `json:"aud"`
	Scopes    []string     `json:"scopes,omitempty"`
	Scope     string       `json:"scope,omitempty"`
	IssuedAt  int64        `json:"iat"`
	NotBefore int64        `json:"nbf,omitempty"`
	ExpiresAt int64        `json:"exp"`
	JWTID     string       `json:"jti"`
}

func (c *TokenClaims) AllScopes() []string {
	if c == nil {
		return nil
	}
	seen := make(map[string]struct{}, len(c.Scopes))
	var out []string
	add := func(s string) {
		s = strings.TrimSpace(s)
		if s == "" {
			return
		}
		if _, ok := seen[s]; ok {
			return
		}
		seen[s] = struct{}{}
		out = append(out, s)
	}
	for _, s := range c.Scopes {
		add(s)
	}
	for _, s := range strings.Fields(c.Scope) {
		add(s)
	}
	return out
}

func (c *TokenClaims) HasAnyScope(required ...string) bool {
	if c == nil || len(required) == 0 {
		return false
	}
	granted := c.AllScopes()
	for _, req := range required {
		req = strings.TrimSpace(req)
		if req == "" || req == "*" {
			continue
		}
		for _, g := range granted {
			// Explicitly do not treat "*" as wildcard permission grant.
			if g == req {
				return true
			}
		}
	}
	return false
}

type jwkItem struct {
	Kty string `json:"kty"`
	Kid string `json:"kid"`
	Use string `json:"use"`
	Alg string `json:"alg"`
	N   string `json:"n"`
	E   string `json:"e"`
}

type jwksPayload struct {
	Keys []jwkItem `json:"keys"`
}

type CentralVerifier struct {
	jwksURL          string
	publicKeyURL     string
	staticKey        *rsa.PublicKey
	allowedIssuers   map[string]struct{}
	allowedAudiences map[string]struct{}
	cacheTTL         time.Duration
	httpClient       *http.Client

	mu        sync.RWMutex
	keysByKID map[string]*rsa.PublicKey
	anyKeys   []*rsa.PublicKey
	lastFetch time.Time
}

func LoadCentralVerifierFromEnv() *CentralVerifier {
	baseURL := strings.TrimRight(strings.TrimSpace(os.Getenv("EDGICODE_SERVER_URL")), "/")
	if baseURL == "" {
		baseURL = "https://server.edgicode.com"
	}
	jwksURL := strings.TrimSpace(os.Getenv("M2M_JWKS_URL"))
	if jwksURL == "" {
		jwksURL = baseURL + "/api/v1/m2m/jwks.json"
	}
	pubKeyURL := strings.TrimSpace(os.Getenv("M2M_PUBLIC_KEY_URL"))
	if pubKeyURL == "" {
		pubKeyURL = baseURL + "/api/v1/m2m/public-key"
	}
	staticPEM := firstNonEmptyEnv("M2M_CENTRAL_PUBLIC_KEY", "CENTRAL_M2M_PUBLIC_KEY", "EDGICODE_M2M_PUBLIC_KEY")
	var issuers []string
	if raw := strings.TrimSpace(os.Getenv("M2M_ALLOWED_ISSUERS")); raw != "" {
		issuers = splitCSV(raw)
	} else if raw := strings.TrimSpace(os.Getenv("M2M_ISSUER")); raw != "" {
		issuers = splitCSV(raw)
	} else if raw := strings.TrimSpace(os.Getenv("JWT_ISSUER")); raw != "" {
		issuers = splitCSV(raw)
	} else {
		issuers = []string{"https://server.edgicode.com"}
	}
	audiences := splitCSV(strings.TrimSpace(os.Getenv("M2M_AUDIENCE")))
	if len(audiences) == 0 {
		if svc := strings.TrimSpace(os.Getenv("M2M_SERVICE_ID")); svc != "" {
			audiences = []string{svc}
		} else {
			audiences = []string{"edge-dhibix", "dhibix-api.edgicode.com", "https://dhibix-api.edgicode.com"}
		}
	}
	return NewCentralVerifier(CentralVerifierConfig{
		JWKSURL:            jwksURL,
		PublicKeyURL:       pubKeyURL,
		StaticPublicKeyPEM: staticPEM,
		AllowedIssuers:     issuers,
		AllowedAudiences:   audiences,
		CacheTTL:           time.Hour,
	})
}

func NewCentralVerifier(cfg CentralVerifierConfig) *CentralVerifier {
	cacheTTL := cfg.CacheTTL
	if cacheTTL <= 0 {
		cacheTTL = time.Hour
	}
	client := cfg.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 8 * time.Second}
	}
	var staticKey *rsa.PublicKey
	if pemText := strings.TrimSpace(cfg.StaticPublicKeyPEM); pemText != "" {
		if parsed, err := ParseRSAPublicKeyPEM(pemText); err == nil {
			staticKey = parsed
		}
	}
	issuers := make(map[string]struct{})
	for _, iss := range cfg.AllowedIssuers {
		norm := strings.TrimRight(strings.TrimSpace(iss), "/")
		if norm != "" {
			issuers[norm] = struct{}{}
		}
	}
	audiences := make(map[string]struct{})
	for _, aud := range cfg.AllowedAudiences {
		norm := strings.TrimRight(strings.TrimSpace(aud), "/")
		if norm != "" {
			audiences[norm] = struct{}{}
		}
	}
	return &CentralVerifier{
		jwksURL:          strings.TrimSpace(cfg.JWKSURL),
		publicKeyURL:     strings.TrimSpace(cfg.PublicKeyURL),
		staticKey:        staticKey,
		allowedIssuers:   issuers,
		allowedAudiences: audiences,
		cacheTTL:         cacheTTL,
		httpClient:       client,
		keysByKID:        make(map[string]*rsa.PublicKey),
	}
}

func ParseRSAPublicKeyPEM(pemStr string) (*rsa.PublicKey, error) {
	cleaned := strings.ReplaceAll(strings.TrimSpace(pemStr), "\\n", "\n")
	block, _ := pem.Decode([]byte(cleaned))
	if block == nil {
		return nil, errors.New("invalid PEM block")
	}
	if pubAny, err := x509.ParsePKIXPublicKey(block.Bytes); err == nil {
		rsaPub, ok := pubAny.(*rsa.PublicKey)
		if !ok {
			return nil, errors.New("not an RSA public key")
		}
		return rsaPub, nil
	}
	if rsaPub, err := x509.ParsePKCS1PublicKey(block.Bytes); err == nil {
		return rsaPub, nil
	}
	return nil, errors.New("unsupported RSA public key encoding")
}

func (v *CentralVerifier) VerifyToken(ctx context.Context, tokenStr string, requiredScopes ...string) (*TokenClaims, int, error) {
	if v == nil {
		return nil, http.StatusUnauthorized, ErrInvalidToken
	}
	tok := strings.TrimSpace(tokenStr)
	if tok == "" {
		return nil, http.StatusUnauthorized, ErrMissingToken
	}
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		return nil, http.StatusUnauthorized, ErrInvalidToken
	}
	hdrBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, http.StatusUnauthorized, ErrInvalidToken
	}
	var hdr TokenHeader
	if err := json.Unmarshal(hdrBytes, &hdr); err != nil {
		return nil, http.StatusUnauthorized, ErrInvalidToken
	}
	if strings.ToUpper(strings.TrimSpace(hdr.Alg)) != "RS256" {
		return nil, http.StatusUnauthorized, fmt.Errorf("%w: unsupported alg %s", ErrInvalidToken, hdr.Alg)
	}
	claimsBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, http.StatusUnauthorized, ErrInvalidToken
	}
	var claims TokenClaims
	if err := json.Unmarshal(claimsBytes, &claims); err != nil {
		return nil, http.StatusUnauthorized, ErrInvalidToken
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return nil, http.StatusUnauthorized, ErrInvalidToken
	}

	keys, err := v.resolveKeys(ctx, strings.TrimSpace(hdr.Kid))
	if err != nil || len(keys) == 0 {
		return nil, http.StatusUnauthorized, fmt.Errorf("%w: %v", ErrInvalidToken, err)
	}

	signingInput := []byte(parts[0] + "." + parts[1])
	digest := sha256.Sum256(signingInput)
	verified := false
	for _, pub := range keys {
		if pub == nil {
			continue
		}
		if rsa.VerifyPKCS1v15(pub, crypto.SHA256, digest[:], sig) == nil {
			verified = true
			break
		}
	}
	if !verified {
		return nil, http.StatusUnauthorized, ErrInvalidToken
	}

	now := time.Now().Unix()
	if claims.ExpiresAt <= 0 || now > claims.ExpiresAt+30 {
		return nil, http.StatusUnauthorized, ErrTokenExpired
	}
	if claims.NotBefore > 0 && now+30 < claims.NotBefore {
		return nil, http.StatusUnauthorized, ErrInvalidToken
	}

	if len(v.allowedIssuers) > 0 {
		iss := strings.TrimRight(strings.TrimSpace(claims.Issuer), "/")
		if _, ok := v.allowedIssuers[iss]; !ok {
			return nil, http.StatusUnauthorized, ErrInvalidIssuer
		}
	}

	if len(v.allowedAudiences) > 0 {
		audMatched := false
		for _, aud := range claims.Audience {
			norm := strings.TrimRight(strings.TrimSpace(aud), "/")
			if _, ok := v.allowedAudiences[norm]; ok {
				audMatched = true
				break
			}
		}
		if !audMatched {
			return nil, http.StatusUnauthorized, ErrInvalidAudience
		}
	}

	if len(requiredScopes) > 0 && !claims.HasAnyScope(requiredScopes...) {
		return nil, http.StatusForbidden, ErrMissingScope
	}

	return &claims, http.StatusOK, nil
}

func (v *CentralVerifier) VerifyRequest(r *http.Request, requiredScopes ...string) (*TokenClaims, int, error) {
	if r == nil {
		return nil, http.StatusUnauthorized, ErrMissingToken
	}
	authz := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(authz) < 8 || !strings.EqualFold(authz[:7], "Bearer ") {
		return nil, http.StatusUnauthorized, ErrMissingToken
	}
	return v.VerifyToken(r.Context(), strings.TrimSpace(authz[7:]), requiredScopes...)
}

func WithClaims(ctx context.Context, claims *TokenClaims) context.Context {
	return context.WithValue(ctx, claimsContextKey, claims)
}

func ClaimsFromContext(ctx context.Context) (*TokenClaims, bool) {
	claims, ok := ctx.Value(claimsContextKey).(*TokenClaims)
	return claims, ok && claims != nil
}

func (v *CentralVerifier) resolveKeys(ctx context.Context, kid string) ([]*rsa.PublicKey, error) {
	v.mu.RLock()
	fresh := !v.lastFetch.IsZero() && time.Since(v.lastFetch) < v.cacheTTL
	var out []*rsa.PublicKey
	if fresh {
		if kid != "" {
			if k, ok := v.keysByKID[kid]; ok {
				out = []*rsa.PublicKey{k}
			}
		}
		if len(out) == 0 && len(v.anyKeys) > 0 {
			out = append([]*rsa.PublicKey(nil), v.anyKeys...)
		}
	}
	v.mu.RUnlock()
	if len(out) > 0 {
		return out, nil
	}

	if err := v.refreshKeys(ctx); err == nil {
		v.mu.RLock()
		if kid != "" {
			if k, ok := v.keysByKID[kid]; ok {
				out = []*rsa.PublicKey{k}
			}
		}
		if len(out) == 0 && len(v.anyKeys) > 0 {
			out = append([]*rsa.PublicKey(nil), v.anyKeys...)
		}
		v.mu.RUnlock()
		if len(out) > 0 {
			return out, nil
		}
	}

	if v.staticKey != nil {
		return []*rsa.PublicKey{v.staticKey}, nil
	}

	return nil, errors.New("no rsa verification keys available")
}

func (v *CentralVerifier) refreshKeys(ctx context.Context) error {
	byKID := make(map[string]*rsa.PublicKey)
	var all []*rsa.PublicKey

	if v.jwksURL != "" {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, v.jwksURL, nil)
		if err == nil {
			req.Header.Set("Accept", "application/json")
			resp, doErr := v.httpClient.Do(req)
			if doErr == nil {
				body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
				_ = resp.Body.Close()
				if resp.StatusCode == http.StatusOK {
					var doc jwksPayload
					if json.Unmarshal(body, &doc) == nil {
						for _, item := range doc.Keys {
							if item.Kty != "RSA" {
								continue
							}
							pub, kErr := parseRSAJWK(item)
							if kErr != nil {
								continue
							}
							if item.Kid != "" {
								byKID[item.Kid] = pub
							}
							all = append(all, pub)
						}
					}
				}
			}
		}
	}

	if len(all) == 0 && v.publicKeyURL != "" {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, v.publicKeyURL, nil)
		if err == nil {
			resp, doErr := v.httpClient.Do(req)
			if doErr == nil {
				body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
				_ = resp.Body.Close()
				if resp.StatusCode == http.StatusOK {
					if pub, pErr := ParseRSAPublicKeyPEM(string(body)); pErr == nil {
						all = append(all, pub)
					}
				}
			}
		}
	}

	if len(all) == 0 {
		return errors.New("unable to fetch central RSA public keys")
	}

	v.mu.Lock()
	v.keysByKID = byKID
	v.anyKeys = all
	v.lastFetch = time.Now()
	v.mu.Unlock()
	return nil
}

func parseRSAJWK(k jwkItem) (*rsa.PublicKey, error) {
	nBytes, err := base64.RawURLEncoding.DecodeString(k.N)
	if err != nil {
		return nil, err
	}
	eBytes, err := base64.RawURLEncoding.DecodeString(k.E)
	if err != nil {
		return nil, err
	}
	var eInt int
	for _, b := range eBytes {
		eInt = (eInt << 8) | int(b)
	}
	if eInt <= 0 {
		return nil, errors.New("invalid RSA exponent")
	}
	return &rsa.PublicKey{
		N: new(big.Int).SetBytes(nBytes),
		E: eInt,
	}, nil
}

func firstNonEmptyEnv(keys ...string) string {
	for _, k := range keys {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
	}
	return ""
}

func splitCSV(raw string) []string {
	var out []string
	for _, item := range strings.Split(raw, ",") {
		if s := strings.TrimSpace(item); s != "" {
			out = append(out, s)
		}
	}
	return out
}
