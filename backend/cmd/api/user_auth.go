package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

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

// authMe returns the authenticated Dhibix administrator profile linked to Edgicode Central.
func (a *API) authMe(w http.ResponseWriter, r *http.Request) {
	u := userFromContext(r.Context())
	if u == nil {
		writeError(w, http.StatusUnauthorized, "not authenticated")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user": map[string]any{
			"id":              u.ID,
			"central_user_id": u.CentralUserID,
			"username":        u.Username,
			"email":           u.Email,
			"display_name":    u.DisplayName,
			"given_name":      u.GivenName,
			"surname":         u.Surname,
			"role":            u.Role,
			"active":          u.Active,
		},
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
	CentralUserID *string `json:"central_user_id"`
	Username      string  `json:"username"`
	Email         string  `json:"email"`
	DisplayName   string  `json:"display_name"`
	GivenName     string  `json:"given_name"`
	Surname       string  `json:"surname"`
	Role          string  `json:"role"`
	Active        *bool   `json:"active"`
}

// createUser provisions a new Dhibix administrator linked to Edgicode Central (by email or central_user_id).
func (a *API) createUser(w http.ResponseWriter, r *http.Request) {
	var in createUserRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	cleanEmail := strings.ToLower(strings.TrimSpace(in.Email))
	if cleanEmail == "" {
		writeError(w, http.StatusBadRequest, "email is required")
		return
	}
	cleanUsername := strings.ToLower(strings.TrimSpace(in.Username))
	if cleanUsername == "" {
		if at := strings.IndexByte(cleanEmail, '@'); at > 0 {
			cleanUsername = cleanEmail[:at]
		} else {
			writeError(w, http.StatusBadRequest, "username is required")
			return
		}
	}

	role := strings.ToLower(strings.TrimSpace(in.Role))
	if role != "super_admin" && role != "admin" && role != "operator" && role != "viewer" {
		role = "admin"
	}

	caller := userFromContext(r.Context())
	if role == "super_admin" && caller != nil && caller.Role != "super_admin" {
		writeError(w, http.StatusForbidden, "only super administrators may grant super administrator role")
		return
	}

	if _, err := a.store.GetUserByUsername(r.Context(), cleanUsername); err == nil {
		writeError(w, http.StatusConflict, "a user with this username already exists")
		return
	}
	if _, err := a.store.GetUserByEmail(r.Context(), cleanEmail); err == nil {
		writeError(w, http.StatusConflict, "a user with this email already exists")
		return
	}

	active := true
	if in.Active != nil {
		active = *in.Active
	}

	var centralPtr *string
	if in.CentralUserID != nil {
		if trimmed := strings.TrimSpace(*in.CentralUserID); trimmed != "" {
			centralPtr = &trimmed
		}
	}

	given := strings.TrimSpace(in.GivenName)
	surname := strings.TrimSpace(in.Surname)
	display := strings.TrimSpace(in.DisplayName)
	if display == "" {
		display = strings.TrimSpace(given + " " + surname)
	}

	now := time.Now().UTC()
	newUser := &store.User{
		ID:            uuid.NewString(),
		CentralUserID: centralPtr,
		Username:      cleanUsername,
		Email:         cleanEmail,
		DisplayName:   display,
		GivenName:     given,
		Surname:       surname,
		Role:          role,
		Active:        active,
		CreatedAt:     now,
		UpdatedAt:     now,
	}

	if err := a.store.CreateUser(r.Context(), newUser); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "username, email, or central user id already in use")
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
	CentralUserID *string `json:"central_user_id"`
	Username      *string `json:"username"`
	Email         *string `json:"email"`
	DisplayName   *string `json:"display_name"`
	GivenName     *string `json:"given_name"`
	Surname       *string `json:"surname"`
	Role          *string `json:"role"`
	Active        *bool   `json:"active"`
}

// updateUser modifies an existing Dhibix administrator account.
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

	if in.CentralUserID != nil {
		trimmed := strings.TrimSpace(*in.CentralUserID)
		if trimmed == "" {
			target.CentralUserID = nil
		} else {
			target.CentralUserID = &trimmed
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
		if cleanEmail != strings.ToLower(target.Email) {
			if existing, err := a.store.GetUserByEmail(r.Context(), cleanEmail); err == nil && existing != nil && existing.ID != target.ID {
				writeError(w, http.StatusConflict, "a user with this email already exists")
				return
			}
			target.Email = cleanEmail
		}
	}

	if in.DisplayName != nil {
		target.DisplayName = strings.TrimSpace(*in.DisplayName)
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
	if in.Active != nil {
		if caller != nil && caller.ID == target.ID && !*in.Active {
			writeError(w, http.StatusBadRequest, "cannot disable your own account")
			return
		}
		target.Active = *in.Active
	}

	if target.DisplayName == "" {
		target.DisplayName = strings.TrimSpace(target.GivenName + " " + target.Surname)
	}

	target.UpdatedAt = time.Now().UTC()
	if err := a.store.UpdateUser(r.Context(), target); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			writeError(w, http.StatusConflict, "username, email, or central user id already in use")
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
		"active":   target.Active,
	})
	writeJSON(w, http.StatusOK, target)
}

// deleteUser removes a user account.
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
