package main

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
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
