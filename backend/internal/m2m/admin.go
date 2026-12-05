package m2m

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
)

const AdminCookieName = "edgicode_admin_at"

type adminContextKey struct{}

// AdminFromContext is separate from tenant-user and incoming M2M principals.
func AdminFromContext(ctx context.Context) (*AdminVerifyResult, bool) {
	admin, ok := ctx.Value(adminContextKey{}).(*AdminVerifyResult)
	return admin, ok && admin != nil
}

func (a *AdminVerifyResult) CanWrite() bool {
	return a != nil && (a.Role == "admin" || a.Role == "super_admin")
}

func ExtractAdminToken(r *http.Request) string {
	if cookie, err := r.Cookie(AdminCookieName); err == nil && strings.TrimSpace(cookie.Value) != "" {
		return strings.TrimSpace(cookie.Value)
	}
	header := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(header) > 7 && strings.EqualFold(header[:7], "Bearer ") {
		return strings.TrimSpace(header[7:])
	}
	return ""
}

func adminError(w http.ResponseWriter, status int, code string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]string{"code": code}})
}

// AdminMiddleware verifies human admin sessions only; never accepts user/static tokens.
func (c *Client) AdminMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		token := ExtractAdminToken(r)
		if c == nil || token == "" || len(token) > 8192 {
			adminError(w, 401, "unauthorized")
			return
		}
		admin, err := c.VerifyAdminToken(r.Context(), token)
		if err != nil || admin == nil || !admin.Valid || strings.TrimSpace(admin.AdminID) == "" || strings.TrimSpace(admin.Username) == "" {
			adminError(w, 401, "unauthorized")
			return
		}
		if admin.Role != "auditor" && !admin.CanWrite() {
			adminError(w, 403, "forbidden")
			return
		}
		// An omitted product is supported for older central responses, but a mismatch fails closed.
		if admin.Product != "" && admin.Product != c.cfg.ServiceID {
			adminError(w, 403, "forbidden")
			return
		}
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
		default:
			if !admin.CanWrite() {
				adminError(w, 403, "forbidden")
				return
			}
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), adminContextKey{}, admin)))
	})
}

// AdminMe returns only the display principal, never the admin token or session identifier.
func AdminMe(w http.ResponseWriter, r *http.Request) {
	admin, ok := AdminFromContext(r.Context())
	if !ok {
		adminError(w, 401, "unauthorized")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(map[string]string{"admin_id": admin.AdminID, "username": admin.Username, "role": admin.Role})
}
