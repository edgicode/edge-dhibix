package main

import (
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

// requireAdmin protects dashboard/management routes with ADMIN_API_TOKEN.
// When the variable is unset the routes stay open (development and existing
// deployments behind an identity-aware proxy); startup logs a warning.
// Agent routes never use this middleware: agents authenticate with their own
// per-server credential.
func (a *API) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if a.adminToken == "" {
			next.ServeHTTP(w, r)
			return
		}
		if t := bearer(r); t == "" || !constantEqual(a.hashToken(t), a.adminTokenHash) {
			writeError(w, http.StatusUnauthorized, "admin authentication required")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// actor names the caller for audit records. The identity-aware proxy in front
// of the dashboard sets one of these headers; fall back to a generic label.
func actor(r *http.Request) string {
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
	if err := a.store.Audit(r.Context(), actor(r), action, serverID, meta); err != nil {
		log.Printf("audit %s %s: %v", action, serverID, err)
	}
}

// clientKey identifies the client for rate limiting. RemoteAddr has already
// been rewritten by the RealIP middleware when behind the reverse proxy.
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

// createEnrollmentToken issues a new agent credential for a server. The
// plaintext is returned exactly once; only its peppered hash is stored, and
// it replaces any previous credential.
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
