// Package status derives server state from heartbeat freshness. The agent
// never reports its own online state; the API decides.
package status

import "time"

const (
	Pending = "pending" // registered, no heartbeat ever received
	Online  = "online"
	Stale   = "stale"
	Offline = "offline"
)

// Thresholds configure the freshness windows.
type Thresholds struct {
	OnlineWindow time.Duration
	OfflineAfter time.Duration
}

// Compute returns the status for a server last seen at lastSeen.
func Compute(lastSeen *time.Time, now time.Time, th Thresholds) string {
	if lastSeen == nil || lastSeen.IsZero() {
		return Pending
	}
	age := now.Sub(*lastSeen)
	switch {
	case age <= th.OnlineWindow:
		return Online
	case age <= th.OfflineAfter:
		return Stale
	default:
		return Offline
	}
}
