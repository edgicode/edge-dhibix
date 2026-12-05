package auth

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
)

type userContextKey struct{}

// AudienceClaim accepts either a single JSON string or an array of strings per RFC 7519 / RFC 7662.
type AudienceClaim []string

func (a *AudienceClaim) UnmarshalJSON(data []byte) error {
	trimmed := strings.TrimSpace(string(data))
	if trimmed == "" || trimmed == "null" {
		*a = nil
		return nil
	}
	var single string
	if err := json.Unmarshal(data, &single); err == nil {
		if s := strings.TrimSpace(single); s != "" {
			*a = AudienceClaim{s}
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
	*a = AudienceClaim(out)
	return nil
}

type User struct {
	ID            string   `json:"sub"`
	Email         string   `json:"email"`
	DisplayName   string   `json:"name,omitempty"`
	SessionID     string   `json:"sid"`
	Scopes        []string `json:"scopes,omitempty"`
	EnforceScopes bool     `json:"-"`
}

func (u User) HasScope(required string) bool {
	req := strings.TrimSpace(required)
	if req == "" {
		return true
	}
	for _, s := range u.Scopes {
		if strings.EqualFold(strings.TrimSpace(s), req) {
			return true
		}
	}
	return false
}

type JWTClaims struct {
	Sub       string        `json:"sub"`
	Email     string        `json:"email"`
	Name      string        `json:"name"`
	SessionID string        `json:"sid"`
	Iss       string        `json:"iss"`
	Aud       AudienceClaim `json:"aud"`
	Scope     string        `json:"scope"`
	Exp       int64         `json:"exp"`
	Nbf       int64         `json:"nbf"`
}

type JWTHeader struct {
	Alg string `json:"alg"`
	Kid string `json:"kid"`
	Typ string `json:"typ"`
}

var (
	ErrUnauthorized        = errors.New("authentication failed")
	ErrForbiddenAudience   = errors.New("token audience is not valid for dhibix-api")
	ErrIdentityUnavailable = errors.New("central authentication service unavailable")
)

const (
	introspectionCacheTTL        = 15 * time.Second
	maxIntrospectionCacheEntries = 4096
)

type cachedIntrospection struct {
	user  User
	until time.Time
}

type introspectionCache struct {
	mu      sync.RWMutex
	entries map[[32]byte]cachedIntrospection
}

var oauthIntrospectionCache = &introspectionCache{
	entries: make(map[[32]byte]cachedIntrospection),
}

func (c *introspectionCache) get(key [32]byte, now time.Time) (User, bool) {
	c.mu.RLock()
	entry, ok := c.entries[key]
	c.mu.RUnlock()
	if !ok || !now.Before(entry.until) {
		return User{}, false
	}
	return cloneUser(entry.user), true
}

func (c *introspectionCache) set(key [32]byte, user User, until time.Time, now time.Time) {
	if !until.After(now) {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.entries) >= maxIntrospectionCacheEntries {
		for k, entry := range c.entries {
			if !now.Before(entry.until) {
				delete(c.entries, k)
			}
		}
		if len(c.entries) >= maxIntrospectionCacheEntries {
			c.entries = make(map[[32]byte]cachedIntrospection)
		}
	}
	c.entries[key] = cachedIntrospection{
		user:  cloneUser(user),
		until: until,
	}
}

func cloneUser(u User) User {
	if u.Scopes != nil {
		u.Scopes = append([]string(nil), u.Scopes...)
	}
	return u
}

func introspectionCacheKey(introspectURL, clientID string, allowedAudiences []string, accessToken string) [32]byte {
	raw := introspectURL + "\x00" + clientID + "\x00" + strings.Join(allowedAudiences, ",") + "\x00" + accessToken
	return sha256.Sum256([]byte(raw))
}

func WithUser(ctx context.Context, user User) context.Context {
	return context.WithValue(ctx, userContextKey{}, user)
}

func UserFrom(ctx context.Context) (User, bool) {
	u, ok := ctx.Value(userContextKey{}).(User)
	return u, ok
}

type Authenticator struct {
	KeySet                 *KeySet
	CentralBaseURL         string
	Issuer                 string
	IntrospectURL          string
	IntrospectClientID     string
	IntrospectClientSecret string
	AllowedAudiences       []string
	RequireIntrospection   bool
}

func NewAuthenticator(keySet *KeySet, centralBaseURL, issuer, introspectURL, introspectClientID, introspectClientSecret string, allowedAudiences []string, requireIntrospection bool) *Authenticator {
	base := strings.TrimRight(strings.TrimSpace(centralBaseURL), "/")
	if base == "" {
		base = centralBaseURLFromEnv()
	}
	if strings.TrimSpace(issuer) == "" {
		issuer = base
	}
	if len(allowedAudiences) == 0 {
		allowedAudiences = allowedOAuthAudiencesFromEnv()
	}
	return &Authenticator{
		KeySet:                 keySet,
		CentralBaseURL:         base,
		Issuer:                 issuer,
		IntrospectURL:          strings.TrimSpace(introspectURL),
		IntrospectClientID:     strings.TrimSpace(introspectClientID),
		IntrospectClientSecret: strings.TrimSpace(introspectClientSecret),
		AllowedAudiences:       allowedAudiences,
		RequireIntrospection:   requireIntrospection,
	}
}

func (a *Authenticator) AuthenticateRequest(r *http.Request) (User, error) {
	var user User
	var err error

	if contextToken := strings.TrimSpace(r.Header.Get("X-Account-Context")); contextToken != "" {
		user, err = verifyAccountContext(r, a.baseURL(), contextToken)
		if err == nil && strings.TrimSpace(r.Header.Get("Authorization")) != "" {
			bearer := extractBearerToken(r)
			if bearer == "" {
				err = errors.New("invalid bearer token")
			} else {
				var bearerUser User
				bearerUser, err = a.verifyBearerCredential(r, bearer)
				if err == nil && bearerUser.ID != user.ID {
					err = errors.New("account context and bearer token do not match")
				}
				if err == nil {
					if user.Email == "" {
						user.Email = bearerUser.Email
					}
					if user.DisplayName == "" {
						user.DisplayName = bearerUser.DisplayName
					}
				}
			}
		}
		return user, err
	}

	tokenStr := extractBearerToken(r)
	if tokenStr == "" {
		return User{}, ErrUnauthorized
	}
	return a.verifyBearerCredential(r, tokenStr)
}

func (a *Authenticator) baseURL() string {
	if a != nil && strings.TrimSpace(a.CentralBaseURL) != "" {
		return strings.TrimRight(strings.TrimSpace(a.CentralBaseURL), "/")
	}
	return centralBaseURLFromEnv()
}

func (a *Authenticator) audiences() []string {
	if a != nil && len(a.AllowedAudiences) > 0 {
		return a.AllowedAudiences
	}
	return allowedOAuthAudiencesFromEnv()
}

func (a *Authenticator) verifyBearerCredential(r *http.Request, tokenStr string) (User, error) {
	if strings.Count(tokenStr, ".") == 2 {
		var keySet *KeySet
		var issuer string
		if a != nil {
			keySet = a.KeySet
			issuer = a.Issuer
		}
		return verifyToken(tokenStr, keySet, issuer, a.audiences())
	}
	return a.verifyOAuthAccessToken(r, tokenStr)
}

func extractBearerToken(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if strings.HasPrefix(strings.ToLower(h), "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

func verifyToken(tok string, keySet *KeySet, expectedIss string, allowedAudiences []string) (User, error) {
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		return User{}, errors.New("malformed jwt")
	}

	headerBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return User{}, errors.New("invalid jwt header")
	}
	var header JWTHeader
	if err := json.Unmarshal(headerBytes, &header); err != nil {
		return User{}, errors.New("invalid header json")
	}

	pubKey, err := keySet.GetPublicKey(header.Kid)
	if err != nil {
		return User{}, err
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return User{}, errors.New("invalid payload base64")
	}
	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return User{}, errors.New("invalid signature base64")
	}

	signingInput := []byte(parts[0] + "." + parts[1])
	if err := verifySignature(pubKey, header.Alg, signingInput, sigBytes); err != nil {
		return User{}, errors.New("signature verification failed")
	}

	var claims JWTClaims
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return User{}, errors.New("invalid claims json")
	}

	if strings.TrimSpace(claims.Sub) == "" {
		return User{}, errors.New("token omitted subject")
	}

	now := time.Now().Unix()
	if claims.Exp != 0 && now > claims.Exp {
		return User{}, errors.New("token expired")
	}
	if claims.Nbf != 0 && now < claims.Nbf {
		return User{}, errors.New("token not yet valid")
	}

	if expectedIss != "" && claims.Iss != "" && claims.Iss != expectedIss {
		if !(expectedIss == "https://server.edgicode.com" && claims.Iss == "https://accounts.edgicode.com") {
			return User{}, errors.New("invalid issuer")
		}
	}

	if len(claims.Aud) > 0 {
		if !hasMatchingAudience(claims.Aud, allowedAudiences) {
			return User{}, ErrForbiddenAudience
		}
	}

	var scopes []string
	enforceScopes := false
	if strings.TrimSpace(claims.Scope) != "" {
		scopes = strings.Fields(claims.Scope)
		enforceScopes = true
	}

	return User{
		ID:            strings.TrimSpace(claims.Sub),
		Email:         strings.ToLower(strings.TrimSpace(claims.Email)),
		DisplayName:   strings.TrimSpace(claims.Name),
		SessionID:     strings.TrimSpace(claims.SessionID),
		Scopes:        scopes,
		EnforceScopes: enforceScopes,
	}, nil
}

func verifySignature(pub crypto.PublicKey, alg string, msg, sig []byte) error {
	switch alg {
	case "EdDSA":
		edKey, ok := pub.(ed25519.PublicKey)
		if !ok || !ed25519.Verify(edKey, msg, sig) {
			return errors.New("eddsa invalid")
		}
		return nil
	case "RS256":
		rsaKey, ok := pub.(*rsa.PublicKey)
		if !ok {
			return errors.New("key is not rsa")
		}
		h := sha256.Sum256(msg)
		return rsa.VerifyPKCS1v15(rsaKey, crypto.SHA256, h[:], sig)
	case "ES256":
		ecKey, ok := pub.(*ecdsa.PublicKey)
		if !ok {
			return errors.New("key is not ecdsa")
		}
		if len(sig) != 64 {
			return errors.New("invalid es256 signature length")
		}
		r := new(big.Int).SetBytes(sig[:32])
		s := new(big.Int).SetBytes(sig[32:])
		h := sha256.Sum256(msg)
		if !ecdsa.Verify(ecKey, h[:], r, s) {
			return errors.New("es256 invalid")
		}
		return nil
	default:
		return fmt.Errorf("unsupported alg %s", alg)
	}
}

// verifyAccountContext delegates opaque context validation to Edgicode Central
// and enriches the User with profile/email details from /api/v1/auth/me.
func verifyAccountContext(r *http.Request, centralBase, contextToken string) (User, error) {
	httpClient := &http.Client{Timeout: 8 * time.Second}

	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, centralBase+"/api/v1/session/current", nil)
	if err != nil {
		return User{}, err
	}
	req.Header.Set("X-Account-Context", contextToken)
	req.Header.Set("Accept", "application/json")
	if cookie, err := r.Cookie("edgicode_bsid"); err == nil && cookie.Value != "" {
		req.AddCookie(cookie)
	}

	resp, err := httpClient.Do(req)
	if err != nil {
		return User{}, fmt.Errorf("%w: %v", ErrIdentityUnavailable, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 500 {
		return User{}, fmt.Errorf("%w: session endpoint returned status %d", ErrIdentityUnavailable, resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		return User{}, errors.New("account context rejected")
	}

	var payload map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return User{}, errors.New("invalid central authentication response")
	}
	data, _ := payload["data"].(map[string]any)
	userID := fmt.Sprint(data["user_id"])
	sessionID := fmt.Sprint(data["id"])
	if userID == "" || userID == "<nil>" || sessionID == "" || sessionID == "<nil>" {
		return User{}, errors.New("central response omitted session identity")
	}
	if mustChange, _ := data["must_change_password"].(bool); mustChange {
		return User{}, errors.New("password change required")
	}

	user := User{
		ID:        userID,
		SessionID: sessionID,
	}

	meReq, err := http.NewRequestWithContext(r.Context(), http.MethodGet, centralBase+"/api/v1/auth/me", nil)
	if err != nil {
		return User{}, err
	}
	meReq.Header.Set("X-Account-Context", contextToken)
	meReq.Header.Set("Accept", "application/json")
	if cookie, err := r.Cookie("edgicode_bsid"); err == nil && cookie.Value != "" {
		meReq.AddCookie(cookie)
	}

	meResp, err := httpClient.Do(meReq)
	if err != nil {
		return User{}, fmt.Errorf("%w: %v", ErrIdentityUnavailable, err)
	}
	defer meResp.Body.Close()

	if meResp.StatusCode >= 500 {
		return User{}, fmt.Errorf("%w: identity endpoint returned status %d", ErrIdentityUnavailable, meResp.StatusCode)
	}
	if meResp.StatusCode != http.StatusOK {
		return User{}, errors.New("account context rejected")
	}

	var mePayload struct {
		Data struct {
			Profile struct {
				DisplayName string `json:"display_name"`
				GivenName   string `json:"given_name"`
				FamilyName  string `json:"family_name"`
			} `json:"profile"`
			PrimaryEmail *struct {
				Email      string `json:"email"`
				IsVerified bool   `json:"is_verified"`
			} `json:"primary_email"`
			Emails []struct {
				Email      string `json:"email"`
				IsPrimary  bool   `json:"is_primary"`
				IsVerified bool   `json:"is_verified"`
			} `json:"emails"`
		} `json:"data"`
	}
	if err := json.NewDecoder(meResp.Body).Decode(&mePayload); err != nil {
		return User{}, errors.New("invalid central identity response")
	}

	user.DisplayName = strings.TrimSpace(mePayload.Data.Profile.DisplayName)
	if user.DisplayName == "" {
		user.DisplayName = strings.TrimSpace(mePayload.Data.Profile.GivenName + " " + mePayload.Data.Profile.FamilyName)
	}

	if mePayload.Data.PrimaryEmail != nil {
		if addr := strings.ToLower(strings.TrimSpace(mePayload.Data.PrimaryEmail.Email)); addr != "" {
			user.Email = addr
		}
	}
	if user.Email == "" {
		for _, e := range mePayload.Data.Emails {
			if e.IsPrimary {
				if addr := strings.ToLower(strings.TrimSpace(e.Email)); addr != "" {
					user.Email = addr
					break
				}
			}
		}
	}
	if user.Email == "" && len(mePayload.Data.Emails) > 0 {
		user.Email = strings.ToLower(strings.TrimSpace(mePayload.Data.Emails[0].Email))
	}

	return user, nil
}

func (a *Authenticator) resolvedIntrospectURL(centralBase string) string {
	if a != nil && strings.TrimSpace(a.IntrospectURL) != "" {
		return strings.TrimSpace(a.IntrospectURL)
	}
	if introspectURL := strings.TrimSpace(os.Getenv("OAUTH_INTROSPECT_URL")); introspectURL != "" {
		return introspectURL
	}
	return centralBase + "/api/v1/oauth/introspect"
}

func (a *Authenticator) verifyOAuthAccessToken(r *http.Request, accessToken string) (User, error) {
	base := a.baseURL()
	httpClient := &http.Client{Timeout: 8 * time.Second}

	introspectClientID := ""
	introspectClientSecret := ""
	requireIntrospection := parseBoolEnv(os.Getenv("OAUTH_REQUIRE_INTROSPECTION"))
	if a != nil {
		introspectClientID = strings.TrimSpace(a.IntrospectClientID)
		introspectClientSecret = strings.TrimSpace(a.IntrospectClientSecret)
		if a.RequireIntrospection {
			requireIntrospection = true
		}
	}
	if introspectClientID == "" {
		introspectClientID = strings.TrimSpace(os.Getenv("OAUTH_INTROSPECT_CLIENT_ID"))
	}
	if introspectClientSecret == "" {
		introspectClientSecret = strings.TrimSpace(os.Getenv("OAUTH_INTROSPECT_CLIENT_SECRET"))
	}

	if introspectClientID != "" && introspectClientSecret != "" {
		introspectURL := a.resolvedIntrospectURL(base)
		allowedAudiences := a.audiences()
		cacheKey := introspectionCacheKey(introspectURL, introspectClientID, allowedAudiences, accessToken)
		now := time.Now()
		if cachedUser, ok := oauthIntrospectionCache.get(cacheKey, now); ok {
			return cachedUser, nil
		}

		user, expUnix, err := introspectOAuthAccessToken(r.Context(), httpClient, introspectURL, accessToken, introspectClientID, introspectClientSecret, allowedAudiences)
		if err != nil {
			return User{}, err
		}
		if user.HasScope("openid") || user.Email == "" {
			info, infoErr := fetchOAuthUserInfo(r.Context(), httpClient, base, accessToken)
			if infoErr == nil {
				if info.ID != "" && info.ID != user.ID {
					return User{}, errors.New("introspection and userinfo subject mismatch")
				}
				if info.DisplayName != "" {
					user.DisplayName = info.DisplayName
				}
				if info.SessionID != "" {
					user.SessionID = info.SessionID
				}
				if info.Email != "" {
					user.Email = info.Email
				}
			} else if errors.Is(infoErr, ErrIdentityUnavailable) {
				return User{}, infoErr
			}
		}

		cacheUntil := now.Add(introspectionCacheTTL)
		if expUnix > 0 {
			expTime := time.Unix(expUnix, 0)
			if expTime.Before(cacheUntil) {
				cacheUntil = expTime
			}
		}
		oauthIntrospectionCache.set(cacheKey, user, cacheUntil, now)
		return user, nil
	}

	if requireIntrospection {
		return User{}, fmt.Errorf("%w: oauth token introspection credentials not configured", ErrIdentityUnavailable)
	}
	return fetchOAuthUserInfo(r.Context(), httpClient, base, accessToken)
}

func introspectOAuthAccessToken(
	ctx context.Context,
	httpClient *http.Client,
	introspectURL string,
	accessToken string,
	clientID string,
	clientSecret string,
	allowedAudiences []string,
) (User, int64, error) {
	form := url.Values{
		"token":           {accessToken},
		"token_type_hint": {"access_token"},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, introspectURL, strings.NewReader(form.Encode()))
	if err != nil {
		return User{}, 0, err
	}
	req.SetBasicAuth(clientID, clientSecret)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")

	resp, err := httpClient.Do(req)
	if err != nil {
		return User{}, 0, fmt.Errorf("%w: %v", ErrIdentityUnavailable, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return User{}, 0, fmt.Errorf("%w: oauth introspection returned status %d", ErrIdentityUnavailable, resp.StatusCode)
	}

	var payload struct {
		Active   bool           `json:"active"`
		Audience AudienceClaim  `json:"aud"`
		Scope    string         `json:"scope"`
		Subject  string         `json:"sub"`
		Exp      int64          `json:"exp"`
		Ext      map[string]any `json:"ext"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return User{}, 0, fmt.Errorf("%w: invalid introspection response", ErrIdentityUnavailable)
	}
	if !payload.Active {
		return User{}, 0, errors.New("oauth access token is inactive")
	}
	if payload.Exp != 0 && time.Now().Unix() > payload.Exp {
		return User{}, 0, errors.New("oauth access token expired")
	}
	sub := strings.TrimSpace(payload.Subject)
	if sub == "" {
		return User{}, 0, errors.New("introspection omitted subject")
	}
	if !hasMatchingAudience(payload.Audience, allowedAudiences) {
		return User{}, 0, ErrForbiddenAudience
	}

	user := User{
		ID:            sub,
		Scopes:        strings.Fields(payload.Scope),
		EnforceScopes: true,
	}
	if payload.Ext != nil {
		if sid, ok := payload.Ext["sid"].(string); ok {
			user.SessionID = strings.TrimSpace(sid)
		}
		if email, ok := payload.Ext["email"].(string); ok {
			if clean := strings.ToLower(strings.TrimSpace(email)); clean != "" {
				user.Email = clean
			}
		}
		if name, ok := payload.Ext["name"].(string); ok {
			user.DisplayName = strings.TrimSpace(name)
		}
	}
	return user, payload.Exp, nil
}

func fetchOAuthUserInfo(ctx context.Context, httpClient *http.Client, centralBase, accessToken string) (User, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, centralBase+"/api/v1/oauth/userinfo", nil)
	if err != nil {
		return User{}, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Accept", "application/json")

	resp, err := httpClient.Do(req)
	if err != nil {
		return User{}, fmt.Errorf("%w: %v", ErrIdentityUnavailable, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 500 {
		return User{}, fmt.Errorf("%w: oauth userinfo returned status %d", ErrIdentityUnavailable, resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		return User{}, errors.New("oauth access token rejected")
	}

	var claims struct {
		Sub               string `json:"sub"`
		SID               string `json:"sid"`
		Email             string `json:"email"`
		Name              string `json:"name"`
		PreferredUsername string `json:"preferred_username"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&claims); err != nil {
		return User{}, errors.New("invalid userinfo response")
	}
	sub := strings.TrimSpace(claims.Sub)
	if sub == "" {
		return User{}, errors.New("userinfo omitted subject")
	}
	email := strings.ToLower(strings.TrimSpace(claims.Email))
	displayName := strings.TrimSpace(claims.Name)
	if displayName == "" {
		displayName = strings.TrimSpace(claims.PreferredUsername)
	}
	return User{
		ID:          sub,
		Email:       email,
		DisplayName: displayName,
		SessionID:   strings.TrimSpace(claims.SID),
	}, nil
}

func centralBaseURLFromEnv() string {
	base := strings.TrimRight(os.Getenv("EDGICODE_SERVER_URL"), "/")
	if base == "" {
		return "https://server.edgicode.com"
	}
	return base
}

func allowedOAuthAudiencesFromEnv() []string {
	raw := strings.TrimSpace(os.Getenv("OAUTH_AUDIENCE"))
	if raw == "" {
		raw = strings.TrimSpace(os.Getenv("JWT_AUDIENCE"))
	}
	if raw == "" {
		return []string{"https://dhibix-api.edgicode.com", "dhibix-api.edgicode.com"}
	}
	var out []string
	for _, item := range strings.Split(raw, ",") {
		clean := strings.TrimRight(strings.TrimSpace(item), "/")
		if clean != "" {
			out = append(out, clean)
		}
	}
	if len(out) == 0 {
		return []string{"https://dhibix-api.edgicode.com", "dhibix-api.edgicode.com"}
	}
	return out
}

func hasMatchingAudience(tokenAuds []string, allowed []string) bool {
	if len(allowed) == 0 {
		return true
	}
	for _, a := range tokenAuds {
		normA := strings.TrimRight(strings.TrimSpace(a), "/")
		for _, want := range allowed {
			if normA == strings.TrimRight(strings.TrimSpace(want), "/") {
				return true
			}
		}
	}
	return false
}

func parseBoolEnv(raw string) bool {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "1", "true", "yes", "on":
		return true
	default:
		return false
	}
}
