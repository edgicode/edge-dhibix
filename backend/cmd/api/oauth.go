package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	dhibixAccessCookie  = "dhibix_at"
	dhibixRefreshCookie = "dhibix_rt"
	dhibixTxCookie      = "dhibix_oauth_tx"
	dhibixOAuthScope    = "openid profile email offline_access"
	dhibixTxTTL         = 10 * time.Minute
	dhibixRefreshTTL    = 30 * 24 * time.Hour
)

type oauthTokenResponse struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int    `json:"expires_in"`
	Scope        string `json:"scope"`
}

type oauthTxState struct {
	Nonce        string `json:"nonce"`
	CodeVerifier string `json:"code_verifier"`
	ReturnTo     string `json:"return_to"`
	Exp          int64  `json:"exp"`
}

func oauthRandBase64(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

func oauthRandHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func oauthChallengeS256(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func (a *API) oauthIssuer() string {
	if iss := strings.TrimRight(strings.TrimSpace(a.authCfg.JWTIssuer), "/"); iss != "" {
		return iss
	}
	if base := strings.TrimRight(strings.TrimSpace(a.authCfg.EdgicodeServerURL), "/"); base != "" {
		return base
	}
	return "https://server.edgicode.com"
}

func (a *API) oauthSafeReturnTo(raw string) string {
	fe := strings.TrimRight(strings.TrimSpace(a.authCfg.FrontendURL), "/")
	if fe == "" {
		fe = "https://dhibix.edgicode.com"
	}
	raw = strings.TrimSpace(raw)
	if raw == "" || strings.ContainsAny(raw, "\r\n") {
		return fe
	}
	if strings.HasPrefix(raw, "/") && !strings.HasPrefix(raw, "//") && !strings.HasPrefix(raw, "/\\") {
		return fe + raw
	}
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || u.Host == "" {
		return fe
	}
	host := strings.ToLower(u.Hostname())
	if host == "dhibix.edgicode.com" || strings.HasSuffix(host, ".edgicode.com") || host == "localhost" || host == "127.0.0.1" {
		if u.Scheme == "https" || (host == "localhost" || host == "127.0.0.1") {
			return raw
		}
	}
	return fe
}

func (a *API) oauthCookie(name, value string, ttl time.Duration) *http.Cookie {
	c := &http.Cookie{
		Name:     name,
		Value:    value,
		Path:     "/",
		HttpOnly: true,
		Secure:   a.authCfg.CookieSecure,
		SameSite: http.SameSiteLaxMode,
	}
	if a.authCfg.CookieDomain != "" {
		c.Domain = a.authCfg.CookieDomain
	}
	if ttl < 0 {
		c.MaxAge = -1
		c.Expires = time.Unix(0, 0)
	} else if ttl > 0 {
		c.MaxAge = int(ttl.Seconds())
		c.Expires = time.Now().Add(ttl)
	}
	return c
}

func (a *API) signOAuthTx(st oauthTxState) (string, error) {
	secret := strings.TrimSpace(a.authCfg.OAuthStateSecret)
	if secret == "" {
		return "", errors.New("OAUTH_STATE_SECRET is not configured")
	}
	b, _ := json.Marshal(st)
	payload := base64.RawURLEncoding.EncodeToString(b)
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(payload))
	sig := base64.RawURLEncoding.EncodeToString(m.Sum(nil))
	return payload + "." + sig, nil
}

func (a *API) verifyOAuthTx(raw string) (oauthTxState, error) {
	secret := strings.TrimSpace(a.authCfg.OAuthStateSecret)
	if secret == "" {
		return oauthTxState{}, errors.New("OAUTH_STATE_SECRET is not configured")
	}
	parts := strings.Split(raw, ".")
	if len(parts) != 2 {
		return oauthTxState{}, errors.New("invalid state format")
	}
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(parts[0]))
	want := base64.RawURLEncoding.EncodeToString(m.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(want)) {
		return oauthTxState{}, errors.New("state signature mismatch")
	}
	b, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return oauthTxState{}, err
	}
	var st oauthTxState
	if err := json.Unmarshal(b, &st); err != nil {
		return oauthTxState{}, err
	}
	if time.Now().Unix() > st.Exp {
		return oauthTxState{}, errors.New("state expired")
	}
	return st, nil
}

func (a *API) setOAuthCookies(w http.ResponseWriter, tok *oauthTokenResponse) {
	accessTTL := 15 * time.Minute
	if tok.ExpiresIn > 0 {
		accessTTL = time.Duration(tok.ExpiresIn) * time.Second
	}
	http.SetCookie(w, a.oauthCookie(dhibixAccessCookie, tok.AccessToken, accessTTL))
	if tok.RefreshToken != "" {
		http.SetCookie(w, a.oauthCookie(dhibixRefreshCookie, tok.RefreshToken, dhibixRefreshTTL))
	}
}

func (a *API) clearOAuthCookies(w http.ResponseWriter) {
	http.SetCookie(w, a.oauthCookie(dhibixAccessCookie, "", -1))
	http.SetCookie(w, a.oauthCookie(dhibixRefreshCookie, "", -1))
	http.SetCookie(w, a.oauthCookie(dhibixTxCookie, "", -1))
}

func (a *API) postOAuthToken(ctx context.Context, form url.Values) (*oauthTokenResponse, error) {
	client := &http.Client{Timeout: 10 * time.Second}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.oauthIssuer()+"/api/v1/oauth/token", strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	if a.authCfg.OAuthClientID != "" && a.authCfg.OAuthClientSecret != "" {
		req.SetBasicAuth(a.authCfg.OAuthClientID, a.authCfg.OAuthClientSecret)
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("oauth token endpoint HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var tok oauthTokenResponse
	if err := json.Unmarshal(raw, &tok); err != nil {
		return nil, err
	}
	if tok.AccessToken == "" {
		return nil, errors.New("oauth token response missing access_token")
	}
	return &tok, nil
}

// recordOAuthUserAndWelcome records an OAuth user in dhibix_users and sends
// the Edge Dhibix welcome email (fromName: "Edge Dhibix") on first sign-in.
func (a *API) recordOAuthUserAndWelcome(ctx context.Context, u *AuthUser) bool {
	if u == nil || u.ID == "" || a.db == nil {
		return false
	}
	var insertedID string
	err := a.db.QueryRowContext(ctx, `
		INSERT INTO dhibix_users(user_id, email, display_name)
		VALUES($1, $2, $3)
		ON CONFLICT (user_id) DO NOTHING
		RETURNING user_id
	`, u.ID, u.Email, u.DisplayName).Scan(&insertedID)
	isNew := err == nil && insertedID != ""
	if !isNew {
		_, _ = a.db.ExecContext(ctx, `
			UPDATE dhibix_users
			SET email = COALESCE(NULLIF($2, ''), email),
			    display_name = COALESCE(NULLIF($3, ''), display_name),
			    updated_at = now()
			WHERE user_id = $1
		`, u.ID, u.Email, u.DisplayName)
		return false
	}
	if u.Email != "" && a.centralMailer != nil && a.centralMailer.Enabled() {
		userID := u.ID
		to := u.Email
		name := u.DisplayName
		db := a.db
		mc := a.centralMailer
		go func() {
			sendCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			if err := mc.SendWelcome(sendCtx, to, name, "edge-dhibix-welcome:"+userID); err != nil {
				log.Printf("edge-dhibix welcome email failed for %s: %v", userID, err)
				return
			}
			_, _ = db.ExecContext(sendCtx, `UPDATE dhibix_users SET welcome_sent_at = now(), updated_at = now() WHERE user_id = $1`, userID)
		}()
	}
	return true
}

// oauthLogin starts the Authorization Code + PKCE (S256) flow.
func (a *API) oauthLogin(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if strings.TrimSpace(a.authCfg.OAuthClientID) == "" {
		writeError(w, http.StatusInternalServerError, "OAUTH_CLIENT_ID is not configured")
		return
	}
	q := r.URL.Query()
	returnTo := a.oauthSafeReturnTo(q.Get("return_to"))
	verifier := oauthRandBase64(48)
	challenge := oauthChallengeS256(verifier)
	nonce := oauthRandHex(16)
	state, err := a.signOAuthTx(oauthTxState{
		Nonce:        nonce,
		CodeVerifier: verifier,
		ReturnTo:     returnTo,
		Exp:          time.Now().Add(dhibixTxTTL).Unix(),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to initialize sign-in")
		return
	}
	http.SetCookie(w, a.oauthCookie(dhibixTxCookie, state, dhibixTxTTL))

	redirectURI := strings.TrimSpace(a.authCfg.OAuthRedirectURI)
	if rParam := strings.TrimSpace(q.Get("redirect_uri")); rParam != "" {
		redirectURI = a.oauthSafeReturnTo(rParam)
	}
	params := url.Values{
		"response_type":         {"code"},
		"client_id":             {a.authCfg.OAuthClientID},
		"redirect_uri":          {redirectURI},
		"scope":                 {dhibixOAuthScope},
		"state":                 {state},
		"nonce":                 {nonce},
		"code_challenge":        {challenge},
		"code_challenge_method": {"S256"},
	}
	if prompt := strings.TrimSpace(q.Get("prompt")); prompt != "" {
		params.Set("prompt", prompt)
	}
	http.Redirect(w, r, a.oauthIssuer()+"/api/v1/oauth/authorize?"+params.Encode(), http.StatusFound)
}

// oauthCallback handles the redirect from Edgicode's OAuth authorize endpoint.
func (a *API) oauthCallback(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	q := r.URL.Query()
	txCookie, _ := r.Cookie(dhibixTxCookie)
	http.SetCookie(w, a.oauthCookie(dhibixTxCookie, "", -1))

	if e := q.Get("error"); e != "" {
		http.Redirect(w, r, a.oauthSafeReturnTo("")+"?auth_error="+url.QueryEscape(e), http.StatusFound)
		return
	}
	stateParam := q.Get("state")
	if stateParam == "" || txCookie == nil || !hmac.Equal([]byte(txCookie.Value), []byte(stateParam)) {
		writeError(w, http.StatusBadRequest, "invalid oauth state")
		return
	}
	st, err := a.verifyOAuthTx(stateParam)
	if err != nil {
		writeError(w, http.StatusBadRequest, "oauth state expired or invalid")
		return
	}
	code := strings.TrimSpace(q.Get("code"))
	if code == "" {
		writeError(w, http.StatusBadRequest, "missing authorization code")
		return
	}
	tok, err := a.postOAuthToken(r.Context(), url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {a.authCfg.OAuthRedirectURI},
		"code_verifier": {st.CodeVerifier},
		"client_id":     {a.authCfg.OAuthClientID},
	})
	if err != nil {
		log.Printf("edge-dhibix oauth callback exchange failed: %v", err)
		writeError(w, http.StatusUnauthorized, "oauth token exchange failed")
		return
	}
	authReq := r.Clone(r.Context())
	authReq.Header = r.Header.Clone()
	authReq.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	cu, err := a.authenticator.AuthenticateRequest(authReq)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "issued access token could not be verified")
		return
	}
	user := authUserFromCentral(cu)
	a.recordOAuthUserAndWelcome(r.Context(), user)
	a.setOAuthCookies(w, tok)
	http.Redirect(w, r, a.oauthSafeReturnTo(st.ReturnTo), http.StatusFound)
}

// oauthExchange completes PKCE exchange via JSON POST from the frontend callback page.
func (a *API) oauthExchange(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var in struct {
		Code         string `json:"code"`
		CodeVerifier string `json:"code_verifier"`
		RedirectURI  string `json:"redirect_uri"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if strings.TrimSpace(in.Code) == "" || strings.TrimSpace(in.CodeVerifier) == "" {
		writeError(w, http.StatusBadRequest, "code and code_verifier are required")
		return
	}
	redirectURI := strings.TrimSpace(in.RedirectURI)
	if redirectURI == "" {
		redirectURI = a.authCfg.OAuthRedirectURI
	}
	tok, err := a.postOAuthToken(r.Context(), url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {in.Code},
		"redirect_uri":  {redirectURI},
		"code_verifier": {in.CodeVerifier},
		"client_id":     {a.authCfg.OAuthClientID},
	})
	if err != nil {
		log.Printf("edge-dhibix oauth exchange error: %v", err)
		writeError(w, http.StatusUnauthorized, "failed to exchange authorization code")
		return
	}
	authReq := r.Clone(r.Context())
	authReq.Header = r.Header.Clone()
	authReq.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	cu, err := a.authenticator.AuthenticateRequest(authReq)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "issued access token could not be verified")
		return
	}
	user := authUserFromCentral(cu)
	isNew := a.recordOAuthUserAndWelcome(r.Context(), user)
	a.setOAuthCookies(w, tok)
	writeJSON(w, http.StatusOK, map[string]any{
		"accessToken": tok.AccessToken,
		"expiresIn":   tok.ExpiresIn,
		"scope":       tok.Scope,
		"user":        user,
		"isNewUser":   isNew,
	})
}

// oauthRefresh refreshes the session using the HttpOnly dhibix_rt cookie (or body).
func (a *API) oauthRefresh(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	rt := ""
	if c, err := r.Cookie(dhibixRefreshCookie); err == nil {
		rt = strings.TrimSpace(c.Value)
	}
	if rt == "" && r.Body != nil {
		var in struct {
			RefreshToken string `json:"refreshToken"`
		}
		_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&in)
		rt = strings.TrimSpace(in.RefreshToken)
	}
	if rt == "" {
		writeError(w, http.StatusUnauthorized, "missing refresh token")
		return
	}
	tok, err := a.postOAuthToken(r.Context(), url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {rt},
		"client_id":     {a.authCfg.OAuthClientID},
	})
	if err != nil {
		a.clearOAuthCookies(w)
		writeError(w, http.StatusUnauthorized, "session expired")
		return
	}
	authReq := r.Clone(r.Context())
	authReq.Header = r.Header.Clone()
	authReq.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	cu, err := a.authenticator.AuthenticateRequest(authReq)
	if err != nil {
		a.clearOAuthCookies(w)
		writeError(w, http.StatusUnauthorized, "refreshed token invalid")
		return
	}
	user := authUserFromCentral(cu)
	a.setOAuthCookies(w, tok)
	writeJSON(w, http.StatusOK, map[string]any{
		"accessToken": tok.AccessToken,
		"expiresIn":   tok.ExpiresIn,
		"scope":       tok.Scope,
		"user":        user,
	})
}

// oauthLogout revokes the refresh token at Edgicode Central and clears cookies.
func (a *API) oauthLogout(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if c, err := r.Cookie(dhibixRefreshCookie); err == nil && strings.TrimSpace(c.Value) != "" {
		form := url.Values{
			"token":           {strings.TrimSpace(c.Value)},
			"token_type_hint": {"refresh_token"},
			"client_id":       {a.authCfg.OAuthClientID},
		}
		req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, a.oauthIssuer()+"/api/v1/oauth/revoke", strings.NewReader(form.Encode()))
		if err == nil {
			req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
			if a.authCfg.OAuthClientID != "" && a.authCfg.OAuthClientSecret != "" {
				req.SetBasicAuth(a.authCfg.OAuthClientID, a.authCfg.OAuthClientSecret)
			}
			cl := &http.Client{Timeout: 8 * time.Second}
			if resp, err := cl.Do(req); err == nil {
				resp.Body.Close()
			}
		}
	}
	a.clearOAuthCookies(w)
	w.WriteHeader(http.StatusNoContent)
}
