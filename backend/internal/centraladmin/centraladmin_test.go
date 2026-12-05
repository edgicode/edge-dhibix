package centraladmin

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func testKey(t *testing.T) string {
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(k)}))
}

func central(t *testing.T, calls *int32) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(calls, 1)
		if r.URL.Path != "/api/v1/m2m/admin/verify" || !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ey") {
			w.WriteHeader(401)
			return
		}
		var in struct{ Token string }
		_ = json.NewDecoder(r.Body).Decode(&in)
		role := map[string]string{"super": "super_admin", "audit": "auditor"}[in.Token]
		if role == "" {
			w.WriteHeader(401)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": map[string]any{"valid": true, "admin_id": "a1", "username": "u", "role": role, "session_id": "s"}})
	}))
}

func run(t *testing.T, v *Verifier, method, cookie string) int {
	h := v.Middleware(http.HandlerFunc(MeHandler))
	req := httptest.NewRequest(method, "/api/v1/admin/auth/me", nil)
	if cookie != "" {
		req.AddCookie(&http.Cookie{Name: DefaultCookieName, Value: cookie})
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec.Code
}

func TestFailsClosedWithoutM2MConfig(t *testing.T) {
	v, _ := New(Config{ServerURL: "http://x"})
	if c := run(t, v, "GET", "super"); c != 503 {
		t.Fatalf("want 503, got %d", c)
	}
}

func TestAdminAccessRules(t *testing.T) {
	var calls int32
	srv := central(t, &calls)
	defer srv.Close()
	v, err := New(Config{ServerURL: srv.URL, ServiceKey: "edge-dhibix", PrivateKey: testKey(t)})
	if err != nil {
		t.Fatal(err)
	}
	if c := run(t, v, "GET", ""); c != 401 {
		t.Fatalf("no cookie: want 401, got %d", c)
	}
	if c := run(t, v, "GET", "forged"); c != 401 {
		t.Fatalf("forged: want 401, got %d", c)
	}
	if c := run(t, v, "GET", "super"); c != 200 {
		t.Fatalf("super read: want 200, got %d", c)
	}
	if c := run(t, v, "POST", "super"); c != 200 {
		t.Fatalf("super write: want 200, got %d", c)
	}
	if c := run(t, v, "GET", "audit"); c != 200 {
		t.Fatalf("auditor read: want 200, got %d", c)
	}
	if c := run(t, v, "POST", "audit"); c != 403 {
		t.Fatalf("auditor write: want 403, got %d", c)
	}
	before := atomic.LoadInt32(&calls)
	run(t, v, "GET", "super")
	if atomic.LoadInt32(&calls) != before {
		t.Fatalf("expected cached verification")
	}
}
