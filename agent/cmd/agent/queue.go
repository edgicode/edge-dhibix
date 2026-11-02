package main

import (
	"errors"
	"net/http"
	"sync"
)

// permanentError marks an API rejection that retrying cannot fix (invalid
// payload). Authentication failures are NOT permanent: the operator may fix
// the token, so those reports are kept and retried.
type permanentError struct{ status int }

func (e *permanentError) Error() string { return http.StatusText(e.status) }

// isPermanent reports whether a send error means the report must be dropped.
func isPermanent(err error) bool {
	var pe *permanentError
	return errors.As(err, &pe)
}

// retryable classifies an HTTP status. 2xx never reaches here.
func retryable(status int) bool {
	switch {
	case status == http.StatusRequestTimeout, status == http.StatusTooManyRequests,
		status == http.StatusUnauthorized, status == http.StatusForbidden:
		return true
	case status >= 500:
		return true
	default:
		return false
	}
}

// Backlog keeps reports that could not be delivered (API outage, network
// failure) and replays them oldest-first, so history has no gaps after short
// outages. It is bounded; when full the oldest report is discarded. The API
// deduplicates by collected_at, so a replayed report is harmless.
type Backlog struct {
	mu    sync.Mutex
	items []Report
	max   int
	// Dropped counts reports discarded because the backlog was full.
	Dropped int
}

func NewBacklog(max int) *Backlog {
	if max < 1 {
		max = 1
	}
	return &Backlog{max: max}
}

// Push appends r, evicting the oldest entry when full.
func (b *Backlog) Push(r Report) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.items) >= b.max {
		b.items = b.items[1:]
		b.Dropped++
	}
	b.items = append(b.items, r)
}

// Len returns the number of queued reports.
func (b *Backlog) Len() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return len(b.items)
}

// Flush sends queued reports in order until one fails with a retryable
// error. Permanently rejected reports are dropped. It returns how many were
// delivered and the first retryable error, if any.
func (b *Backlog) Flush(send func(Report) error, limit int) (sent int, err error) {
	for limit <= 0 || sent < limit {
		b.mu.Lock()
		if len(b.items) == 0 {
			b.mu.Unlock()
			return sent, nil
		}
		r := b.items[0]
		b.mu.Unlock()

		e := send(r)
		if e != nil && !isPermanent(e) {
			return sent, e
		}
		b.mu.Lock()
		if len(b.items) > 0 && b.items[0].CollectedAt.Equal(r.CollectedAt) {
			b.items = b.items[1:]
		}
		b.mu.Unlock()
		if e == nil {
			sent++
		}
	}
	return sent, nil
}
