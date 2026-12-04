package auth

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"sync"
	"time"
)

type JWK struct {
	Kty string `json:"kty"`
	Kid string `json:"kid"`
	Use string `json:"use"`
	Alg string `json:"alg"`
	N   string `json:"n"`
	E   string `json:"e"`
	Crv string `json:"crv"`
	X   string `json:"x"`
	Y   string `json:"y"`
}

type JWKSResponse struct {
	Keys []JWK `json:"keys"`
}

type KeySet struct {
	url       string
	client    *http.Client
	mu        sync.RWMutex
	keys      map[string]crypto.PublicKey
	lastFetch time.Time
	cacheTTL  time.Duration
}

func NewKeySet(jwksURL string) *KeySet {
	return &KeySet{
		url:      jwksURL,
		client:   &http.Client{Timeout: 10 * time.Second},
		keys:     make(map[string]crypto.PublicKey),
		cacheTTL: 1 * time.Hour,
	}
}

func (ks *KeySet) GetPublicKey(kid string) (crypto.PublicKey, error) {
	if ks == nil || ks.url == "" {
		return nil, fmt.Errorf("%w: jwks key set not configured", ErrIdentityUnavailable)
	}
	ks.mu.RLock()
	key, found := ks.keys[kid]
	expired := time.Since(ks.lastFetch) > ks.cacheTTL
	ks.mu.RUnlock()

	if found && !expired {
		return key, nil
	}

	if err := ks.refresh(); err != nil {
		if found {
			return key, nil // stale fallback
		}
		return nil, err
	}

	ks.mu.RLock()
	defer ks.mu.RUnlock()
	key, found = ks.keys[kid]
	if !found {
		return nil, fmt.Errorf("public key with kid %q not found in JWKS", kid)
	}
	return key, nil
}

func (ks *KeySet) refresh() error {
	ks.mu.Lock()
	defer ks.mu.Unlock()

	resp, err := ks.client.Get(ks.url)
	if err != nil {
		return fmt.Errorf("%w: fetch jwks: %v", ErrIdentityUnavailable, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 500 {
		return fmt.Errorf("%w: fetch jwks: status %d", ErrIdentityUnavailable, resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("fetch jwks: status %d", resp.StatusCode)
	}

	var data JWKSResponse
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		return fmt.Errorf("decode jwks: %w", err)
	}

	newMap := make(map[string]crypto.PublicKey)
	for _, k := range data.Keys {
		pub, err := parseKey(k)
		if err == nil {
			newMap[k.Kid] = pub
		}
	}

	ks.keys = newMap
	ks.lastFetch = time.Now()
	return nil
}

func parseKey(k JWK) (crypto.PublicKey, error) {
	switch k.Kty {
	case "RSA":
		nBytes, err := base64.RawURLEncoding.DecodeString(k.N)
		if err != nil {
			return nil, err
		}
		eBytes, err := base64.RawURLEncoding.DecodeString(k.E)
		if err != nil {
			return nil, err
		}
		var eInt int
		for _, b := range eBytes {
			eInt = (eInt << 8) | int(b)
		}
		return &rsa.PublicKey{
			N: new(big.Int).SetBytes(nBytes),
			E: eInt,
		}, nil

	case "OKP": // Ed25519
		if k.Crv == "Ed25519" {
			xBytes, err := base64.RawURLEncoding.DecodeString(k.X)
			if err != nil {
				return nil, err
			}
			return ed25519.PublicKey(xBytes), nil
		}
		return nil, errors.New("unsupported OKP curve")

	case "EC":
		var curve elliptic.Curve
		switch k.Crv {
		case "P-256":
			curve = elliptic.P256()
		case "P-384":
			curve = elliptic.P384()
		default:
			return nil, errors.New("unsupported EC curve")
		}
		xBytes, err := base64.RawURLEncoding.DecodeString(k.X)
		if err != nil {
			return nil, err
		}
		yBytes, err := base64.RawURLEncoding.DecodeString(k.Y)
		if err != nil {
			return nil, err
		}
		return &ecdsa.PublicKey{
			Curve: curve,
			X:     new(big.Int).SetBytes(xBytes),
			Y:     new(big.Int).SetBytes(yBytes),
		}, nil

	default:
		return nil, fmt.Errorf("unsupported key type %s", k.Kty)
	}
}
