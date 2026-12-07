package main

import (
	"context"
	"net/http"
	"strings"

	"github.com/edgicode/edge-dhibix/backend/internal/auth"
)

type contextKey string

const userContextKey contextKey = "auth_user"

// AuthUser represents an authenticated Edgicode Central account in request context.
type AuthUser struct {
	ID            string  `json:"id"`
	CentralUserID *string `json:"central_user_id,omitempty"`
	Username      string  `json:"username"`
	Email         string  `json:"email"`
	DisplayName   string  `json:"display_name"`
	GivenName     string  `json:"given_name"`
	Surname       string  `json:"surname"`
	Role          string  `json:"role"`
	Active        bool    `json:"active"`
}

func userFromContext(ctx context.Context) *AuthUser {
	if u, ok := ctx.Value(userContextKey).(*AuthUser); ok {
		return u
	}
	return nil
}

func authUserFromCentral(cu auth.User) *AuthUser {
	centralID := strings.TrimSpace(cu.ID)
	email := strings.ToLower(strings.TrimSpace(cu.Email))
	displayName := strings.TrimSpace(cu.DisplayName)

	username := centralID
	if at := strings.IndexByte(email, '@'); at > 0 {
		username = email[:at]
	} else if email != "" {
		username = email
	}
	if displayName == "" {
		displayName = username
	}

	var givenName, surname string
	if parts := strings.Fields(displayName); len(parts) > 0 {
		givenName = parts[0]
		if len(parts) > 1 {
			surname = strings.Join(parts[1:], " ")
		}
	}

	var centralPtr *string
	if centralID != "" {
		centralPtr = &centralID
	}

	return &AuthUser{
		ID:            centralID,
		CentralUserID: centralPtr,
		Username:      username,
		Email:         email,
		DisplayName:   displayName,
		GivenName:     givenName,
		Surname:       surname,
		Role:          "admin",
		Active:        true,
	}
}

// authMe returns the authenticated Edgicode Central profile.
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
