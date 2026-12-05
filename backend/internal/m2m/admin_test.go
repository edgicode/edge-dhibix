package m2m

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func adminTestClient(t *testing.T) (*Client, *atomic.Int32) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	calls := &atomic.Int32{}
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Method != "POST" || r.URL.Path != "/api/v1/m2m/admin/verify" {
			t.Error("unexpected central request")
			w.WriteHeader(401)
			return
		}
		jwt := strings.Split(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "), ".")
		if len(jwt) != 3 {
			t.Error("missing product JWT")
			w.WriteHeader(401)
			return
		}
		signature, _ := base64.RawURLEncoding.DecodeString(jwt[2])
		sum := sha256.Sum256([]byte(jwt[0] + "." + jwt[1]))
		if rsa.VerifyPKCS1v15(&key.PublicKey, crypto.SHA256, sum[:], signature) != nil {
			t.Error("invalid product signature")
			w.WriteHeader(401)
			return
		}
		var in struct {
			Token string `json:"token"`
		}
		_ = json.NewDecoder(r.Body).Decode(&in)
		if in.Token == "invalid" || in.Token == "user-token" {
			w.WriteHeader(401)
			return
		}
		admin := AdminVerifyResult{Valid: true, AdminID: "adm-1", Username: "verified-admin", Role: in.Token, Product: "edge-dhibix", SessionID: "private-session"}
		if in.Token == "missing-id" {
			admin.AdminID = ""
		}
		if in.Token == "invalid-principal" {
			admin.Valid = false
		}
		if in.Token == "wrong-product" {
			admin.Role = "admin"
			admin.Product = "other-product"
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"data": admin})
	}))
	t.Cleanup(upstream.Close)
	return NewClient(Config{ServerBaseURL: upstream.URL, ServiceID: "edge-dhibix", RSAPrivateKey: key}), calls
}

func adminRequest(c *Client, method, token string, bearer bool) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, "/api/v1/admin/auth/me", nil)
	if token != "" {
		if bearer {
			req.Header.Set("Authorization", "Bearer "+token)
		} else {
			req.AddCookie(&http.Cookie{Name: AdminCookieName, Value: token})
		}
	}
	rec := httptest.NewRecorder()
	c.AdminMiddleware(http.HandlerFunc(AdminMe)).ServeHTTP(rec, req)
	return rec
}

func TestAdminMissingAndInvalidTokens(t *testing.T) {
	c, _ := adminTestClient(t)
	for _, tok := range []string{"", "invalid", "user-token", "missing-id", "invalid-principal", strings.Repeat("x", 8193)} {
		if got := adminRequest(c, "GET", tok, false).Code; got != 401 {
			t.Errorf("token case %d: got %d, want 401", len(tok), got)
		}
	}
	if got := adminRequest(nil, "GET", "admin", false).Code; got != 401 {
		t.Errorf("nil client got %d", got)
	}
	if got := adminRequest(NewClient(Config{}), "GET", "admin", false).Code; got != 401 {
		t.Errorf("unconfigured client got %d", got)
	}
}

func TestAdminMeCookieAndBearer(t *testing.T) {
	c, calls := adminTestClient(t)
	for _, bearer := range []bool{false, true} {
		rec := adminRequest(c, "GET", "super_admin", bearer)
		if rec.Code != 200 {
			t.Fatalf("got %d", rec.Code)
		}
		var p map[string]string
		if err := json.Unmarshal(rec.Body.Bytes(), &p); err != nil {
			t.Fatal(err)
		}
		if len(p) != 3 || p["admin_id"] != "adm-1" || p["username"] != "verified-admin" || p["role"] != "super_admin" {
			t.Fatalf("unexpected principal %v", p)
		}
		if rec.Header().Get("Cache-Control") != "no-store" {
			t.Error("principal must not be cached")
		}
	}
	if calls.Load() != 1 {
		t.Errorf("positive verification should cache: %d", calls.Load())
	}
}

func TestAuditorReadOnly(t *testing.T) {
	c, _ := adminTestClient(t)
	for _, method := range []string{"GET", "HEAD", "OPTIONS"} {
		t.Run(method, func(t *testing.T) {
			if got := adminRequest(c, method, "auditor", false).Code; got != 200 {
				t.Errorf("got %d, want 200", got)
			}
		})
	}
	for _, method := range []string{"POST", "PUT", "DELETE", "PATCH"} {
		t.Run(method, func(t *testing.T) {
			if got := adminRequest(c, method, "auditor", false).Code; got != 403 {
				t.Errorf("got %d, want 403", got)
			}
		})
	}
}

func TestAdminWriteRoles(t *testing.T) {
	c, _ := adminTestClient(t)
	for _, role := range []string{"admin", "super_admin"} {
		for _, method := range []string{"POST", "PUT", "DELETE", "PATCH"} {
			t.Run(role+method, func(t *testing.T) {
				if got := adminRequest(c, method, role, false).Code; got != 200 {
					t.Errorf("got %d, want 200", got)
				}
			})
		}
	}
}

func TestAdminUnknownRoleAndProductRejected(t *testing.T) {
	c, _ := adminTestClient(t)
	for _, role := range []string{"viewer", "superadmin", "wrong-product"} {
		if got := adminRequest(c, "GET", role, false).Code; got != 403 {
			t.Errorf("%s got %d, want 403", role, got)
		}
	}
}

func TestAdminCookiePrecedenceAndNoContext(t *testing.T) {
	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: AdminCookieName, Value: "cookie"})
	req.Header.Set("Authorization", "Bearer header")
	if got := ExtractAdminToken(req); got != "cookie" {
		t.Errorf("got %s", got)
	}
	rec := httptest.NewRecorder()
	AdminMe(rec, req)
	if rec.Code != 401 {
		t.Errorf("no context got %d", rec.Code)
	}
}
