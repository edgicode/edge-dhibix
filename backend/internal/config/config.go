// Package config reads monitoring-related settings from the environment.
package config

import (
	"fmt"
	"os"
	"time"
)

// Monitoring holds heartbeat-freshness thresholds and retention windows.
type Monitoring struct {
	// OnlineWindow: a heartbeat newer than this means "online".
	OnlineWindow time.Duration
	// OfflineAfter: a heartbeat older than this means "offline". Between the
	// two the server is "stale".
	OfflineAfter time.Duration
	// RawRetention is how long full-resolution samples are kept.
	RawRetention time.Duration
	// RollupRetention is how long 5-minute aggregates are kept.
	RollupRetention time.Duration
	// MaintenanceInterval is how often rollups/retention/status jobs run.
	MaintenanceInterval time.Duration
}

// Defaults match the documented recommendation (90s / 5m).
func Defaults() Monitoring {
	return Monitoring{
		OnlineWindow:        90 * time.Second,
		OfflineAfter:        5 * time.Minute,
		RawRetention:        7 * 24 * time.Hour,
		RollupRetention:     90 * 24 * time.Hour,
		MaintenanceInterval: time.Minute,
	}
}

// FromEnv loads overrides. lookup is os.LookupEnv in production.
func FromEnv(lookup func(string) (string, bool)) (Monitoring, error) {
	if lookup == nil {
		lookup = os.LookupEnv
	}
	m := Defaults()
	for _, f := range []struct {
		key string
		dst *time.Duration
	}{
		{"STATUS_ONLINE_WINDOW", &m.OnlineWindow},
		{"STATUS_OFFLINE_AFTER", &m.OfflineAfter},
		{"METRICS_RAW_RETENTION", &m.RawRetention},
		{"METRICS_ROLLUP_RETENTION", &m.RollupRetention},
		{"MAINTENANCE_INTERVAL", &m.MaintenanceInterval},
	} {
		v, ok := lookup(f.key)
		if !ok || v == "" {
			continue
		}
		d, err := parseDuration(v)
		if err != nil || d <= 0 {
			return m, fmt.Errorf("%s: invalid duration %q", f.key, v)
		}
		*f.dst = d
	}
	if m.OfflineAfter <= m.OnlineWindow {
		return m, fmt.Errorf("STATUS_OFFLINE_AFTER (%v) must be greater than STATUS_ONLINE_WINDOW (%v)", m.OfflineAfter, m.OnlineWindow)
	}
	if m.RawRetention < 24*time.Hour {
		return m, fmt.Errorf("METRICS_RAW_RETENTION must be at least 24h")
	}
	if m.RollupRetention < m.RawRetention {
		return m, fmt.Errorf("METRICS_ROLLUP_RETENTION must be >= METRICS_RAW_RETENTION")
	}
	return m, nil
}

// parseDuration accepts Go durations plus a "d" (day) suffix, e.g. "30d".
func parseDuration(v string) (time.Duration, error) {
	if n := len(v); n > 1 && v[n-1] == 'd' {
		var days int
		if _, err := fmt.Sscanf(v[:n-1], "%d", &days); err != nil {
			return 0, err
		}
		return time.Duration(days) * 24 * time.Hour, nil
	}
	return time.ParseDuration(v)
}
