package auth

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestAuthenticateRequestContextMustChangePasswordGate(t *testing.T) {
	mustChange := true
	var sawCookie string
	central := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if c, err := r.Cookie("edgicode_bsid"); err == nil {
			sawCookie = c.Value
		}
		switch r.URL.Path {
		case "/api/v1/session/current":
			if mustChange {
				_, _ = w.Write([]byte(`{"success":true,"data":{"id":"sess_1","user_id":"usr_1","must_change_password":true}}`))
				return
			}
			_, _ = w.Write([]byte(`{"success":true,"data":{"id":"sess_1","user_id":"usr_1","must_change_password":false}}`))
		case "/api/v1/auth/me":
			_, _ = w.Write([]byte(`{"success":true,"data":{"profile":{"display_name":"Sentinel Admin"},"primary_email":{"email":"admin@edgicode.com","is_verified":true},"emails":[{"email":"admin@edgicode.com","is_primary":true,"is_verified":true}]}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(central.Close)

	authn := NewAuthenticator(nil, central.URL, central.URL, central.URL+"/api/v1/oauth/introspect", "", "", []string{"https://dhibix-api.edgicode.com"}, false)

	req1 := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	req1.Header.Set("X-Account-Context", "ctx_tok")
	req1.AddCookie(&http.Cookie{Name: "edgicode_bsid", Value: "bsid_123"})
	if _, err := authn.AuthenticateRequest(req1); err == nil {
		t.Fatal("expected error when must_change_password=true")
	}
	if sawCookie != "bsid_123" {
		t.Fatalf("expected edgicode_bsid cookie forwarded, got %q", sawCookie)
	}

	mustChange = false
	req2 := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	req2.Header.Set("X-Account-Context", "ctx_tok")
	req2.AddCookie(&http.Cookie{Name: "edgicode_bsid", Value: "bsid_123"})
	gotUser, err := authn.AuthenticateRequest(req2)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if gotUser.ID != "usr_1" || gotUser.Email != "admin@edgicode.com" || gotUser.DisplayName != "Sentinel Admin" || gotUser.SessionID != "sess_1" {
		t.Fatalf("unexpected user: %+v", gotUser)
	}
}

func TestAuthenticateRequestOpaqueOAuthBearerToken(t *testing.T) {
	central := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/oauth/userinfo" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("Authorization") != "Bearer ory_at_valid" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"sub":"usr_oauth_1","sid":"sid_1","email":"analyst@edgicode.com","name":"Sentinel Analyst"}`))
	}))
	t.Cleanup(central.Close)

	authn := NewAuthenticator(nil, central.URL, central.URL, "", "", "", []string{"https://dhibix-api.edgicode.com"}, false)

	reqOK := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqOK.Header.Set("Authorization", "Bearer ory_at_valid")
	got, err := authn.AuthenticateRequest(reqOK)
	if err != nil {
		t.Fatalf("expected valid userinfo auth, got %v", err)
	}
	if got.ID != "usr_oauth_1" || got.Email != "analyst@edgicode.com" {
		t.Fatalf("unexpected user: %+v", got)
	}

	reqBad := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqBad.Header.Set("Authorization", "Bearer ory_at_invalid")
	if _, err := authn.AuthenticateRequest(reqBad); err == nil {
		t.Fatal("expected error for rejected opaque bearer token")
	}
}

func TestAuthenticateRequestOAuthIntrospectionValidatesAudienceAndCaches(t *testing.T) {
	var introspectCalls atomic.Int32
	var introspectStatus atomic.Int32
	introspectStatus.Store(http.StatusOK)

	central := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/oauth/introspect":
			introspectCalls.Add(1)
			if st := int(introspectStatus.Load()); st != http.StatusOK {
				w.WriteHeader(st)
				return
			}
			user, pass, ok := r.BasicAuth()
			if !ok || user != "ec_cli_dhibix_api_rs" || pass != "ec_sec_dhibix_api_rs" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			if err := r.ParseForm(); err != nil {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			switch r.Form.Get("token") {
			case "ory_at_valid_dhibix":
				_, _ = w.Write([]byte(`{"active":true,"sub":"usr_oauth_2","aud":["https://dhibix-api.edgicode.com"],"scope":"openid profile email","ext":{"email":"user@edgicode.com","name":"Dhibix User"}}`))
			case "ory_at_wrong_aud":
				_, _ = w.Write([]byte(`{"active":true,"sub":"usr_oauth_2","aud":["https://other-api.edgicode.com"],"scope":"openid"}`))
			default:
				_, _ = w.Write([]byte(`{"active":false}`))
			}
		case "/api/v1/oauth/userinfo":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"sub":"usr_oauth_2","email":"user@edgicode.com","name":"Dhibix User"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(central.Close)

	authn := NewAuthenticator(nil, central.URL, central.URL, central.URL+"/api/v1/oauth/introspect", "ec_cli_dhibix_api_rs", "ec_sec_dhibix_api_rs", []string{"https://dhibix-api.edgicode.com"}, false)

	for i := 0; i < 2; i++ {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
		req.Header.Set("Authorization", "Bearer ory_at_valid_dhibix")
		if _, err := authn.AuthenticateRequest(req); err != nil {
			t.Fatalf("expected nil error on iteration %d, got %v", i, err)
		}
	}
	if introspectCalls.Load() != 1 {
		t.Fatalf("expected cached introspection (1 call), got %d", introspectCalls.Load())
	}

	reqAud := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqAud.Header.Set("Authorization", "Bearer ory_at_wrong_aud")
	if _, err := authn.AuthenticateRequest(reqAud); !errors.Is(err, ErrForbiddenAudience) {
		t.Fatalf("expected ErrForbiddenAudience, got %v", err)
	}

	reqRevoked := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqRevoked.Header.Set("Authorization", "Bearer ory_at_revoked")
	if _, err := authn.AuthenticateRequest(reqRevoked); err == nil {
		t.Fatal("expected error for inactive token")
	}

	introspectStatus.Store(http.StatusServiceUnavailable)
	reqOutage := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqOutage.Header.Set("Authorization", "Bearer ory_at_outage")
	if _, err := authn.AuthenticateRequest(reqOutage); !errors.Is(err, ErrIdentityUnavailable) {
		t.Fatalf("expected ErrIdentityUnavailable on outage, got %v", err)
	}

	authnReq := NewAuthenticator(nil, central.URL, central.URL, "", "", "", []string{"https://dhibix-api.edgicode.com"}, true)
	reqReq := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqReq.Header.Set("Authorization", "Bearer ory_at_any")
	if _, err := authnReq.AuthenticateRequest(reqReq); !errors.Is(err, ErrIdentityUnavailable) {
		t.Fatalf("expected ErrIdentityUnavailable when introspection is required without credentials, got %v", err)
	}
}

func TestAuthenticateRequestJWKSJWTAndDualCredentialMatch(t *testing.T) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("rsa generate: %v", err)
	}
	nEnc := base64.RawURLEncoding.EncodeToString(priv.N.Bytes())
	eEnc := base64.RawURLEncoding.EncodeToString(big.NewInt(int64(priv.E)).Bytes())

	central := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/v1/oauth/jwks":
			_ = json.NewEncoder(w).Encode(JWKSResponse{
				Keys: []JWK{{Kty: "RSA", Kid: "kid-1", Use: "sig", Alg: "RS256", N: nEnc, E: eEnc}},
			})
		case "/api/v1/session/current":
			_, _ = w.Write([]byte(`{"success":true,"data":{"id":"sess_1","user_id":"usr_jwt","must_change_password":false}}`))
		case "/api/v1/auth/me":
			_, _ = w.Write([]byte(`{"success":true,"data":{"primary_email":{"email":"jwt@edgicode.com","is_verified":true}}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(central.Close)

	signJWT := func(sub string) string {
		hdr, _ := json.Marshal(map[string]string{"alg": "RS256", "kid": "kid-1", "typ": "JWT"})
		pld, _ := json.Marshal(map[string]any{
			"sub": sub,
			"iss": "https://server.edgicode.com",
			"aud": "https://dhibix-api.edgicode.com",
			"exp": time.Now().Add(5 * time.Minute).Unix(),
		})
		unsigned := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pld)
		sum := sha256.Sum256([]byte(unsigned))
		sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
		if err != nil {
			t.Fatalf("sign jwt: %v", err)
		}
		return unsigned + "." + base64.RawURLEncoding.EncodeToString(sig)
	}

	keySet := NewKeySet(central.URL + "/api/v1/oauth/jwks")
	authn := NewAuthenticator(keySet, central.URL, "https://server.edgicode.com", "", "", "", []string{"https://dhibix-api.edgicode.com"}, false)

	reqJWT := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqJWT.Header.Set("Authorization", "Bearer "+signJWT("usr_jwt"))
	if _, err := authn.AuthenticateRequest(reqJWT); err != nil {
		t.Fatalf("expected valid RS256 JWT, got %v", err)
	}

	reqBothOK := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqBothOK.Header.Set("X-Account-Context", "ctx_1")
	reqBothOK.Header.Set("Authorization", "Bearer "+signJWT("usr_jwt"))
	if _, err := authn.AuthenticateRequest(reqBothOK); err != nil {
		t.Fatalf("expected matching context and bearer to succeed, got %v", err)
	}

	reqMismatch := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqMismatch.Header.Set("X-Account-Context", "ctx_1")
	reqMismatch.Header.Set("Authorization", "Bearer "+signJWT("usr_other"))
	if _, err := authn.AuthenticateRequest(reqMismatch); err == nil {
		t.Fatal("expected error when context and bearer user mismatch")
	}
}
