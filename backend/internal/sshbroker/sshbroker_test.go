package sshbroker

import (
	"crypto/rand"
	"encoding/hex"
	"testing"
)

func TestSealer(t *testing.T) {
	keyBytes := make([]byte, 32)
	if _, err := rand.Read(keyBytes); err != nil {
		t.Fatalf("rand.Read failed: %v", err)
	}
	keyHex := hex.EncodeToString(keyBytes)

	sealer, err := NewSealer(keyHex)
	if err != nil {
		t.Fatalf("NewSealer failed: %v", err)
	}

	plaintext := []byte("secret_ssh_password_12345")
	ad := "server-uuid-1"

	sealed, err := sealer.Seal(plaintext, ad)
	if err != nil {
		t.Fatalf("Seal failed: %v", err)
	}

	opened, err := sealer.Open(sealed, ad)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	if string(opened) != string(plaintext) {
		t.Fatalf("want %s, got %s", plaintext, opened)
	}

	// AD mismatch
	if _, err := sealer.Open(sealed, "other-server-uuid"); err == nil {
		t.Fatalf("expected error on AD mismatch, got nil")
	}

	// Tampered ciphertext
	sealed[len(sealed)-1] ^= 0xff
	if _, err := sealer.Open(sealed, ad); err == nil {
		t.Fatalf("expected error on corrupted ciphertext, got nil")
	}
}

func TestClampDim(t *testing.T) {
	if got := ClampDim(0, 80); got != 80 {
		t.Errorf("ClampDim(0, 80) = %d, want 80", got)
	}
	if got := ClampDim(-5, 24); got != 24 {
		t.Errorf("ClampDim(-5, 24) = %d, want 24", got)
	}
	if got := ClampDim(600, 80); got != 500 {
		t.Errorf("ClampDim(600, 80) = %d, want 500", got)
	}
	if got := ClampDim(120, 80); got != 120 {
		t.Errorf("ClampDim(120, 80) = %d, want 120", got)
	}
}

func TestValidateSecret(t *testing.T) {
	if err := ValidateSecret("password", nil); err == nil {
		t.Errorf("expected error for empty secret")
	}
	if err := ValidateSecret("password", []byte("valid-password")); err != nil {
		t.Errorf("unexpected error: %v", err)
	}
	if err := ValidateSecret("private_key", []byte("not-a-private-key")); err == nil {
		t.Errorf("expected error for invalid private key")
	}
}
