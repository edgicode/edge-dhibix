package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"github.com/edgicode/server-admin/backend/internal/store"
)

type contextKey string

const userContextKey contextKey = "auth_user"

func userFromContext(ctx context.Context) *store.User {
	if u, ok := ctx.Value(userContextKey).(*store.User); ok {
		return u
	}
	return nil
}

// seedSuperAdmin verifies if the default super admin account exists, and creates it if missing.
func (a *API) seedSuperAdmin(ctx context.Context) error {
	exists, err := a.store.SuperAdminExists(ctx)
	if err != nil {
		return fmt.Errorf("checking super admin existence: %w", err)
	}
	if exists {
		log.Printf("Super admin exists; skipping seeding")
		return nil
	}

	// Super admin specification:
	// Work email: mahmood.kaliika@edgicode.com
	// Username: mood810
	// Password: Strong@123 (marked as temporary password)
	// Surname: Kaliika
	// Given name: Mahmood
	hash, err := bcrypt.GenerateFromPassword([]byte("Strong@123"), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("hashing initial password: %w", err)
	}

	now := time.Now().UTC()
	u := &store.User{
		ID:                 uuid.NewString(),
		Username:           "mood810",
		Email:              "mahmood.kaliika@edgicode.com",
		PasswordHash:       string(hash),
		GivenName:          "Mahmood",
		Surname:            "Kaliika",
		Role:               "super_admin",
		MustChangePassword: true,
		CreatedAt:          now,
		UpdatedAt:          now,
	}

	if err := a.store.CreateUser(ctx, u); err != nil {
		return fmt.Errorf("seeding super admin: %w", err)
	}

	log.Printf("Seeded initial super admin: %s (%s) with temporary password", u.Username, u.Email)
	return nil
}

// login handles user authentication with username (or email) and password.
func (a *API) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	in.Username = strings.TrimSpace(in.Username)
	if in.Username == "" || in.Password == "" {
		writeError(w, http.StatusBadRequest, "username and password are required")
		return
	}

	client := clientKey(r)
	if ok, wait := a.authFailLimit.Allow(client); !ok {
		tooMany(w, wait, "too many failed login attempts, please try again later")
		return
	}

	u, err := a.store.GetUserByUsernameOrEmail(r.Context(), in.Username)
	if err != nil || bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(in.Password)) != nil {
		writeError(w, http.StatusUnauthorized, "invalid username or password")
		return
	}

	a.authFailLimit.Refund(client)

	// Issue 1-hour session token
	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to generate session")
		return
	}
	token := hex.EncodeToString(tokenBytes)
	tokenHash := a.hashToken(token)

	now := time.Now().UTC()
	expiresAt := now.Add(1 * time.Hour)

	sess := &store.Session{
		ID:        uuid.NewString(),
		TokenHash: tokenHash,
		UserID:    u.ID,
		ExpiresAt: expiresAt,
		CreatedAt: now,
		IPAddress: client,
		UserAgent: r.UserAgent(),
	}

	if err := a.store.CreateSession(r.Context(), sess); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to persist session")
		return
	}

	a.audit(r, "user.login", "", map[string]any{
		"user_id":              u.ID,
		"username":             u.Username,
		"must_change_password": u.MustChangePassword,
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"token":              token,
		"expires_at":         expiresAt.Format(time.RFC3339),
		"expires_in_seconds": 3600,
		"user": map[string]any{
			"id":                   u.ID,
			"username":             u.Username,
			"email":                u.Email,
			"given_name":           u.GivenName,
			"surname":              u.Surname,
			"role":                 u.Role,
			"must_change_password": u.MustChangePassword,
		},
	})
}

// authMe returns current authenticated user profile and session expiration.
func (a *API) authMe(w http.ResponseWriter, r *http.Request) {
	u := userFromContext(r.Context())
	if u == nil {
		writeError(w, http.StatusUnauthorized, "not authenticated")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"user": map[string]any{
			"id":                   u.ID,
			"username":             u.Username,
			"email":                u.Email,
			"given_name":           u.GivenName,
			"surname":              u.Surname,
			"role":                 u.Role,
			"must_change_password": u.MustChangePassword,
		},
	})
}

// changePassword updates the user's password and clears the must_change_password flag.
func (a *API) changePassword(w http.ResponseWriter, r *http.Request) {
	u := userFromContext(r.Context())
	if u == nil {
		writeError(w, http.StatusUnauthorized, "authentication required")
		return
	}

	var in struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	if in.CurrentPassword == "" || in.NewPassword == "" {
		writeError(w, http.StatusBadRequest, "current password and new password are required")
		return
	}

	if len(in.NewPassword) < 8 {
		writeError(w, http.StatusBadRequest, "new password must be at least 8 characters long")
		return
	}

	// Verify current password against fresh record from DB
	freshUser, err := a.store.GetUserByID(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database error")
		return
	}

	if err := bcrypt.CompareHashAndPassword([]byte(freshUser.PasswordHash), []byte(in.CurrentPassword)); err != nil {
		writeError(w, http.StatusBadRequest, "current password is incorrect")
		return
	}

	newHash, err := bcrypt.GenerateFromPassword([]byte(in.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to hash password")
		return
	}

	if err := a.store.UpdatePassword(r.Context(), u.ID, string(newHash), false); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update password")
		return
	}

	a.audit(r, "user.password_changed", "", map[string]any{
		"user_id":  u.ID,
		"username": u.Username,
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"message": "password updated successfully",
	})
}

// logout invalidates the caller's active session.
func (a *API) logout(w http.ResponseWriter, r *http.Request) {
	token := bearer(r)
	if token == "" {
		if c, err := r.Cookie("server_admin_token"); err == nil && c.Value != "" {
			token = c.Value
		}
	}

	if token != "" {
		_ = a.store.DeleteSession(r.Context(), a.hashToken(token))
		a.audit(r, "user.logout", "", nil)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"message": "logged out",
	})
}

// listUsers returns the roster of accounts for the administration dashboard.
func (a *API) listUsers(w http.ResponseWriter, r *http.Request) {
	users, err := a.store.ListUsers(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database error")
		return
	}
	writeJSON(w, http.StatusOK, users)
}
