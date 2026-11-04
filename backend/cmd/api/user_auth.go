package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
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

// login handles user authentication with username and password.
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

	u, err := a.store.GetUserByUsername(r.Context(), in.Username)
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

type createUserRequest struct {
	Username           string `json:"username"`
	Email              string `json:"email"`
	GivenName          string `json:"given_name"`
	Surname            string `json:"surname"`
	Role               string `json:"role"`
	Password           string `json:"password"`
	MustChangePassword *bool  `json:"must_change_password"`
}

// createUser provisions a new administrator account.
func (a *API) createUser(w http.ResponseWriter, r *http.Request) {
	var in createUserRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	cleanUsername := strings.ToLower(strings.TrimSpace(in.Username))
	cleanEmail := strings.ToLower(strings.TrimSpace(in.Email))

	if cleanUsername == "" {
		writeError(w, http.StatusBadRequest, "username is required")
		return
	}
	if cleanEmail == "" {
		writeError(w, http.StatusBadRequest, "email is required")
		return
	}
	if len(in.Password) < 8 {
		writeError(w, http.StatusBadRequest, "password must be at least 8 characters")
		return
	}

	role := strings.ToLower(strings.TrimSpace(in.Role))
	if role != "super_admin" && role != "admin" && role != "operator" && role != "viewer" {
		role = "admin"
	}

	// Check if username already exists
	if _, err := a.store.GetUserByUsername(r.Context(), cleanUsername); err == nil {
		writeError(w, http.StatusConflict, "a user with this username already exists")
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to hash password")
		return
	}

	mustChange := true
	if in.MustChangePassword != nil {
		mustChange = *in.MustChangePassword
	}

	now := time.Now().UTC()
	newUser := &store.User{
		ID:                 uuid.NewString(),
		Username:           cleanUsername,
		Email:              cleanEmail,
		PasswordHash:       string(hash),
		GivenName:          strings.TrimSpace(in.GivenName),
		Surname:            strings.TrimSpace(in.Surname),
		Role:               role,
		MustChangePassword: mustChange,
		CreatedAt:          now,
		UpdatedAt:          now,
	}

	if err := a.store.CreateUser(r.Context(), newUser); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "username or email already in use")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to create user: "+err.Error())
		return
	}

	a.audit(r, "user.created", "", map[string]any{
		"user_id":  newUser.ID,
		"username": newUser.Username,
		"email":    newUser.Email,
		"role":     newUser.Role,
	})

	writeJSON(w, http.StatusCreated, newUser)
}

// getUser retrieves a single user by ID.
func (a *API) getUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if id == "" {
		writeError(w, http.StatusBadRequest, "user id is required")
		return
	}
	u, err := a.store.GetUserByID(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database error")
		return
	}
	writeJSON(w, http.StatusOK, u)
}

type updateUserRequest struct {
	Username           *string `json:"username"`
	Email              *string `json:"email"`
	GivenName          *string `json:"given_name"`
	Surname            *string `json:"surname"`
	Role               *string `json:"role"`
	Password           *string `json:"password"`
	MustChangePassword *bool   `json:"must_change_password"`
}

// updateUser modifies an existing administrator account.
func (a *API) updateUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if id == "" {
		writeError(w, http.StatusBadRequest, "user id is required")
		return
	}

	var in updateUserRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	target, err := a.store.GetUserByID(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database error")
		return
	}

	caller := userFromContext(r.Context())
	if strings.EqualFold(id, store.ProtectedUserID) || strings.EqualFold(target.ID, store.ProtectedUserID) {
		if caller == nil || !strings.EqualFold(caller.ID, store.ProtectedUserID) {
			writeError(w, http.StatusForbidden, "user "+store.ProtectedUserID+" is protected and can only be edited by themselves")
			return
		}
	}

	if caller != nil {
		if target.Role == "super_admin" && caller.Role != "super_admin" && caller.ID != target.ID {
			writeError(w, http.StatusForbidden, "only super administrators may edit a super administrator")
			return
		}
	}

	if in.Username != nil {
		cleanUsername := strings.ToLower(strings.TrimSpace(*in.Username))
		if cleanUsername == "" {
			writeError(w, http.StatusBadRequest, "username cannot be empty")
			return
		}
		if cleanUsername != strings.ToLower(target.Username) {
			if existing, err := a.store.GetUserByUsername(r.Context(), cleanUsername); err == nil && existing != nil && existing.ID != target.ID {
				writeError(w, http.StatusConflict, "a user with this username already exists")
				return
			}
			target.Username = cleanUsername
		}
	}

	if in.Email != nil {
		cleanEmail := strings.ToLower(strings.TrimSpace(*in.Email))
		if cleanEmail == "" {
			writeError(w, http.StatusBadRequest, "email cannot be empty")
			return
		}
		target.Email = cleanEmail
	}

	if in.GivenName != nil {
		target.GivenName = strings.TrimSpace(*in.GivenName)
	}

	if in.Surname != nil {
		target.Surname = strings.TrimSpace(*in.Surname)
	}

	if in.Role != nil {
		role := strings.ToLower(strings.TrimSpace(*in.Role))
		if role != "super_admin" && role != "admin" && role != "operator" && role != "viewer" {
			role = "admin"
		}
		if role == "super_admin" && caller != nil && caller.Role != "super_admin" {
			writeError(w, http.StatusForbidden, "only super administrators may grant super administrator role")
			return
		}
		target.Role = role
	}

	if in.Password != nil && strings.TrimSpace(*in.Password) != "" {
		if len(*in.Password) < 8 {
			writeError(w, http.StatusBadRequest, "password must be at least 8 characters")
			return
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(*in.Password), bcrypt.DefaultCost)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to hash password")
			return
		}
		target.PasswordHash = string(hash)
	}

	if in.MustChangePassword != nil {
		target.MustChangePassword = *in.MustChangePassword
	}

	target.UpdatedAt = time.Now().UTC()

	if err := a.store.UpdateUser(r.Context(), target); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "username or email already in use")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to update user: "+err.Error())
		return
	}

	a.audit(r, "user.updated", "", map[string]any{
		"user_id":  target.ID,
		"username": target.Username,
		"email":    target.Email,
		"role":     target.Role,
	})

	writeJSON(w, http.StatusOK, target)
}

// deleteUser removes a user account and invalidates their active sessions.
func (a *API) deleteUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if id == "" {
		writeError(w, http.StatusBadRequest, "user id is required")
		return
	}

	if strings.EqualFold(id, store.ProtectedUserID) {
		writeError(w, http.StatusForbidden, "user "+store.ProtectedUserID+" is protected and cannot be deleted")
		return
	}

	target, err := a.store.GetUserByID(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database error")
		return
	}

	caller := userFromContext(r.Context())
	if caller != nil {
		if caller.ID == id {
			writeError(w, http.StatusBadRequest, "cannot delete your own account")
			return
		}
		if target.Role == "super_admin" && caller.Role != "super_admin" {
			writeError(w, http.StatusForbidden, "only super administrators may delete a super administrator")
			return
		}
	}

	_ = a.store.DeleteUserSessions(r.Context(), id)
	if err := a.store.DeleteUser(r.Context(), id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "user not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to delete user")
		return
	}

	a.audit(r, "user.deleted", "", map[string]any{
		"user_id":  id,
		"username": target.Username,
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"message": "user deleted",
	})
}
