package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/edgicode/edge-dhibix/backend/internal/m2m"
	"github.com/edgicode/edge-dhibix/backend/internal/store"
)

type m2mQueryRequest struct {
	Action   string         `json:"action"`
	Params   map[string]any `json:"params,omitempty"`
	KID      string         `json:"kid,omitempty"`
	UserID   string         `json:"user_id,omitempty"`
	Email    string         `json:"email,omitempty"`
	Month    string         `json:"month,omitempty"`
	Limit    int            `json:"limit,omitempty"`
	Offset   int            `json:"offset,omitempty"`
	Service  string         `json:"service,omitempty"`
	Severity string         `json:"severity,omitempty"`
	Status   string         `json:"status,omitempty"`
}

type m2mQueryResponse struct {
	Success bool   `json:"success"`
	Action  string `json:"action"`
	Data    any    `json:"data,omitempty"`
	Error   string `json:"error,omitempty"`
}

type m2mRuntimeStats struct {
	Goroutines       int    `json:"goroutines"`
	MemoryAllocBytes uint64 `json:"memory_alloc_bytes"`
}

type m2mDatabaseStatus struct {
	Configured bool   `json:"configured"`
	Reachable  bool   `json:"reachable"`
	LatencyMs  int64  `json:"latency_ms,omitempty"`
	Error      string `json:"error,omitempty"`
}

type m2mMetricsReport struct {
	Service       string                   `json:"service"`
	Status        string                   `json:"status"`
	Month         string                   `json:"month"`
	UptimeSeconds int64                    `json:"uptime_seconds"`
	CheckedAt     time.Time                `json:"checked_at"`
	Metrics       store.M2MMetricsSnapshot `json:"metrics"`
	Database      m2mDatabaseStatus        `json:"database"`
	Runtime       m2mRuntimeStats          `json:"runtime"`
}

func (a *API) activeM2MVerifier() *m2m.CentralVerifier {
	if a != nil && a.m2mVerifier != nil {
		return a.m2mVerifier
	}
	return m2m.LoadCentralVerifierFromEnv()
}

func (a *API) m2mServiceName() string {
	if a != nil && strings.TrimSpace(a.m2mCfg.ServiceID) != "" {
		return strings.TrimSpace(a.m2mCfg.ServiceID)
	}
	return "edge-dhibix"
}

func writeM2MJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeM2MAuthError(w http.ResponseWriter, status int, err error) {
	if status == http.StatusUnauthorized {
		w.Header().Set("WWW-Authenticate", `Bearer realm="edgicode-dhibix-m2m"`)
	}
	code := "unauthorized"
	if status == http.StatusForbidden {
		code = "forbidden"
	}
	writeM2MJSON(w, status, map[string]any{
		"success": false,
		"error":   code,
		"message": err.Error(),
		"reason":  err.Error(),
	})
}

func parseM2MMonth(raw string) (string, time.Time, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		now := time.Now().UTC()
		start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
		return start.Format("2006-01"), start, nil
	}
	parsed, err := time.Parse("2006-01", trimmed)
	if err != nil {
		return "", time.Time{}, err
	}
	start := time.Date(parsed.Year(), parsed.Month(), 1, 0, 0, 0, 0, time.UTC)
	return start.Format("2006-01"), start, nil
}

func (a *API) probeDatabase(ctx context.Context) m2mDatabaseStatus {
	if a == nil || a.db == nil {
		return m2mDatabaseStatus{Configured: false, Reachable: false}
	}
	probeCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	start := time.Now()
	err := a.db.PingContext(probeCtx)
	lat := time.Since(start).Milliseconds()
	if err != nil {
		return m2mDatabaseStatus{
			Configured: true,
			Reachable:  false,
			LatencyMs:  lat,
			Error:      err.Error(),
		}
	}
	return m2mDatabaseStatus{
		Configured: true,
		Reachable:  true,
		LatencyMs:  lat,
	}
}

func (a *API) collectM2MMetrics(ctx context.Context, month string, monthStart time.Time) m2mMetricsReport {
	now := time.Now().UTC()
	var uptime int64
	if a != nil && !a.startedAt.IsZero() {
		uptime = int64(now.Sub(a.startedAt).Seconds())
		if uptime < 0 {
			uptime = 0
		}
	}
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)

	dbStatus := a.probeDatabase(ctx)
	status := "ok"
	if dbStatus.Configured && !dbStatus.Reachable {
		status = "degraded"
	}

	var snap store.M2MMetricsSnapshot
	if a != nil && a.store != nil && dbStatus.Reachable {
		snap = a.store.GetM2MMetricsSnapshot(ctx, monthStart, monthStart.AddDate(0, 1, 0))
	}

	return m2mMetricsReport{
		Service:       a.m2mServiceName(),
		Status:        status,
		Month:         month,
		UptimeSeconds: uptime,
		CheckedAt:     now,
		Metrics:       snap,
		Database:      dbStatus,
		Runtime: m2mRuntimeStats{
			Goroutines:       runtime.NumGoroutine(),
			MemoryAllocBytes: mem.Alloc,
		},
	}
}

func (a *API) m2mMetrics(w http.ResponseWriter, r *http.Request) {
	claims, status, err := a.activeM2MVerifier().VerifyRequest(r, "metrics:read")
	if err != nil {
		writeM2MAuthError(w, status, err)
		return
	}
	month, monthStart, err := parseM2MMonth(r.URL.Query().Get("month"))
	if err != nil {
		writeM2MJSON(w, http.StatusBadRequest, map[string]any{
			"success": false,
			"error":   "invalid_month",
			"message": "invalid month format, expected YYYY-MM",
		})
		return
	}
	report := a.collectM2MMetrics(r.Context(), month, monthStart)
	writeM2MJSON(w, http.StatusOK, map[string]any{
		"success":               true,
		"service":               report.Service,
		"status":                report.Status,
		"month":                 report.Month,
		"issuer":                claims.Issuer,
		"servers_count":         report.Metrics.ServersCount,
		"online_servers_count":  report.Metrics.OnlineServersCount,
		"offline_servers_count": report.Metrics.OfflineServersCount,
		"users_count":           report.Metrics.UsersCount,
		"active_alerts_count":   report.Metrics.ActiveAlertsCount,
		"monthly_backups_count": report.Metrics.MonthlyBackupsCount,
		"checked_at":            report.CheckedAt.Format(time.RFC3339),
		"data":                  report,
	})
}

func (a *API) m2mHealth(w http.ResponseWriter, r *http.Request) {
	if _, status, err := a.activeM2MVerifier().VerifyRequest(r, "metrics:read", "health:read", "health:manage"); err != nil {
		writeM2MAuthError(w, status, err)
		return
	}
	month, monthStart, err := parseM2MMonth(r.URL.Query().Get("month"))
	if err != nil {
		writeM2MJSON(w, http.StatusBadRequest, map[string]any{
			"success": false,
			"error":   "invalid_month",
			"message": "invalid month format, expected YYYY-MM",
		})
		return
	}
	report := a.collectM2MMetrics(r.Context(), month, monthStart)
	writeM2MJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"data": map[string]any{
			"service":        report.Service,
			"status":         report.Status,
			"uptime_seconds": report.UptimeSeconds,
			"checked_at":     report.CheckedAt,
			"database":       report.Database,
		},
	})
}

func (a *API) m2mQuery(w http.ResponseWriter, r *http.Request) {
	claims, status, err := a.activeM2MVerifier().VerifyRequest(r)
	if err != nil {
		writeM2MAuthError(w, status, err)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 64<<10))
	if err != nil {
		writeM2MJSON(w, http.StatusBadRequest, m2mQueryResponse{
			Success: false,
			Error:   "failed reading request body",
		})
		return
	}
	var req m2mQueryRequest
	if len(strings.TrimSpace(string(body))) > 0 {
		if err := json.Unmarshal(body, &req); err != nil {
			writeM2MJSON(w, http.StatusBadRequest, m2mQueryResponse{
				Success: false,
				Error:   "invalid JSON request body",
			})
			return
		}
	}
	action := strings.ToLower(strings.TrimSpace(req.Action))
	if action == "" && req.Params != nil {
		if act, ok := req.Params["action"].(string); ok {
			action = strings.ToLower(strings.TrimSpace(act))
		}
	}
	if action == "" {
		action = "health"
	}

	required := []string{action + ":read", action + ":manage"}
	switch action {
	case "health", "ping", "status", "metrics", "stats", "summary":
		required = append(required, "metrics:read")
	case "connectivity", "probe":
		required = append(required, "health:read", "health:manage")
	case "servers", "fleet", "list_servers":
		required = append(required, "servers:read", "servers:manage")
	case "alerts", "list_alerts":
		required = append(required, "alerts:read", "alerts:manage")
	case "users", "list_users":
		required = append(required, "users:read", "users:manage")
	}
	if !claims.HasAnyScope(required...) {
		writeM2MJSON(w, http.StatusForbidden, m2mQueryResponse{
			Success: false,
			Action:  action,
			Error:   "insufficient m2m scope for action",
		})
		return
	}

	monthRaw := strings.TrimSpace(req.Month)
	if monthRaw == "" && req.Params != nil {
		if m, ok := req.Params["month"].(string); ok {
			monthRaw = m
		}
	}
	month, monthStart, err := parseM2MMonth(monthRaw)
	if err != nil {
		writeM2MJSON(w, http.StatusBadRequest, m2mQueryResponse{
			Success: false,
			Action:  action,
			Error:   "invalid month format, expected YYYY-MM",
		})
		return
	}

	limit, offset := resolveM2MPagination(req)

	switch action {
	case "health", "ping", "status":
		report := a.collectM2MMetrics(r.Context(), month, monthStart)
		writeM2MJSON(w, http.StatusOK, m2mQueryResponse{
			Success: true,
			Action:  action,
			Data: map[string]any{
				"service":        report.Service,
				"status":         report.Status,
				"uptime_seconds": report.UptimeSeconds,
				"checked_at":     report.CheckedAt,
				"database":       report.Database,
			},
		})
	case "metrics", "stats", "summary":
		report := a.collectM2MMetrics(r.Context(), month, monthStart)
		writeM2MJSON(w, http.StatusOK, m2mQueryResponse{
			Success: true,
			Action:  action,
			Data:    report,
		})
	case "connectivity", "probe":
		writeM2MJSON(w, http.StatusOK, m2mQueryResponse{
			Success: true,
			Action:  action,
			Data: map[string]any{
				"service":    a.m2mServiceName(),
				"checked_at": time.Now().UTC(),
				"database":   a.probeDatabase(r.Context()),
			},
		})
	case "servers", "fleet", "list_servers":
		var items []map[string]any
		var total int64
		if a != nil && a.store != nil {
			items, total = a.store.ListServersForM2M(r.Context(), limit, offset)
		} else {
			items = []map[string]any{}
		}
		writeM2MJSON(w, http.StatusOK, m2mQueryResponse{
			Success: true,
			Action:  action,
			Data: map[string]any{
				"total":   total,
				"limit":   limit,
				"offset":  offset,
				"servers": items,
			},
		})
	case "alerts", "list_alerts":
		var items []map[string]any
		var total int64
		if a != nil && a.store != nil {
			items, total = a.store.ListAlertsForM2M(r.Context(), limit, offset)
		} else {
			items = []map[string]any{}
		}
		writeM2MJSON(w, http.StatusOK, m2mQueryResponse{
			Success: true,
			Action:  action,
			Data: map[string]any{
				"total":  total,
				"limit":  limit,
				"offset": offset,
				"alerts": items,
			},
		})
	case "users", "list_users":
		var items []map[string]any
		var total int64
		if a != nil && a.store != nil {
			items, total = a.store.ListUsersForM2M(r.Context(), limit, offset)
		} else {
			items = []map[string]any{}
		}
		writeM2MJSON(w, http.StatusOK, m2mQueryResponse{
			Success: true,
			Action:  action,
			Data: map[string]any{
				"total":  total,
				"limit":  limit,
				"offset": offset,
				"users":  items,
			},
		})
	default:
		writeM2MJSON(w, http.StatusBadRequest, m2mQueryResponse{
			Success: false,
			Action:  action,
			Error:   "unsupported m2m action: " + action,
		})
	}
}

func resolveM2MPagination(req m2mQueryRequest) (int, int) {
	limit := req.Limit
	if limit <= 0 && req.Params != nil {
		switch v := req.Params["limit"].(type) {
		case float64:
			limit = int(v)
		case string:
			if parsed, err := strconv.Atoi(strings.TrimSpace(v)); err == nil {
				limit = parsed
			}
		}
	}
	if limit <= 0 {
		limit = 50
	} else if limit > 200 {
		limit = 200
	}

	offset := req.Offset
	if offset <= 0 && req.Params != nil {
		switch v := req.Params["offset"].(type) {
		case float64:
			offset = int(v)
		case string:
			if parsed, err := strconv.Atoi(strings.TrimSpace(v)); err == nil {
				offset = parsed
			}
		}
	}
	if offset < 0 {
		offset = 0
	}
	return limit, offset
}
