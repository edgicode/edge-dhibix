package m2m

import (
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
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func signTestRS256(t *testing.T, priv *rsa.PrivateKey, alg, kid string, claims map[string]any) string {
	t.Helper()
	hdrJSON, _ := json.Marshal(map[string]any{
		"alg": alg,
		"typ": "JWT",
		"kid": kid,
	})
	clmJSON, _ := json.Marshal(claims)
	input := base64.RawURLEncoding.EncodeToString(hdrJSON) + "." + base64.RawURLEncoding.EncodeToString(clmJSON)
	sum := sha256.Sum256([]byte(input))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatalf("sign rs256: %v", err)
	}
	return input + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func rsaPublicPEM(t *testing.T, pub *rsa.PublicKey) string {
	t.Helper()
	der, err := x509.MarshalPKIXPublicKey(pub)
	if err != nil {
		t.Fatalf("marshal pubkey: %v", err)
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der}))
}

func TestCentralVerifierJWKSAndValidation(t *testing.T) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("gen rsa: %v", err)
	}
	otherPriv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("gen other rsa: %v", err)
	}

	jwksSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		eBytes := []byte{1, 0, 1}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"keys": []map[string]any{
				{
					"kty": "RSA",
					"kid": "central-k1",
					"use": "sig",
					"alg": "RS256",
					"n":   base64.RawURLEncoding.EncodeToString(priv.PublicKey.N.Bytes()),
					"e":   base64.RawURLEncoding.EncodeToString(eBytes),
				},
			},
		})
	}))
	defer jwksSrv.Close()

	verifier := NewCentralVerifier(CentralVerifierConfig{
		JWKSURL:          jwksSrv.URL,
		AllowedIssuers:   []string{"https://server.edgicode.com"},
		AllowedAudiences: []string{"edge-dhibix", "dhibix-api.edgicode.com"},
		CacheTTL:         time.Minute,
	})

	now := time.Now().UTC()
	valid := signTestRS256(t, priv, "RS256", "central-k1", map[string]any{
		"iss":    "https://server.edgicode.com/",
		"sub":    "central-m2m",
		"aud":    []string{"dhibix-api.edgicode.com"},
		"scopes": []string{"metrics:read"},
		"iat":    now.Add(-time.Minute).Unix(),
		"exp":    now.Add(5 * time.Minute).Unix(),
	})

	claims, status, err := verifier.VerifyToken(context.Background(), valid, "metrics:read")
	if err != nil || status != http.StatusOK || claims.Subject != "central-m2m" {
		t.Fatalf("expected valid verification, got status=%d err=%v claims=%+v", status, err, claims)
	}

	wildcard := signTestRS256(t, priv, "RS256", "central-k1", map[string]any{
		"iss":    "https://server.edgicode.com",
		"sub":    "central-m2m",
		"aud":    "edge-dhibix",
		"scopes": []string{"*"},
		"iat":    now.Unix(),
		"exp":    now.Add(5 * time.Minute).Unix(),
	})
	if _, status, err := verifier.VerifyToken(context.Background(), wildcard, "metrics:read"); err == nil || status != http.StatusForbidden {
		t.Fatalf("expected 403 for wildcard scope, got status=%d err=%v", status, err)
	}

	badSig := signTestRS256(t, otherPriv, "RS256", "central-k1", map[string]any{
		"iss": "https://server.edgicode.com",
		"aud": "edge-dhibix",
		"exp": now.Add(5 * time.Minute).Unix(),
	})
	if _, status, err := verifier.VerifyToken(context.Background(), badSig); err == nil || status != http.StatusUnauthorized {
		t.Fatalf("expected 401 for bad signature, got status=%d err=%v", status, err)
	}

	expired := signTestRS256(t, priv, "RS256", "central-k1", map[string]any{
		"iss": "https://server.edgicode.com",
		"aud": "edge-dhibix",
		"exp": now.Add(-2 * time.Minute).Unix(),
	})
	if _, status, err := verifier.VerifyToken(context.Background(), expired); err == nil || status != http.StatusUnauthorized {
		t.Fatalf("expected 401 for expired token, got status=%d err=%v", status, err)
	}

	badAud := signTestRS256(t, priv, "RS256", "central-k1", map[string]any{
		"iss": "https://server.edgicode.com",
		"aud": "edge-sentinel",
		"exp": now.Add(5 * time.Minute).Unix(),
	})
	if _, status, err := verifier.VerifyToken(context.Background(), badAud); err == nil || status != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong audience, got status=%d err=%v", status, err)
	}

	badIss := signTestRS256(t, priv, "RS256", "central-k1", map[string]any{
		"iss": "https://evil.example.com",
		"aud": "edge-dhibix",
		"exp": now.Add(5 * time.Minute).Unix(),
	})
	if _, status, err := verifier.VerifyToken(context.Background(), badIss); err == nil || status != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong issuer, got status=%d err=%v", status, err)
	}
}

func TestCentralVerifierPublicKeyPEMFallback(t *testing.T) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("gen rsa: %v", err)
	}
	pubPEM := rsaPublicPEM(t, &priv.PublicKey)

	pkSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(pubPEM))
	}))
	defer pkSrv.Close()

	verifier := NewCentralVerifier(CentralVerifierConfig{
		PublicKeyURL:     pkSrv.URL,
		AllowedIssuers:   []string{"https://server.edgicode.com"},
		AllowedAudiences: []string{"edge-dhibix"},
	})
	tok := signTestRS256(t, priv, "RS256", "", map[string]any{
		"iss":   "https://server.edgicode.com",
		"sub":   "central",
		"aud":   "edge-dhibix",
		"scope": "health:read metrics:read",
		"exp":   time.Now().Add(5 * time.Minute).Unix(),
	})
	req := httptest.NewRequest(http.MethodGet, "/api/v1/m2m", nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	claims, status, err := verifier.VerifyRequest(req, "metrics:read")
	if err != nil || status != http.StatusOK || !claims.HasAnyScope("health:read") {
		t.Fatalf("expected PEM fallback verification to succeed, status=%d err=%v", status, err)
	}
}

func TestClientRS256AdminVerifyAndEd25519TokenExchange(t *testing.T) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("gen rsa: %v", err)
	}
	pkcs1PEM := string(pem.EncodeToMemory(&pem.Block{
		Type:  "RSA PRIVATE KEY",
		Bytes: x509.MarshalPKCS1PrivateKey(priv),
	}))
	parsedRSA, parsedEd, err := ParsePrivateKey(pkcs1PEM)
	if err != nil || parsedRSA == nil || parsedEd != nil {
		t.Fatalf("ParsePrivateKey RSA failed: err=%v", err)
	}

	verifyCalls := 0
	centralSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/m2m/admin/verify":
			verifyCalls++
			authz := r.Header.Get("Authorization")
			if !strings.HasPrefix(authz, "Bearer ") {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": map[string]any{
					"valid":    true,
					"admin_id": "adm-1",
					"username": "mood",
					"role":     "superadmin",
					"product":  "edge-dhibix",
				},
			})
		case "/api/v1/m2m/token":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token": "ed-access-token",
				"token_type":   "Bearer",
				"expires_in":   300,
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer centralSrv.Close()

	rsaClient := NewClient(Config{
		ServerBaseURL: centralSrv.URL,
		ServiceID:     "edge-dhibix",
		KeyID:         "dhibix-kid",
		Algorithm:     "RS256",
		RSAPrivateKey: parsedRSA,
	})
	res1, err := rsaClient.VerifyAdminToken(context.Background(), "admin-session-tok")
	if err != nil || !res1.Valid || res1.AdminID != "adm-1" {
		t.Fatalf("VerifyAdminToken failed: err=%v res=%+v", err, res1)
	}
	res2, err := rsaClient.VerifyAdminToken(context.Background(), "admin-session-tok")
	if err != nil || !res2.Valid || verifyCalls != 1 {
		t.Fatalf("expected cached admin verify result (calls=%d), err=%v", verifyCalls, err)
	}

	_, edPriv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("gen ed25519: %v", err)
	}
	edClient := NewClient(Config{
		ServerBaseURL: centralSrv.URL,
		ServiceID:     "edge-dhibix",
		KeyID:         "dhibix-ed",
		Algorithm:     "EdDSA",
		PrivateKey:    edPriv,
	})
	tok, err := edClient.GetToken(context.Background(), "identity:read")
	if err != nil || tok != "ed-access-token" {
		t.Fatalf("expected Ed25519 token exchange, got tok=%q err=%v", tok, err)
	}
}
