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

func TestAuthenticateRequestRejectsLegacyAccountContext(t *testing.T) {
	authn := NewAuthenticator(nil, "https://server.edgicode.com", "https://server.edgicode.com", "", "", "", []string{"https://dhibix-api.edgicode.com"}, false)

	req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	req.Header.Set("X-Account-Context", "legacy_ctx_tok")
	req.AddCookie(&http.Cookie{Name: "edgicode_bsid", Value: "bsid_123"})
	if _, err := authn.AuthenticateRequest(req); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("expected ErrUnauthorized for legacy X-Account-Context without OAuth bearer, got %v", err)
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

	reqCookie := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqCookie.AddCookie(&http.Cookie{Name: "dhibix_at", Value: "ory_at_valid"})
	if got2, err := authn.AuthenticateRequest(reqCookie); err != nil || got2.ID != "usr_oauth_1" {
		t.Fatalf("expected valid dhibix_at cookie auth, got %+v err=%v", got2, err)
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

func TestAuthenticateRequestJWKSJWT(t *testing.T) {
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
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(central.Close)

	signJWT := func(sub, typ string) string {
		hdr, _ := json.Marshal(map[string]string{"alg": "RS256", "kid": "kid-1", "typ": "JWT"})
		pld, _ := json.Marshal(map[string]any{
			"sub": sub,
			"typ": typ,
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
	reqJWT.Header.Set("Authorization", "Bearer "+signJWT("usr_jwt", "oauth_access"))
	if _, err := authn.AuthenticateRequest(reqJWT); err != nil {
		t.Fatalf("expected valid RS256 OAuth JWT, got %v", err)
	}

	reqWrongTyp := httptest.NewRequest(http.MethodGet, "/api/v1/alerts", nil)
	reqWrongTyp.Header.Set("Authorization", "Bearer "+signJWT("usr_jwt", "refresh"))
	if _, err := authn.AuthenticateRequest(reqWrongTyp); err == nil {
		t.Fatal("expected error for non-access JWT typ")
	}
}
