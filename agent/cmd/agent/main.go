package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	API, Token, ServerID string
	Interval             time.Duration
}

type Report struct {
	ServerID  string  `json:"server_id"`
	Hostname  string  `json:"hostname"`
	OS        string  `json:"os"`
	CPU       float64 `json:"cpu_percent"`
	MemTotal  int64   `json:"memory_total_bytes"`
	MemUsed   int64   `json:"memory_used_bytes"`
	DiskTotal int64   `json:"disk_total_bytes"`
	DiskUsed  int64   `json:"disk_used_bytes"`
	Load1     float64 `json:"load1"`
}

func main() {
	apiURL := os.Getenv("SERVER_API_URL")
	if apiURL == "" {
		apiURL = "https://server-api.edgicode.com"
	}
	apiURL = strings.TrimRight(apiURL, "/")

	cfg := Config{
		API:      apiURL,
		Token:    os.Getenv("AGENT_TOKEN"),
		ServerID: os.Getenv("SERVER_ID"),
		Interval: 30 * time.Second,
	}

	if cfg.Token == "" || cfg.ServerID == "" {
		log.Fatal("AGENT_TOKEN and SERVER_ID are required")
	}

	if v := os.Getenv("REPORT_INTERVAL"); v != "" {
		if d, e := time.ParseDuration(v); e == nil && d >= 10*time.Second {
			cfg.Interval = d
		}
	}

	log.Printf("Starting edgicode-agent for server ID: %s", cfg.ServerID)
	log.Printf("Reporting to %s every %v", cfg.API, cfg.Interval)

	client := &http.Client{Timeout: 10 * time.Second}
	ticker := time.NewTicker(cfg.Interval)
	defer ticker.Stop()

	// Initial immediate report
	if report, err := collect(cfg.ServerID); err == nil {
		if err := send(client, cfg, report); err != nil {
			log.Printf("initial report failed: %v", err)
		} else {
			log.Printf("initial report sent successfully")
		}
	}

	for range ticker.C {
		report, err := collect(cfg.ServerID)
		if err == nil {
			err = send(client, cfg, report)
		}
		if err != nil {
			log.Printf("report failed: %v", err)
		}
	}
}

func collect(id string) (Report, error) {
	host, _ := os.Hostname()
	r := Report{ServerID: id, Hostname: host, OS: runtime.GOOS + "/" + runtime.GOARCH}

	// Linux memory data from /proc/meminfo.
	data, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return r, err
	}
	vals := map[string]int64{}
	for _, line := range strings.Split(string(data), "\n") {
		f := strings.Fields(line)
		if len(f) >= 2 {
			n, _ := strconv.ParseInt(f[1], 10, 64)
			vals[strings.TrimSuffix(f[0], ":")] = n * 1024
		}
	}
	r.MemTotal = vals["MemTotal"]
	available := vals["MemAvailable"]
	if available == 0 {
		available = vals["MemFree"]
	}
	r.MemUsed = r.MemTotal - available

	// Root filesystem capacity.
	out, err := exec.Command("df", "-B1", "/").Output()
	if err == nil {
		lines := strings.Split(strings.TrimSpace(string(out)), "\n")
		if len(lines) > 1 {
			f := strings.Fields(lines[len(lines)-1])
			if len(f) >= 4 {
				r.DiskTotal, _ = strconv.ParseInt(f[1], 10, 64)
				r.DiskUsed, _ = strconv.ParseInt(f[2], 10, 64)
			}
		}
	}

	// Load average.
	if b, e := os.ReadFile("/proc/loadavg"); e == nil {
		f := strings.Fields(string(b))
		if len(f) > 0 {
			r.Load1, _ = strconv.ParseFloat(f[0], 64)
		}
	}

	return r, nil
}

func send(c *http.Client, cfg Config, r Report) error {
	b, _ := json.Marshal(r)
	req, err := http.NewRequest(http.MethodPost, cfg.API+"/api/v1/agents/heartbeat", bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Agent-Token", cfg.Token)
	resp, err := c.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("API returned %s", resp.Status)
	}
	return nil
}
