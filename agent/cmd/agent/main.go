package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/edgicode/server-admin/agent/internal/metrics"
)

// Version is overridable at build time with -ldflags "-X main.Version=...".
var Version = "0.5.0"

// SchemaVersion of the structured telemetry payload understood by the API.
const SchemaVersion = 2

type Config struct {
	API, Token, ServerID string
	ProcRoot, HostRoot   string
	Interval             time.Duration
	// BacklogSize bounds how many undelivered reports are kept for replay.
	BacklogSize int
}

// flushPerTick bounds how many backlogged reports are replayed per interval,
// staying well inside the API's per-server ingestion rate limit.
const flushPerTick = 30

// Report is the heartbeat payload. The flat fields are kept for backwards
// compatibility with API versions that predate structured telemetry; Metrics
// carries the full structured snapshot.
type Report struct {
	SchemaVersion int       `json:"schema_version"`
	AgentVersion  string    `json:"agent_version"`
	ServerID      string    `json:"server_id"`
	Hostname      string    `json:"hostname"`
	OS            string    `json:"os"`
	CollectedAt   time.Time `json:"collected_at"`

	CPU       float64 `json:"cpu_percent"`
	MemTotal  uint64  `json:"memory_total_bytes"`
	MemUsed   uint64  `json:"memory_used_bytes"`
	DiskTotal uint64  `json:"disk_total_bytes"`
	DiskUsed  uint64  `json:"disk_used_bytes"`
	Load1     float64 `json:"load1"`

	Metrics metrics.Snapshot `json:"metrics"`
}

func loadConfig() Config {
	apiURL := os.Getenv("SERVER_API_URL")
	if apiURL == "" {
		apiURL = "https://server-api.edgicode.com"
	}
	cfg := Config{
		API:         strings.TrimRight(apiURL, "/"),
		Token:       os.Getenv("AGENT_TOKEN"),
		ServerID:    os.Getenv("SERVER_ID"),
		ProcRoot:    os.Getenv("HOST_PROC"),
		HostRoot:    os.Getenv("HOST_ROOT"),
		Interval:    15 * time.Second,
		BacklogSize: 240,
	}
	if v := os.Getenv("REPORT_INTERVAL"); v != "" {
		if d, e := time.ParseDuration(v); e == nil && d >= 5*time.Second {
			cfg.Interval = d
		} else {
			log.Printf("ignoring REPORT_INTERVAL=%q (minimum 5s)", v)
		}
	}
	if v := os.Getenv("BACKLOG_SIZE"); v != "" {
		if n, e := strconv.Atoi(v); e == nil && n >= 1 && n <= 10000 {
			cfg.BacklogSize = n
		} else {
			log.Printf("ignoring BACKLOG_SIZE=%q (1-10000)", v)
		}
	}
	return cfg
}

func main() {
	cfg := loadConfig()
	if cfg.Token == "" || cfg.ServerID == "" {
		log.Fatal("AGENT_TOKEN and SERVER_ID are required")
	}
	if !strings.HasPrefix(cfg.API, "https://") && !strings.HasPrefix(cfg.API, "http://localhost") && !strings.HasPrefix(cfg.API, "http://127.0.0.1") {
		log.Printf("WARNING: SERVER_API_URL %s is not HTTPS; the agent token will travel unencrypted", cfg.API)
	}

	log.Printf("edgicode-agent %s starting for server %s", Version, cfg.ServerID)
	log.Printf("reporting to %s every %v", cfg.API, cfg.Interval)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// Start the operations channel (file manager, jobs) alongside telemetry.
	opsRunner := newRunner(cfg)
	go opsRunner.Run(ctx)

	col := metrics.NewCollector(cfg.ProcRoot, cfg.HostRoot)
	client := &http.Client{Timeout: 10 * time.Second}

	backlog := NewBacklog(cfg.BacklogSize)
	deliver := func(r Report) error { return send(ctx, client, cfg, r) }

	tick := func() {
		r := buildReport(cfg.ServerID, col.Collect())
		if logAt("warn") {
			for _, e := range r.Metrics.Errors {
				log.Printf("collection warning: %s", e)
			}
		}
		// Reports are always delivered oldest-first so the API sees samples in
		// chronological order; the new sample joins the end of the backlog.
		backlog.Push(r)
		sent, err := backlog.Flush(deliver, flushPerTick)
		if err != nil {
			log.Printf("report failed (%d queued, %d dropped): %v", backlog.Len(), backlog.Dropped, err)
		} else if sent > 1 && logAt("info") {
			log.Printf("delivered %d queued reports", sent)
		}
	}

	tick() // immediate first report; CPU sampler primes its own baseline
	ticker := time.NewTicker(cfg.Interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			log.Printf("shutting down")
			return
		case <-ticker.C:
			tick()
			if d := remoteInterval(); d > 0 && d != cfg.Interval {
				log.Printf("reporting interval changed to %v by the API", d)
				cfg.Interval = d
				ticker.Reset(d)
			}
		}
	}
}

func buildReport(id string, s metrics.Snapshot) Report {
	r := Report{
		SchemaVersion: SchemaVersion,
		AgentVersion:  Version,
		ServerID:      id,
		Hostname:      s.System.Hostname,
		OS:            s.System.OS,
		CollectedAt:   s.CollectedAt,
		CPU:           s.CPU.UsagePercent,
		MemTotal:      s.Memory.TotalBytes,
		MemUsed:       s.Memory.UsedBytes,
		Load1:         s.System.Load1,
		Metrics:       s,
	}
	if r.OS == "" {
		r.OS = runtime.GOOS + "/" + runtime.GOARCH
	}
	if d, ok := s.RootDisk(); ok {
		r.DiskTotal, r.DiskUsed = d.TotalBytes, d.UsedBytes
	}
	return r
}

func send(ctx context.Context, c *http.Client, cfg Config, r Report) error {
	b, err := json.Marshal(r)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.API+"/api/v1/agents/heartbeat", bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Agent-Token", cfg.Token)
	req.Header.Set("X-Server-ID", cfg.ServerID)
	req.Header.Set("User-Agent", "edgicode-agent/"+Version)
	resp, err := c.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		err := fmt.Errorf("API returned %s: %s", resp.Status, strings.TrimSpace(string(msg)))
		if !retryable(resp.StatusCode) {
			log.Printf("dropping report collected at %s: %v", r.CollectedAt.Format(time.RFC3339), err)
			return &permanentError{status: resp.StatusCode}
		}
		return err
	}
	applyRemoteSettings(resp.Body)
	return nil
}
