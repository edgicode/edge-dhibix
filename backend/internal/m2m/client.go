package m2m

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

const defaultDhibixServiceID = "edge-dhibix"

type Config struct {
	ServerBaseURL string             // e.g. "https://server.edgicode.com"
	ServiceID     string             // e.g. "edge-dhibix"
	KeyID         string             // kid registered with central server
	Algorithm     string             // "RS256" or "EdDSA"
	RSAPrivateKey *rsa.PrivateKey    // RSA keypair generated via Edgicode admin panel
	PrivateKey    ed25519.PrivateKey // Ed25519 key for RFC 7523 private_key_jwt
}

type Client struct {
	cfg        Config
	httpClient *http.Client

	mu        sync.RWMutex
	cachedTok string
	expiresAt time.Time

	adminMu    sync.RWMutex
	adminCache map[string]cachedAdminVerify
}

type cachedAdminVerify struct {
	principal *AdminVerifyResult
	expiresAt time.Time
}

type AdminVerifyResult struct {
	Valid     bool   `json:"valid"`
	AdminID   string `json:"admin_id"`
	Username  string `json:"username"`
	Role      string `json:"role"`
	SessionID string `json:"session_id"`
	Product   string `json:"product"`
}

type CentralQueryRequest struct {
	Action  string         `json:"action"`
	Params  map[string]any `json:"params,omitempty"`
	KID     string         `json:"kid,omitempty"`
	UserID  string         `json:"user_id,omitempty"`
	Email   string         `json:"email,omitempty"`
	Month   string         `json:"month,omitempty"`
	Limit   int            `json:"limit,omitempty"`
	Offset  int            `json:"offset,omitempty"`
	Service string         `json:"service,omitempty"`
}

type CentralQueryResponse struct {
	Success bool   `json:"success"`
	Action  string `json:"action"`
	Data    any    `json:"data,omitempty"`
	Error   string `json:"error,omitempty"`
}

func NewClient(cfg Config) *Client {
	cfg.ServerBaseURL = strings.TrimRight(strings.TrimSpace(cfg.ServerBaseURL), "/")
	if cfg.ServerBaseURL == "" {
		cfg.ServerBaseURL = "https://server.edgicode.com"
	}
	if strings.TrimSpace(cfg.ServiceID) == "" {
		cfg.ServiceID = defaultDhibixServiceID
	}
	if strings.TrimSpace(cfg.Algorithm) == "" {
		if cfg.RSAPrivateKey != nil {
			cfg.Algorithm = "RS256"
		} else if len(cfg.PrivateKey) > 0 {
			cfg.Algorithm = "EdDSA"
		}
	}
	return &Client{
		cfg:        cfg,
		httpClient: &http.Client{Timeout: 15 * time.Second},
		adminCache: make(map[string]cachedAdminVerify),
	}
}

func LoadClientFromEnv() (*Client, error) {
	serverURL := strings.TrimRight(firstNonEmptyEnv("EDGICODE_SERVER_URL"), "/")
	if serverURL == "" {
		serverURL = "https://server.edgicode.com"
	}
	serviceID := firstNonEmptyEnv("M2M_SERVICE_ID")
	if serviceID == "" {
		serviceID = defaultDhibixServiceID
	}
	keyID := firstNonEmptyEnv("M2M_KEY_ID")
	alg := firstNonEmptyEnv("M2M_ALGORITHM")
	rawPriv := firstNonEmptyEnv("M2M_PRIVATE_KEY")

	cfg := Config{
		ServerBaseURL: serverURL,
		ServiceID:     serviceID,
		KeyID:         keyID,
		Algorithm:     alg,
	}
	if rawPriv != "" {
		rsaPriv, edPriv, err := ParsePrivateKey(rawPriv)
		if err != nil {
			return nil, fmt.Errorf("parse M2M_PRIVATE_KEY: %w", err)
		}
		cfg.RSAPrivateKey = rsaPriv
		cfg.PrivateKey = edPriv
	}
	return NewClient(cfg), nil
}

func ParsePrivateKey(raw string) (*rsa.PrivateKey, ed25519.PrivateKey, error) {
	cleaned := strings.ReplaceAll(strings.TrimSpace(raw), "\\n", "\n")
	if cleaned == "" {
		return nil, nil, errors.New("empty private key")
	}
	if block, _ := pem.Decode([]byte(cleaned)); block != nil {
		if rsaPriv, err := x509.ParsePKCS1PrivateKey(block.Bytes); err == nil {
			return rsaPriv, nil, nil
		}
		if keyAny, err := x509.ParsePKCS8PrivateKey(block.Bytes); err == nil {
			switch k := keyAny.(type) {
			case *rsa.PrivateKey:
				return k, nil, nil
			case ed25519.PrivateKey:
				return nil, k, nil
			default:
				return nil, nil, errors.New("unsupported PKCS8 private key type")
			}
		}
		return nil, nil, errors.New("unsupported PEM private key format")
	}
	for _, dec := range []*base64.Encoding{base64.StdEncoding, base64.RawStdEncoding, base64.RawURLEncoding} {
		if rawBytes, err := dec.DecodeString(cleaned); err == nil {
			switch len(rawBytes) {
			case ed25519.SeedSize:
				return nil, ed25519.NewKeyFromSeed(rawBytes), nil
			case ed25519.PrivateKeySize:
				return nil, ed25519.PrivateKey(rawBytes), nil
			}
		}
	}
	return nil, nil, errors.New("unrecognized M2M private key encoding")
}

func (c *Client) Configured() bool {
	return c != nil && (c.cfg.RSAPrivateKey != nil || len(c.cfg.PrivateKey) > 0)
}

// SignProductTokenRS256 creates an RS256 product assertion signed with M2M_PRIVATE_KEY
// for central endpoints such as /api/v1/m2m/admin/verify and /api/v1/m2m/query.
func (c *Client) SignProductTokenRS256(audience string, scopes []string, ttl time.Duration) (string, error) {
	if c == nil || c.cfg.RSAPrivateKey == nil {
		return "", errors.New("RSA M2M private key is not configured")
	}
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	aud := strings.TrimRight(strings.TrimSpace(audience), "/")
	if aud == "" {
		aud = c.cfg.ServerBaseURL
	}
	header := map[string]string{
		"alg": "RS256",
		"typ": "JWT",
	}
	if strings.TrimSpace(c.cfg.KeyID) != "" {
		header["kid"] = strings.TrimSpace(c.cfg.KeyID)
	}
	headerJSON, _ := json.Marshal(header)
	hB64 := base64.RawURLEncoding.EncodeToString(headerJSON)

	now := time.Now().UTC()
	jtiBytes := make([]byte, 16)
	_, _ = rand.Read(jtiBytes)
	claims := map[string]any{
		"iss": c.cfg.ServiceID,
		"sub": c.cfg.ServiceID,
		"aud": aud,
		"jti": base64.RawURLEncoding.EncodeToString(jtiBytes),
		"iat": now.Unix(),
		"exp": now.Add(ttl).Unix(),
	}
	if len(scopes) > 0 {
		claims["scopes"] = scopes
	}
	claimsJSON, _ := json.Marshal(claims)
	cB64 := base64.RawURLEncoding.EncodeToString(claimsJSON)

	signingInput := []byte(hB64 + "." + cB64)
	digest := sha256.Sum256(signingInput)
	sig, err := rsa.SignPKCS1v15(rand.Reader, c.cfg.RSAPrivateKey, crypto.SHA256, digest[:])
	if err != nil {
		return "", err
	}
	return hB64 + "." + cB64 + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

// GetToken returns a valid M2M access token: for RS256 product keys it signs a direct
// product JWT, and for Ed25519 keys it exchanges an RFC 7523 client_assertion at /api/v1/m2m/token.
func (c *Client) GetToken(ctx context.Context, scopes string) (string, error) {
	if !c.Configured() {
		return "", errors.New("M2M client credentials are not configured")
	}
	if c.cfg.RSAPrivateKey != nil && !strings.EqualFold(c.cfg.Algorithm, "EdDSA") {
		return c.SignProductTokenRS256(c.cfg.ServerBaseURL, strings.Fields(scopes), 5*time.Minute)
	}

	c.mu.RLock()
	if c.cachedTok != "" && time.Now().Add(1*time.Minute).Before(c.expiresAt) {
		tok := c.cachedTok
		c.mu.RUnlock()
		return tok, nil
	}
	c.mu.RUnlock()

	c.mu.Lock()
	defer c.mu.Unlock()

	if c.cachedTok != "" && time.Now().Add(1*time.Minute).Before(c.expiresAt) {
		return c.cachedTok, nil
	}

	assertion, err := c.createClientAssertion()
	if err != nil {
		return "", fmt.Errorf("create assertion: %w", err)
	}

	form := url.Values{
		"grant_type":            {"client_credentials"},
		"client_assertion_type": {"urn:ietf:params:oauth:client-assertion-type:jwt-bearer"},
		"client_assertion":      {assertion},
		"client_id":             {c.cfg.ServiceID},
		"audience":              {c.cfg.ServerBaseURL},
	}
	if scopes != "" {
		form.Set("scope", scopes)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.ServerBaseURL+"/api/v1/m2m/token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("exchange token: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return "", fmt.Errorf("token endpoint failed with %d: %s", resp.StatusCode, string(body))
	}

	var tokenRes struct {
		AccessToken string `json:"access_token"`
		TokenType   string `json:"token_type"`
		ExpiresIn   int64  `json:"expires_in"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&tokenRes); err != nil {
		return "", err
	}
	c.cachedTok = tokenRes.AccessToken
	c.expiresAt = time.Now().Add(time.Duration(tokenRes.ExpiresIn) * time.Second)
	return c.cachedTok, nil
}

func (c *Client) createClientAssertion() (string, error) {
	if len(c.cfg.PrivateKey) == 0 {
		return "", errors.New("Ed25519 private key is not configured")
	}
	header := map[string]string{
		"alg": "EdDSA",
		"typ": "JWT",
		"kid": c.cfg.KeyID,
	}
	headerJSON, _ := json.Marshal(header)
	hB64 := base64.RawURLEncoding.EncodeToString(headerJSON)

	now := time.Now().UTC()
	jtiBytes := make([]byte, 16)
	_, _ = rand.Read(jtiBytes)
	claims := map[string]any{
		"iss": c.cfg.ServiceID,
		"sub": c.cfg.ServiceID,
		"aud": c.cfg.ServerBaseURL + "/api/v1/m2m/token",
		"jti": base64.RawURLEncoding.EncodeToString(jtiBytes),
		"iat": now.Unix(),
		"exp": now.Add(2 * time.Minute).Unix(),
	}
	claimsJSON, _ := json.Marshal(claims)
	cB64 := base64.RawURLEncoding.EncodeToString(claimsJSON)

	signingInput := []byte(hB64 + "." + cB64)
	sig := ed25519.Sign(c.cfg.PrivateKey, signingInput)
	sB64 := base64.RawURLEncoding.EncodeToString(sig)
	return hB64 + "." + cB64 + "." + sB64, nil
}

// VerifyAdminToken verifies an Edgicode Central admin session/token through /api/v1/m2m/admin/verify.
func (c *Client) VerifyAdminToken(ctx context.Context, adminToken string) (*AdminVerifyResult, error) {
	tok := strings.TrimSpace(adminToken)
	if tok == "" {
		return nil, errors.New("empty admin token")
	}
	hash := sha256.Sum256([]byte(tok))
	cacheKey := base64.RawURLEncoding.EncodeToString(hash[:])

	c.adminMu.RLock()
	if cached, ok := c.adminCache[cacheKey]; ok && time.Now().Before(cached.expiresAt) {
		res := *cached.principal
		c.adminMu.RUnlock()
		return &res, nil
	}
	c.adminMu.RUnlock()

	m2mTok, err := c.GetToken(ctx, "admin:verify")
	if err != nil {
		return nil, err
	}
	payload, _ := json.Marshal(map[string]string{"token": tok})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.ServerBaseURL+"/api/v1/m2m/admin/verify", bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+m2mTok)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("central admin verify returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	var envelope struct {
		Data AdminVerifyResult `json:"data"`
	}
	var out AdminVerifyResult
	if json.Unmarshal(body, &envelope) == nil && (envelope.Data.AdminID != "" || envelope.Data.Valid) {
		out = envelope.Data
	} else if err := json.Unmarshal(body, &out); err != nil {
		return nil, err
	}
	if !out.Valid {
		return nil, errors.New("central admin token is not valid")
	}

	c.adminMu.Lock()
	c.adminCache[cacheKey] = cachedAdminVerify{
		principal: &out,
		expiresAt: time.Now().Add(30 * time.Second),
	}
	c.adminMu.Unlock()

	copyOut := out
	return &copyOut, nil
}

// QueryCentral sends a bidirectional M2M query to POST /api/v1/m2m/query on Edgicode Central.
func (c *Client) QueryCentral(ctx context.Context, q CentralQueryRequest) (*CentralQueryResponse, error) {
	tok, err := c.GetToken(ctx, "m2m:query")
	if err != nil {
		return nil, err
	}
	payload, err := json.Marshal(q)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.ServerBaseURL+"/api/v1/m2m/query", bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	var out CentralQueryResponse
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, fmt.Errorf("central query (%d): %w", resp.StatusCode, err)
	}
	if resp.StatusCode >= 300 || !out.Success {
		if out.Error != "" {
			return &out, fmt.Errorf("central query (%d): %s", resp.StatusCode, out.Error)
		}
		return &out, fmt.Errorf("central query returned %d", resp.StatusCode)
	}
	return &out, nil
}

type UserProfile struct {
	ID          string `json:"id"`
	Email       string `json:"email"`
	DisplayName string `json:"display_name"`
	AvatarURL   string `json:"avatar_url"`
	Status      string `json:"status"`
}

func (c *Client) GetUserProfile(ctx context.Context, userID string) (*UserProfile, error) {
	tok, err := c.GetToken(ctx, "identity:read")
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/api/v1/users/%s", c.cfg.ServerBaseURL, url.PathEscape(userID)), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return nil, errors.New("user not found")
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("get user profile: status %d", resp.StatusCode)
	}
	var wrapper struct {
		Data UserProfile `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&wrapper); err != nil {
		return nil, err
	}
	return &wrapper.Data, nil
}

func (c *Client) CheckPermission(ctx context.Context, userID, permission, resource string) (bool, error) {
	tok, err := c.GetToken(ctx, "permissions:verify")
	if err != nil {
		return false, err
	}
	payload, _ := json.Marshal(map[string]string{
		"user_id":    userID,
		"permission": permission,
		"resource":   resource,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.ServerBaseURL+"/api/v1/m2m/permissions/check", bytes.NewReader(payload))
	if err != nil {
		return false, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK, nil
}

func (c *Client) ReportSecurityEvent(ctx context.Context, eventType, userID, ipAddress string, meta map[string]any) error {
	tok, err := c.GetToken(ctx, "security:events:write")
	if err != nil {
		return err
	}
	payload, _ := json.Marshal(map[string]any{
		"event_type":  eventType,
		"user_id":     userID,
		"ip_address":  ipAddress,
		"metadata":    meta,
		"occurred_at": time.Now().UTC().Format(time.RFC3339),
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.ServerBaseURL+"/api/v1/risk/events", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("report security event: %d", resp.StatusCode)
	}
	return nil
}
