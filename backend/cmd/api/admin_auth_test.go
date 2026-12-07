package main

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"github.com/edgicode/edge-dhibix/backend/internal/auth"
	"github.com/edgicode/edge-dhibix/backend/internal/m2m"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCentralAdminMeMounted(t *testing.T) {
	t.Setenv("CORS_ORIGINS", "")
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	central := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(m2m.AdminVerifyResult{Valid: true, AdminID: "admin-7", Username: "central-user", Role: "auditor", Product: "edge-dhibix"})
	}))
	defer central.Close()
	client := m2m.NewClient(m2m.Config{ServerBaseURL: central.URL, ServiceID: "edge-dhibix", RSAPrivateKey: key})
	h := (&API{m2mClient: client}).routes()
	req := httptest.NewRequest("GET", "/api/v1/admin/auth/me", nil)
	req.AddCookie(&http.Cookie{Name: m2m.AdminCookieName, Value: "test-session"})
	req.Header.Set("Origin", "https://admin-dhibix.edgicode.com")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("got %d: %s", rec.Code, rec.Body.String())
	}
	var principal map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &principal); err != nil {
		t.Fatal(err)
	}
	if principal["admin_id"] != "admin-7" || principal["username"] != "central-user" || principal["role"] != "auditor" {
		t.Fatalf("unexpected principal %v", principal)
	}
	if rec.Header().Get("Access-Control-Allow-Credentials") != "true" || rec.Header().Get("Access-Control-Allow-Origin") != "https://admin-dhibix.edgicode.com" {
		t.Error("credentialed CORS not enabled")
	}
	for _, origin := range []string{"https://evil.example.com", "https://admin-dhibix.edgicode.com.evil.example.com"} {
		req := httptest.NewRequest("GET", "/api/v1/admin/auth/me", nil)
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != 403 {
			t.Errorf("untrusted origin got %d", rec.Code)
		}
	}
	req = httptest.NewRequest("OPTIONS", "/api/v1/admin/auth/me", nil)
	req.Header.Set("Origin", "http://localhost:3001")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 204 || rec.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Errorf("local preflight got %d", rec.Code)
	}
	req = httptest.NewRequest("GET", "/api/v1/admin/auth/me", nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 401 {
		t.Errorf("missing session got %d", rec.Code)
	}
}


func TestDhibixProductionOriginsAllowedEvenWhenCORSOriginsCustomized(t *testing.T) {
	for _, envVal := range []string{"", "https://dhibix.edgicode.com/", "https://staging.edgicode.com", "*"} {
		t.Setenv("CORS_ORIGINS", envVal)
		h := (&API{}).routes()
		for _, allowed := range []string{"https://dhibix.edgicode.com", "https://admin-dhibix.edgicode.com"} {
			req := httptest.NewRequest(http.MethodOptions, "/api/v1/auth/me", nil)
			req.Header.Set("Origin", allowed)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusNoContent {
				t.Fatalf("env=%q origin=%s: expected 204, got %d", envVal, allowed, rec.Code)
			}
			if rec.Header().Get("Access-Control-Allow-Origin") != allowed {
				t.Fatalf("env=%q origin=%s: missing ACAO header, got %q", envVal, allowed, rec.Header().Get("Access-Control-Allow-Origin"))
			}
			if rec.Header().Get("Access-Control-Allow-Credentials") != "true" {
				t.Fatalf("env=%q origin=%s: missing ACAC header", envVal, allowed)
			}
		}
		req := httptest.NewRequest(http.MethodOptions, "/api/v1/auth/me", nil)
		req.Header.Set("Origin", "https://evil.example.com")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Fatalf("env=%q untrusted origin reflected ACAO: %q", envVal, rec.Header().Get("Access-Control-Allow-Origin"))
		}
	}
}

func TestAllEdgicodeAccountsAllowedAndUsersRosterRemoved(t *testing.T) {
	central := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/session/current":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": map[string]any{
					"id":      "sess-1",
					"user_id": "central-user-99",
				},
			})
		case "/api/v1/auth/me":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": map[string]any{
					"profile": map[string]any{
						"display_name": "Any User",
						"given_name":   "Any",
						"family_name":  "User",
					},
					"primary_email": map[string]any{
						"email":       "anyone@example.com",
						"is_verified": true,
					},
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer central.Close()

	authenticator := auth.NewAuthenticator(nil, central.URL, central.URL, "", "", "", nil, false)
	h := (&API{authenticator: authenticator}).routes()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	req.Header.Set("X-Account-Context", "ctx-token")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected any valid Edgicode account to succeed, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		User AuthUser `json:"user"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.User.ID != "central-user-99" || resp.User.Email != "anyone@example.com" || resp.User.Role != "admin" || !resp.User.Active {
		t.Fatalf("unexpected auth/me user: %+v", resp.User)
	}

	for _, tc := range []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/v1/users"},
		{http.MethodPost, "/api/v1/users"},
		{http.MethodGet, "/api/v1/users/123"},
		{http.MethodDelete, "/api/v1/users/123"},
	} {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		req.Header.Set("X-Account-Context", "ctx-token")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusNotFound && rec.Code != http.StatusMethodNotAllowed {
			t.Fatalf("%s %s expected 404/405 after removing allowed accounts list, got %d", tc.method, tc.path, rec.Code)
		}
	}
}
