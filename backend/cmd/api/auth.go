package main

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/edgicode/server-admin/backend/internal/store"
)

// bearer extracts a bearer token from the Authorization header.
func bearer(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && strings.EqualFold(h[:7], "Bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

// extractToken retrieves the bearer or session token from Authorization header or cookie.
func extractToken(r *http.Request) string {
	if t := bearer(r); t != "" {
		return t
	}
	if t := strings.TrimSpace(r.Header.Get("X-Auth-Token")); t != "" {
		return t
	}
	if c, err := r.Cookie("server_admin_token"); err == nil && strings.TrimSpace(c.Value) != "" {
		return strings.TrimSpace(c.Value)
	}
	return ""
}

// requireAdmin protects dashboard/management routes with user sessions or ADMIN_API_TOKEN.
// When a session is valid, the authenticated user is injected into the request context.
func (a *API) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t := extractToken(r)
		if t != "" {
			tokenHash := a.hashToken(t)

			// 1. Verify against active user sessions
			sess, user, err := a.store.GetSessionAndUser(r.Context(), tokenHash)
			if err == nil && sess != nil && user != nil {
				ctx := context.WithValue(r.Context(), userContextKey, user)
				next.ServeHTTP(w, r.WithContext(ctx))
				return
			}

			// 2. Fall back to static ADMIN_API_TOKEN if configured
			if a.adminToken != "" && constantEqual(tokenHash, a.adminTokenHash) {
				next.ServeHTTP(w, r)
				return
			}

			writeError(w, http.StatusUnauthorized, "session expired or invalid")
			return
		}

		if a.adminToken == "" {
			hasAdmin, _ := a.store.SuperAdminExists(r.Context())
			if !hasAdmin {
				next.ServeHTTP(w, r)
				return
			}
		}

		writeError(w, http.StatusUnauthorized, "authentication required")
	})
}

// actor names the caller for audit records. Prefers the authenticated user from context.
func (a *API) actor(r *http.Request) string {
	if u := userFromContext(r.Context()); u != nil {
		return u.Username
	}
	for _, h := range []string{"X-Forwarded-Email", "X-Forwarded-User", "X-Auth-Request-Email"} {
		if v := strings.TrimSpace(r.Header.Get(h)); v != "" && len(v) <= 255 {
			return v
		}
	}
	return "admin"
}

func (a *API) audit(r *http.Request, action, serverID string, meta map[string]any) {
	if a.store == nil {
		return
	}
	if meta == nil {
		meta = map[string]any{}
	}
	meta["remote_addr"] = r.RemoteAddr
	if err := a.store.Audit(r.Context(), a.actor(r), action, serverID, meta); err != nil {
		log.Printf("audit %s %s: %v", action, serverID, err)
	}
}

// clientKey identifies the client for rate limiting.
func clientKey(r *http.Request) string {
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}

// tooMany writes a 429 with Retry-After.
func tooMany(w http.ResponseWriter, wait time.Duration, msg string) {
	secs := int(wait/time.Second) + 1
	w.Header().Set("Retry-After", strconv.Itoa(secs))
	writeError(w, http.StatusTooManyRequests, msg)
}

// createEnrollmentToken issues a new agent credential for a server.
func (a *API) createEnrollmentToken(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if _, err := uuid.Parse(id); err != nil {
		writeError(w, http.StatusNotFound, "server not found")
		return
	}
	token := uuid.NewString() + "." + uuid.NewString()
	err := a.store.SetAgentToken(r.Context(), id, a.hashToken(token), time.Now().UTC())
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "server not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database error")
		return
	}
	a.audit(r, "agent_token.issued", id, nil)
	writeJSON(w, http.StatusCreated, map[string]string{"token": token, "warning": "Copy this token now. It is not stored in plaintext."})
}

// revokeAgentToken disables the server's agent credential immediately.
func (a *API) revokeAgentToken(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if _, err := uuid.Parse(id); err != nil {
		writeError(w, http.StatusNotFound, "server not found")
		return
	}
	err := a.store.RevokeAgentToken(r.Context(), id, time.Now().UTC())
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "server not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database error")
		return
	}
	a.audit(r, "agent_token.revoked", id, nil)
	writeJSON(w, http.StatusOK, map[string]string{"status": "revoked", "server_id": id})
}

// agentCredential reports whether the server has an active agent credential.
func (a *API) agentCredential(w http.ResponseWriter, r *http.Request) {
	id, _, ok := a.serverParam(w, r)
	if !ok {
		return
	}
	c, err := a.store.AgentCredentialState(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database error")
		return
	}
	writeJSON(w, http.StatusOK, c)
}
