package store

import (
	"context"
	"database/sql"
	"time"
)

// M2MMetricsSnapshot aggregates high-level operational counters for central M2M reporting.
type M2MMetricsSnapshot struct {
	ServersCount        int64 `json:"servers_count"`
	OnlineServersCount  int64 `json:"online_servers_count"`
	OfflineServersCount int64 `json:"offline_servers_count"`
	UsersCount          int64 `json:"users_count"`
	ActiveAlertsCount   int64 `json:"active_alerts_count"`
	CriticalAlertsCount int64 `json:"critical_alerts_count"`
	PendingOpsCount     int64 `json:"pending_operations_count"`
	RunningBackupsCount int64 `json:"running_backups_count"`
	MonthlyMetricsCount int64 `json:"monthly_metrics_count"`
	MonthlyBackupsCount int64 `json:"monthly_backups_count"`
	MonthlyOpsCount     int64 `json:"monthly_operations_count"`
}

func (s *Store) GetM2MMetricsSnapshot(ctx context.Context, monthStart, monthEnd time.Time) M2MMetricsSnapshot {
	var snap M2MMetricsSnapshot
	if s == nil || s.DB == nil {
		return snap
	}
	qCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM servers`).Scan(&snap.ServersCount)
	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM servers WHERE last_seen > now() - interval '5 minutes' AND NOT (agent_token_hash IS NULL AND agent_token_revoked_at IS NOT NULL)`).Scan(&snap.OnlineServersCount)
	if snap.ServersCount >= snap.OnlineServersCount {
		snap.OfflineServersCount = snap.ServersCount - snap.OnlineServersCount
	}
	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM users WHERE active`).Scan(&snap.UsersCount)
	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM alerts WHERE status IN ('active','acknowledged')`).Scan(&snap.ActiveAlertsCount)
	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM alerts WHERE status IN ('active','acknowledged') AND severity = 'critical'`).Scan(&snap.CriticalAlertsCount)
	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM operation_jobs WHERE status IN ('queued','pending','running')`).Scan(&snap.PendingOpsCount)
	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM backup_jobs WHERE status IN ('queued','running','verifying')`).Scan(&snap.RunningBackupsCount)
	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM system_metrics WHERE received_at >= $1 AND received_at < $2`, monthStart, monthEnd).Scan(&snap.MonthlyMetricsCount)
	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM backup_jobs WHERE created_at >= $1 AND created_at < $2`, monthStart, monthEnd).Scan(&snap.MonthlyBackupsCount)
	_ = s.DB.QueryRowContext(qCtx, `SELECT count(*) FROM operation_jobs WHERE created_at >= $1 AND created_at < $2`, monthStart, monthEnd).Scan(&snap.MonthlyOpsCount)

	return snap
}

func (s *Store) ListServersForM2M(ctx context.Context, limit, offset int) ([]map[string]any, int64) {
	out := []map[string]any{}
	if s == nil || s.DB == nil {
		return out, 0
	}
	var total int64
	_ = s.DB.QueryRowContext(ctx, `SELECT count(*) FROM servers`).Scan(&total)
	rows, err := s.DB.QueryContext(ctx, `SELECT id::text, name, kind, host, os, COALESCE(hostname,''), COALESCE(agent_version,''), last_seen, created_at FROM servers ORDER BY created_at DESC LIMIT $1 OFFSET $2`, limit, offset)
	if err != nil {
		return out, total
	}
	defer rows.Close()
	for rows.Next() {
		var id, name, kind, host, osName, hostname, agentVer string
		var lastSeen sql.NullTime
		var createdAt time.Time
		if rows.Scan(&id, &name, &kind, &host, &osName, &hostname, &agentVer, &lastSeen, &createdAt) == nil {
			var lastSeenPtr *time.Time
			if lastSeen.Valid {
				t := lastSeen.Time
				lastSeenPtr = &t
			}
			out = append(out, map[string]any{
				"id":            id,
				"name":          name,
				"kind":          kind,
				"host":          host,
				"os":            osName,
				"hostname":      hostname,
				"agent_version": agentVer,
				"last_seen":     lastSeenPtr,
				"created_at":    createdAt,
			})
		}
	}
	return out, total
}

func (s *Store) ListAlertsForM2M(ctx context.Context, limit, offset int) ([]map[string]any, int64) {
	out := []map[string]any{}
	if s == nil || s.DB == nil {
		return out, 0
	}
	var total int64
	_ = s.DB.QueryRowContext(ctx, `SELECT count(*) FROM alerts`).Scan(&total)
	rows, err := s.DB.QueryContext(ctx, `SELECT id::text, COALESCE(server_id::text,''), metric, severity, title, status, created_at FROM alerts ORDER BY created_at DESC LIMIT $1 OFFSET $2`, limit, offset)
	if err != nil {
		return out, total
	}
	defer rows.Close()
	for rows.Next() {
		var id, serverID, metric, sev, title, status string
		var createdAt time.Time
		if rows.Scan(&id, &serverID, &metric, &sev, &title, &status, &createdAt) == nil {
			out = append(out, map[string]any{
				"id":         id,
				"server_id":  serverID,
				"metric":     metric,
				"severity":   sev,
				"title":      title,
				"status":     status,
				"created_at": createdAt,
			})
		}
	}
	return out, total
}

func (s *Store) ListUsersForM2M(ctx context.Context, limit, offset int) ([]map[string]any, int64) {
	out := []map[string]any{}
	if s == nil || s.DB == nil {
		return out, 0
	}
	var total int64
	_ = s.DB.QueryRowContext(ctx, `SELECT count(*) FROM users`).Scan(&total)
	rows, err := s.DB.QueryContext(ctx, `SELECT id::text, COALESCE(central_user_id,''), username, email, COALESCE(display_name,''), role, active, created_at FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2`, limit, offset)
	if err != nil {
		return out, total
	}
	defer rows.Close()
	for rows.Next() {
		var id, centralID, username, email, displayName, role string
		var active bool
		var createdAt time.Time
		if rows.Scan(&id, &centralID, &username, &email, &displayName, &role, &active, &createdAt) == nil {
			out = append(out, map[string]any{
				"id":              id,
				"central_user_id": centralID,
				"username":        username,
				"email":           email,
				"display_name":    displayName,
				"role":            role,
				"active":          active,
				"created_at":      createdAt,
			})
		}
	}
	return out, total
}
