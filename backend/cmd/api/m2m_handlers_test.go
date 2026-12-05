package main

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/edgicode/edge-dhibix/backend/internal/config"
	"github.com/edgicode/edge-dhibix/backend/internal/m2m"
)

func signDhibixM2MJWT(t *testing.T, priv *rsa.PrivateKey, kid string, claims map[string]any) string {
	t.Helper()
	hdrJSON, _ := json.Marshal(map[string]any{
		"alg": "RS256",
		"typ": "JWT",
		"kid": kid,
	})
	clmJSON, _ := json.Marshal(claims)
	input := base64.RawURLEncoding.EncodeToString(hdrJSON) + "." + base64.RawURLEncoding.EncodeToString(clmJSON)
	sum := sha256.Sum256([]byte(input))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return input + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func testDhibixM2MAPI(t *testing.T) (*API, *rsa.PrivateKey) {
	t.Helper()
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	der, err := x509.MarshalPKIXPublicKey(&priv.PublicKey)
	if err != nil {
		t.Fatalf("marshal pub: %v", err)
	}
	pemStr := string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der}))

	verifier := m2m.NewCentralVerifier(m2m.CentralVerifierConfig{
		StaticPublicKeyPEM: pemStr,
		AllowedIssuers:     []string{"https://server.edgicode.com"},
		AllowedAudiences:   []string{"edge-dhibix", "dhibix-api.edgicode.com"},
	})
	api := &API{
		m2mCfg: config.M2M{
			ServiceID: "edge-dhibix",
		},
		m2mVerifier: verifier,
		startedAt:   time.Now().UTC().Add(-2 * time.Minute),
	}
	return api, priv
}

func TestDhibixM2MEndpoints(t *testing.T) {
	api, priv := testDhibixM2MAPI(t)
	h := api.routes()

	now := time.Now().UTC()
	validClaims := func(scopes ...string) map[string]any {
		return map[string]any{
			"iss":    "https://server.edgicode.com",
			"sub":    "central-m2m",
			"aud":    "edge-dhibix",
			"iat":    now.Add(-time.Minute).Unix(),
			"exp":    now.Add(5 * time.Minute).Unix(),
			"scopes": scopes,
		}
	}

	t.Run("user routes remain isolated from M2M tokens", func(t *testing.T) {
		tok := signDhibixM2MJWT(t, priv, "k1", validClaims("metrics:read"))
		req := httptest.NewRequest(http.MethodGet, "/api/v1/servers", nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401 on protected user route, got %d", rec.Code)
		}
	})

	t.Run("GET metrics auth and validation", func(t *testing.T) {
		for _, path := range []string{"/api/v1/m2m", "/api/v1/m2m/metrics"} {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("%s missing auth: expected 401, got %d", path, rec.Code)
			}

			other, _ := rsa.GenerateKey(rand.Reader, 2048)
			badSig := signDhibixM2MJWT(t, other, "k1", validClaims("metrics:read"))
			req = httptest.NewRequest(http.MethodGet, path, nil)
			req.Header.Set("Authorization", "Bearer "+badSig)
			rec = httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("%s bad sig: expected 401, got %d", path, rec.Code)
			}

			badAudClaims := validClaims("metrics:read")
			badAudClaims["aud"] = "edge-sentinel"
			badAud := signDhibixM2MJWT(t, priv, "k1", badAudClaims)
			req = httptest.NewRequest(http.MethodGet, path, nil)
			req.Header.Set("Authorization", "Bearer "+badAud)
			rec = httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("%s bad aud: expected 401, got %d", path, rec.Code)
			}

			badIssClaims := validClaims("metrics:read")
			badIssClaims["iss"] = "https://evil.example"
			badIss := signDhibixM2MJWT(t, priv, "k1", badIssClaims)
			req = httptest.NewRequest(http.MethodGet, path, nil)
			req.Header.Set("Authorization", "Bearer "+badIss)
			rec = httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("%s bad iss: expected 401, got %d", path, rec.Code)
			}

			noScope := signDhibixM2MJWT(t, priv, "k1", validClaims("alerts:read"))
			req = httptest.NewRequest(http.MethodGet, path, nil)
			req.Header.Set("Authorization", "Bearer "+noScope)
			rec = httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("%s missing scope: expected 403, got %d", path, rec.Code)
			}

			wildcardScope := signDhibixM2MJWT(t, priv, "k1", validClaims("*"))
			req = httptest.NewRequest(http.MethodGet, path, nil)
			req.Header.Set("Authorization", "Bearer "+wildcardScope)
			rec = httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("%s wildcard scope must not bypass: expected 403, got %d", path, rec.Code)
			}

			goodTok := signDhibixM2MJWT(t, priv, "k1", validClaims("metrics:read"))
			req = httptest.NewRequest(http.MethodGet, path+"?month=bad", nil)
			req.Header.Set("Authorization", "Bearer "+goodTok)
			rec = httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("%s invalid month: expected 400, got %d", path, rec.Code)
			}

			req = httptest.NewRequest(http.MethodGet, path+"?month=2026-11", nil)
			req.Header.Set("Authorization", "Bearer "+goodTok)
			rec = httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Fatalf("%s valid: expected 200, got %d (%s)", path, rec.Code, rec.Body.String())
			}
			var body map[string]any
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("%s decode: %v", path, err)
			}
			if body["success"] != true || body["service"] != "edge-dhibix" || body["month"] != "2026-11" {
				t.Fatalf("%s unexpected payload: %v", path, body)
			}
			if _, ok := body["data"].(map[string]any); !ok {
				t.Fatalf("%s missing data map: %v", path, body)
			}
		}
	})

	t.Run("GET health", func(t *testing.T) {
		for _, sc := range []string{"health:read", "metrics:read"} {
			tok := signDhibixM2MJWT(t, priv, "k1", validClaims(sc))
			req := httptest.NewRequest(http.MethodGet, "/api/v1/m2m/health", nil)
			req.Header.Set("Authorization", "Bearer "+tok)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Fatalf("health with %s: expected 200, got %d", sc, rec.Code)
			}
		}
		tok := signDhibixM2MJWT(t, priv, "k1", validClaims("users:read"))
		req := httptest.NewRequest(http.MethodGet, "/api/v1/m2m/health", nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("health bad scope: expected 403, got %d", rec.Code)
		}
	})

	t.Run("POST query actions", func(t *testing.T) {
		actions := []struct {
			action string
			scope  string
		}{
			{"health", "metrics:read"},
			{"metrics", "metrics:read"},
			{"connectivity", "health:read"},
			{"servers", "servers:read"},
			{"fleet", "servers:read"},
			{"alerts", "alerts:read"},
			{"users", "users:read"},
		}
		for _, path := range []string{"/api/v1/m2m", "/api/v1/m2m/query"} {
			for _, tc := range actions {
				tok := signDhibixM2MJWT(t, priv, "k1", validClaims(tc.scope))
				req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{"action":"`+tc.action+`","month":"2026-11"}`))
				req.Header.Set("Authorization", "Bearer "+tok)
				req.Header.Set("Content-Type", "application/json")
				rec := httptest.NewRecorder()
				h.ServeHTTP(rec, req)
				if rec.Code != http.StatusOK {
					t.Fatalf("%s action %s: expected 200, got %d (%s)", path, tc.action, rec.Code, rec.Body.String())
				}
				var resp m2mQueryResponse
				if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
					t.Fatalf("%s action %s decode: %v", path, tc.action, err)
				}
				if !resp.Success || resp.Action != tc.action {
					t.Fatalf("%s action %s unexpected response: %+v", path, tc.action, resp)
				}
			}
		}

		tokAlerts := signDhibixM2MJWT(t, priv, "k1", validClaims("alerts:read"))
		req := httptest.NewRequest(http.MethodPost, "/api/v1/m2m", strings.NewReader(`{"action":"users"}`))
		req.Header.Set("Authorization", "Bearer "+tokAlerts)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 on wrong action scope, got %d", rec.Code)
		}

		tokWild := signDhibixM2MJWT(t, priv, "k1", validClaims("*"))
		req = httptest.NewRequest(http.MethodPost, "/api/v1/m2m", strings.NewReader(`{"action":"metrics"}`))
		req.Header.Set("Authorization", "Bearer "+tokWild)
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 on wildcard scope, got %d", rec.Code)
		}

		tokUnknown := signDhibixM2MJWT(t, priv, "k1", validClaims("nonexistent:read"))
		req = httptest.NewRequest(http.MethodPost, "/api/v1/m2m", strings.NewReader(`{"action":"nonexistent"}`))
		req.Header.Set("Authorization", "Bearer "+tokUnknown)
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 on unknown action, got %d", rec.Code)
		}

		tokMetrics := signDhibixM2MJWT(t, priv, "k1", validClaims("metrics:read"))
		req = httptest.NewRequest(http.MethodPost, "/api/v1/m2m", strings.NewReader(`{"action":"metrics","month":"invalid"}`))
		req.Header.Set("Authorization", "Bearer "+tokMetrics)
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 on invalid month, got %d", rec.Code)
		}

		req = httptest.NewRequest(http.MethodPost, "/api/v1/m2m", strings.NewReader(`{bad-json`))
		req.Header.Set("Authorization", "Bearer "+tokMetrics)
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 on invalid json, got %d", rec.Code)
		}
	})

	t.Run("unsupported method returns 405", func(t *testing.T) {
		tok := signDhibixM2MJWT(t, priv, "k1", validClaims("metrics:read"))
		req := httptest.NewRequest(http.MethodDelete, "/api/v1/m2m", nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusMethodNotAllowed {
			t.Fatalf("expected 405, got %d", rec.Code)
		}
	})
}
