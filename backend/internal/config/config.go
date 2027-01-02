// Package config reads monitoring and authentication settings from the environment.
package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// Monitoring holds heartbeat-freshness thresholds and retention windows.
type Monitoring struct {
	// OnlineWindow: a heartbeat newer than this means "online".
	OnlineWindow time.Duration
	// OfflineAfter: a heartbeat older than this means "offline". Between the
	// two the server is "stale".
	OfflineAfter time.Duration
	// RawRetention is how long full-resolution samples are kept.
	RawRetention time.Duration
	// RollupRetention is how long 5-minute aggregates are kept.
	RollupRetention time.Duration
	// MaintenanceInterval is how often rollups/retention/status jobs run.
	MaintenanceInterval time.Duration
	// IngestRatePerSec / IngestBurst bound heartbeats per server (token
	// bucket). The burst lets an agent replay its backlog after an outage.
	IngestRatePerSec float64
	IngestBurst      int
	// AuthFailuresPerMin / AuthFailureBurst bound failed agent
	// authentications per client IP, slowing credential guessing.
	AuthFailuresPerMin float64
	AuthFailureBurst   int
}

// CentralAuth holds Edgicode Central identity and OAuth 2.0 settings.
type CentralAuth struct {
	EdgicodeServerURL           string
	JWKSURL                     string
	JWTIssuer                   string
	OAuthClientID               string
	OAuthClientSecret           string
	OAuthRedirectURI            string
	OAuthStateSecret            string
	FrontendURL                 string
	CookieDomain                string
	CookieSecure                bool
	OAuthIntrospectURL          string
	OAuthIntrospectClientID     string
	OAuthIntrospectClientSecret string
	OAuthAudiences              []string
	OAuthRequireIntrospection   bool
}

// M2M holds Edgicode Central service-to-service (M2M) configuration.
type M2M struct {
	EdgicodeServerURL string
	ServiceID         string
	KeyID             string
	Algorithm         string
	PrivateKey        string
	JWKSURL           string
	PublicKeyURL      string
	Issuer            string
	Audiences         []string
	CentralPublicKey  string
}

// Defaults match the documented recommendation (90s / 5m).
func Defaults() Monitoring {
	return Monitoring{
		OnlineWindow:        90 * time.Second,
		OfflineAfter:        5 * time.Minute,
		RawRetention:        7 * 24 * time.Hour,
		RollupRetention:     90 * 24 * time.Hour,
		MaintenanceInterval: time.Minute,
		IngestRatePerSec:    1,
		IngestBurst:         60,
		AuthFailuresPerMin:  10,
		AuthFailureBurst:    20,
	}
}

func envOrLookup(lookup func(string) (string, bool), key, fallback string) string {
	if v, ok := lookup(key); ok {
		if trimmed := strings.TrimSpace(v); trimmed != "" {
			return trimmed
		}
	}
	return fallback
}

func parseBool(raw string) bool {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "1", "true", "yes", "on":
		return true
	default:
		return false
	}
}

// CentralAuthFromEnv loads Edgicode Central authentication configuration from the environment.
func CentralAuthFromEnv(lookup func(string) (string, bool)) (CentralAuth, error) {
	if lookup == nil {
		lookup = os.LookupEnv
	}
	serverURL := strings.TrimRight(envOrLookup(lookup, "CENTRAL_SERVER_URL", envOrLookup(lookup, "EDGICODE_SERVER_URL", "https://server.edgicode.com")), "/")
	issuer := strings.TrimRight(envOrLookup(lookup, "OAUTH_ISSUER", envOrLookup(lookup, "JWT_ISSUER", serverURL)), "/")
	jwksURL := envOrLookup(lookup, "JWKS_URL", serverURL+"/api/v1/oauth/jwks")
	introspectURL := envOrLookup(lookup, "OAUTH_INTROSPECT_URL", serverURL+"/api/v1/oauth/introspect")
	audRaw := envOrLookup(lookup, "OAUTH_AUDIENCE", envOrLookup(lookup, "JWT_AUDIENCE", "https://dhibix-api.edgicode.com,dhibix-api.edgicode.com"))

	var audiences []string
	for _, item := range strings.Split(audRaw, ",") {
		if clean := strings.TrimRight(strings.TrimSpace(item), "/"); clean != "" {
			audiences = append(audiences, clean)
		}
	}
	if len(audiences) == 0 {
		audiences = []string{"https://dhibix-api.edgicode.com", "dhibix-api.edgicode.com"}
	}

	reqRaw, _ := lookup("OAUTH_REQUIRE_INTROSPECTION")
	cID, _ := lookup("OAUTH_INTROSPECT_CLIENT_ID")
	cSec, _ := lookup("OAUTH_INTROSPECT_CLIENT_SECRET")
	oauthCID := envOrLookup(lookup, "OAUTH_CLIENT_ID", strings.TrimSpace(cID))
	oauthCSec := envOrLookup(lookup, "OAUTH_CLIENT_SECRET", strings.TrimSpace(cSec))
	envVal, _ := lookup("APP_ENV")
	isProd := strings.EqualFold(strings.TrimSpace(envVal), "production")
	frontendURL := strings.TrimRight(envOrLookup(lookup, "DHIBIX_FRONTEND_URL", envOrLookup(lookup, "FRONTEND_URL", "https://dhibix.edgicode.com")), "/")
	redirectURI := envOrLookup(lookup, "OAUTH_REDIRECT_URI", frontendURL+"/auth/callback")
	stateSecret := envOrLookup(lookup, "OAUTH_STATE_SECRET", envOrLookup(lookup, "AUTH_STATE_SECRET", ""))
	if stateSecret == "" && !isProd {
		stateSecret = "edge-dhibix-dev-oauth-state-secret-min-32"
	}
	cookieDomain := envOrLookup(lookup, "SESSION_COOKIE_DOMAIN", "")
	if isProd && cookieDomain == "" {
		cookieDomain = ".edgicode.com"
	}
	cookieSecRaw, hasCookieSec := lookup("COOKIE_SECURE")
	cookieSecure := isProd
	if hasCookieSec && strings.TrimSpace(cookieSecRaw) != "" {
		cookieSecure = parseBool(cookieSecRaw)
	}

	c := CentralAuth{
		EdgicodeServerURL:           serverURL,
		JWKSURL:                     jwksURL,
		JWTIssuer:                   issuer,
		OAuthClientID:               oauthCID,
		OAuthClientSecret:           oauthCSec,
		OAuthRedirectURI:            redirectURI,
		OAuthStateSecret:            stateSecret,
		FrontendURL:                 frontendURL,
		CookieDomain:                cookieDomain,
		CookieSecure:                cookieSecure,
		OAuthIntrospectURL:          introspectURL,
		OAuthIntrospectClientID:     strings.TrimSpace(cID),
		OAuthIntrospectClientSecret: strings.TrimSpace(cSec),
		OAuthAudiences:              audiences,
		OAuthRequireIntrospection:   parseBool(reqRaw),
	}

	for name, value := range map[string]string{
		"EDGICODE_SERVER_URL":  c.EdgicodeServerURL,
		"JWKS_URL":             c.JWKSURL,
		"OAUTH_INTROSPECT_URL": c.OAuthIntrospectURL,
	} {
		u, err := url.Parse(value)
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.User != nil {
			return c, errors.New(name + " must be a valid absolute URL")
		}
		if isProd && u.Scheme != "https" {
			return c, errors.New(name + " must use HTTPS in production")
		}
	}
	return c, nil
}

// M2MFromEnv loads Edgicode Central M2M configuration from the environment.
func M2MFromEnv(lookup func(string) (string, bool)) (M2M, error) {
	if lookup == nil {
		lookup = os.LookupEnv
	}
	serverURL := strings.TrimRight(envOrLookup(lookup, "EDGICODE_SERVER_URL", "https://server.edgicode.com"), "/")
	serviceID := envOrLookup(lookup, "M2M_SERVICE_ID", "edge-dhibix")
	jwksURL := envOrLookup(lookup, "M2M_JWKS_URL", serverURL+"/api/v1/m2m/jwks.json")
	pubKeyURL := envOrLookup(lookup, "M2M_PUBLIC_KEY_URL", serverURL+"/api/v1/m2m/public-key")
	issuer := strings.TrimRight(envOrLookup(lookup, "M2M_ISSUER", envOrLookup(lookup, "JWT_ISSUER", serverURL)), "/")

	var audiences []string
	if raw, ok := lookup("M2M_AUDIENCE"); ok && strings.TrimSpace(raw) != "" {
		for _, item := range strings.Split(raw, ",") {
			if clean := strings.TrimRight(strings.TrimSpace(item), "/"); clean != "" {
				audiences = append(audiences, clean)
			}
		}
	} else if svcEnv, ok := lookup("M2M_SERVICE_ID"); ok && strings.TrimSpace(svcEnv) != "" {
		audiences = []string{strings.TrimSpace(svcEnv)}
	} else {
		audiences = []string{"edge-dhibix", "dhibix-api.edgicode.com", "https://dhibix-api.edgicode.com"}
	}

	keyID, _ := lookup("M2M_KEY_ID")
	privKey, _ := lookup("M2M_PRIVATE_KEY")
	centralPub := envOrLookup(lookup, "M2M_CENTRAL_PUBLIC_KEY", envOrLookup(lookup, "CENTRAL_M2M_PUBLIC_KEY", ""))

	c := M2M{
		EdgicodeServerURL: serverURL,
		ServiceID:         serviceID,
		KeyID:             strings.TrimSpace(keyID),
		Algorithm:         envOrLookup(lookup, "M2M_ALGORITHM", "RS256"),
		PrivateKey:        strings.TrimSpace(privKey),
		JWKSURL:           jwksURL,
		PublicKeyURL:      pubKeyURL,
		Issuer:            issuer,
		Audiences:         audiences,
		CentralPublicKey:  centralPub,
	}

	envVal, _ := lookup("APP_ENV")
	isProd := strings.EqualFold(strings.TrimSpace(envVal), "production")
	for name, value := range map[string]string{
		"EDGICODE_SERVER_URL": c.EdgicodeServerURL,
		"M2M_JWKS_URL":        c.JWKSURL,
		"M2M_PUBLIC_KEY_URL":  c.PublicKeyURL,
	} {
		u, err := url.Parse(value)
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.User != nil {
			return c, errors.New(name + " must be a valid absolute URL")
		}
		if isProd && u.Scheme != "https" {
			return c, errors.New(name + " must use HTTPS in production")
		}
	}
	return c, nil
}

// FromEnv loads overrides. lookup is os.LookupEnv in production.
func FromEnv(lookup func(string) (string, bool)) (Monitoring, error) {
	if lookup == nil {
		lookup = os.LookupEnv
	}
	m := Defaults()
	for _, f := range []struct {
		key string
		dst *time.Duration
	}{
		{"STATUS_ONLINE_WINDOW", &m.OnlineWindow},
		{"STATUS_OFFLINE_AFTER", &m.OfflineAfter},
		{"METRICS_RAW_RETENTION", &m.RawRetention},
		{"METRICS_ROLLUP_RETENTION", &m.RollupRetention},
		{"MAINTENANCE_INTERVAL", &m.MaintenanceInterval},
	} {
		v, ok := lookup(f.key)
		if !ok || v == "" {
			continue
		}
		d, err := parseDuration(v)
		if err != nil || d <= 0 {
			return m, fmt.Errorf("%s: invalid duration %q", f.key, v)
		}
		*f.dst = d
	}
	for _, f := range []struct {
		key string
		dst *float64
	}{{"INGEST_RATE_PER_SEC", &m.IngestRatePerSec}, {"AUTH_FAILURES_PER_MIN", &m.AuthFailuresPerMin}} {
		if v, ok := lookup(f.key); ok && v != "" {
			x, err := strconv.ParseFloat(v, 64)
			if err != nil || x < 0 {
				return m, fmt.Errorf("%s: invalid number %q", f.key, v)
			}
			*f.dst = x
		}
	}
	for _, f := range []struct {
		key string
		dst *int
	}{{"INGEST_BURST", &m.IngestBurst}, {"AUTH_FAILURE_BURST", &m.AuthFailureBurst}} {
		if v, ok := lookup(f.key); ok && v != "" {
			n, err := strconv.Atoi(v)
			if err != nil || n < 1 {
				return m, fmt.Errorf("%s: invalid count %q", f.key, v)
			}
			*f.dst = n
		}
	}
	if m.OfflineAfter <= m.OnlineWindow {
		return m, fmt.Errorf("STATUS_OFFLINE_AFTER (%v) must be greater than STATUS_ONLINE_WINDOW (%v)", m.OfflineAfter, m.OnlineWindow)
	}
	if m.RawRetention < 24*time.Hour {
		return m, fmt.Errorf("METRICS_RAW_RETENTION must be at least 24h")
	}
	if m.RollupRetention < m.RawRetention {
		return m, fmt.Errorf("METRICS_ROLLUP_RETENTION must be >= METRICS_RAW_RETENTION")
	}
	return m, nil
}

// parseDuration accepts Go durations plus a "d" (day) suffix, e.g. "30d".
func parseDuration(v string) (time.Duration, error) {
	if n := len(v); n > 1 && v[n-1] == 'd' {
		var days int
		if _, err := fmt.Sscanf(v[:n-1], "%d", &days); err != nil {
			return 0, err
		}
		return time.Duration(days) * 24 * time.Hour, nil
	}
	return time.ParseDuration(v)
}
