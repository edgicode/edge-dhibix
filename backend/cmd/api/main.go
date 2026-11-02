package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
	_ "github.com/jackc/pgx/v5/stdlib"
)

type Server struct {
	ID        string     `json:"id"`
	Name      string     `json:"name"`
	Kind      string     `json:"kind"`
	Host      string     `json:"host"`
	OS        string     `json:"os"`
	Status    string     `json:"status"`
	LastSeen  *time.Time `json:"last_seen,omitempty"`
	CreatedAt time.Time  `json:"created_at"`
}

type API struct {
	db     *sql.DB
	pepper string
}

func main() {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		log.Fatal("DATABASE_URL is required")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		log.Fatal(err)
	}
	db.SetMaxOpenConns(20)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(30 * time.Minute)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		log.Fatal(err)
	}

	api := &API{db: db, pepper: os.Getenv("AGENT_TOKEN_PEPPER")}
	if api.pepper == "" {
		log.Fatal("AGENT_TOKEN_PEPPER is required")
	}
	if strings.EqualFold(os.Getenv("AUTO_MIGRATE"), "true") {
		if err := api.migrate(ctx); err != nil {
			log.Fatal(err)
		}
	}

	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.RealIP, middleware.Recoverer, middleware.Timeout(30*time.Second))
	r.Use(api.cors)
	r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })
	r.Route("/api/v1", func(r chi.Router) {
		r.Get("/servers", api.listServers)
		r.Post("/servers", api.createServer)
		r.Get("/servers/{id}", api.getServer)
		r.Post("/servers/{id}/enrollment-tokens", api.createEnrollmentToken)
		r.Post("/agents/enroll", api.enrollAgent)
		r.Post("/agents/heartbeat", api.heartbeat)
		r.Get("/servers/{id}/metrics/latest", api.latestMetrics)
	})
	addr := os.Getenv("HTTP_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	srv := &http.Server{Addr: addr, Handler: r, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second}
	log.Printf("server-admin API listening on %s", addr)
	log.Fatal(srv.ListenAndServe())
}

func (a *API) migrate(ctx context.Context) error {
	_, err := a.db.ExecContext(ctx, `
CREATE TABLE IF NOT EXISTS servers (
 id UUID PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, host TEXT NOT NULL,
 os TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
 agent_token_hash TEXT, last_seen TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS metrics (
 id BIGSERIAL PRIMARY KEY, server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
 cpu_percent DOUBLE PRECISION NOT NULL, memory_total_bytes BIGINT NOT NULL,
 memory_used_bytes BIGINT NOT NULL, disk_total_bytes BIGINT NOT NULL,
 disk_used_bytes BIGINT NOT NULL, load1 DOUBLE PRECISION NOT NULL DEFAULT 0,
 collected_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS metrics_server_time_idx ON metrics(server_id, collected_at DESC);
CREATE TABLE IF NOT EXISTS audit_events (
 id BIGSERIAL PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL,
 server_id UUID, metadata JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`)
	return err
}

func (a *API) cors(next http.Handler) http.Handler {
	allowed := strings.Split(os.Getenv("CORS_ORIGINS"), ",")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		for _, candidate := range allowed {
			if strings.TrimSpace(candidate) != "" && origin == strings.TrimSpace(candidate) {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Vary", "Origin")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Agent-Token")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			}
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *API) listServers(w http.ResponseWriter, r *http.Request) {
	rows, err := a.db.QueryContext(r.Context(), `SELECT id,name,kind,host,os,status,last_seen,created_at FROM servers ORDER BY created_at DESC`)
	if err != nil {
		writeError(w, 500, "database error")
		return
	}
	defer rows.Close()
	out := []Server{}
	for rows.Next() {
		var s Server
		if err := rows.Scan(&s.ID, &s.Name, &s.Kind, &s.Host, &s.OS, &s.Status, &s.LastSeen, &s.CreatedAt); err != nil {
			writeError(w, 500, "database error")
			return
		}
		out = append(out, s)
	}
	writeJSON(w, 200, out)
}

func (a *API) createServer(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string `json:"name"`
		Kind string `json:"kind"`
		Host string `json:"host"`
		OS   string `json:"os"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in) != nil || strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.Host) == "" {
		writeError(w, 400, "name and host are required")
		return
	}
	id := uuid.New()
	var s Server
	err := a.db.QueryRowContext(r.Context(), `INSERT INTO servers(id,name,kind,host,os) VALUES($1,$2,$3,$4,$5) RETURNING id,name,kind,host,os,status,last_seen,created_at`,
		id, in.Name, in.Kind, in.Host, in.OS).Scan(&s.ID, &s.Name, &s.Kind, &s.Host, &s.OS, &s.Status, &s.LastSeen, &s.CreatedAt)
	if err != nil {
		writeError(w, 500, "could not create server")
		return
	}
	writeJSON(w, 201, s)
}

func (a *API) getServer(w http.ResponseWriter, r *http.Request) {
	var s Server
	err := a.db.QueryRowContext(r.Context(), `SELECT id,name,kind,host,os,status,last_seen,created_at FROM servers WHERE id=$1`, chi.URLParam(r, "id")).Scan(&s.ID, &s.Name, &s.Kind, &s.Host, &s.OS, &s.Status, &s.LastSeen, &s.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "server not found")
		return
	}
	if err != nil {
		writeError(w, 500, "database error")
		return
	}
	writeJSON(w, 200, s)
}

func (a *API) createEnrollmentToken(w http.ResponseWriter, r *http.Request) {
	token := uuid.NewString() + "." + uuid.NewString()
	hash := a.hashToken(token)
	_, err := a.db.ExecContext(r.Context(), `UPDATE servers SET agent_token_hash=$1,status='pending' WHERE id=$2`, hash, chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, 500, "database error")
		return
	}
	writeJSON(w, 201, map[string]string{"token": token, "warning": "Copy this token now. It is not stored in plaintext."})
}

func (a *API) enrollAgent(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ServerID string `json:"server_id"`
		Token    string `json:"token"`
		Hostname string `json:"hostname"`
		OS       string `json:"os"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in) != nil {
		writeError(w, 400, "invalid request")
		return
	}
	var stored sql.NullString
	err := a.db.QueryRowContext(r.Context(), `SELECT agent_token_hash FROM servers WHERE id=$1`, in.ServerID).Scan(&stored)
	if err != nil || !stored.Valid || !constantEqual(stored.String, a.hashToken(in.Token)) {
		writeError(w, 401, "invalid enrollment credentials")
		return
	}
	_, err = a.db.ExecContext(r.Context(), `UPDATE servers SET status='online',os=COALESCE(NULLIF($1,''),os),last_seen=now() WHERE id=$2`, in.OS, in.ServerID)
	if err != nil {
		writeError(w, 500, "enrollment failed")
		return
	}
	writeJSON(w, 200, map[string]string{"status": "enrolled", "server_id": in.ServerID})
}

func (a *API) heartbeat(w http.ResponseWriter, r *http.Request) {
	token := r.Header.Get("X-Agent-Token")
	if token == "" {
		writeError(w, 401, "agent token required")
		return
	}
	var in struct {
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
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in) != nil {
		writeError(w, 400, "invalid request")
		return
	}
	var stored sql.NullString
	err := a.db.QueryRowContext(r.Context(), `SELECT agent_token_hash FROM servers WHERE id=$1`, in.ServerID).Scan(&stored)
	if err != nil || !stored.Valid || !constantEqual(stored.String, a.hashToken(token)) {
		writeError(w, 401, "invalid agent credentials")
		return
	}
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		writeError(w, 500, "database error")
		return
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(r.Context(), `UPDATE servers SET status='online',last_seen=now(),os=COALESCE(NULLIF($1,''),os) WHERE id=$2`, in.OS, in.ServerID)
	if err == nil {
		_, err = tx.ExecContext(r.Context(), `INSERT INTO metrics(server_id,cpu_percent,memory_total_bytes,memory_used_bytes,disk_total_bytes,disk_used_bytes,load1) VALUES($1,$2,$3,$4,$5,$6,$7)`, in.ServerID, in.CPU, in.MemTotal, in.MemUsed, in.DiskTotal, in.DiskUsed, in.Load1)
	}
	if err != nil {
		writeError(w, 500, "heartbeat failed")
		return
	}
	if err = tx.Commit(); err != nil {
		writeError(w, 500, "heartbeat failed")
		return
	}
	writeJSON(w, 200, map[string]string{"status": "ok"})
}

func (a *API) latestMetrics(w http.ResponseWriter, r *http.Request) {
	var cpu float64
	var memTotal, memUsed, diskTotal, diskUsed int64
	var load1 float64
	var collected time.Time
	err := a.db.QueryRowContext(r.Context(), `SELECT cpu_percent,memory_total_bytes,memory_used_bytes,disk_total_bytes,disk_used_bytes,load1,collected_at FROM metrics WHERE server_id=$1 ORDER BY collected_at DESC LIMIT 1`, chi.URLParam(r, "id")).Scan(&cpu, &memTotal, &memUsed, &diskTotal, &diskUsed, &load1, &collected)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "no metrics received yet")
		return
	}
	if err != nil {
		writeError(w, 500, "database error")
		return
	}
	writeJSON(w, 200, map[string]any{"cpu_percent": cpu, "memory_total_bytes": memTotal, "memory_used_bytes": memUsed, "disk_total_bytes": diskTotal, "disk_used_bytes": diskUsed, "load1": load1, "collected_at": collected})
}

func (a *API) hashToken(token string) string {
	sum := sha256.Sum256([]byte(a.pepper + token))
	return hex.EncodeToString(sum[:])
}
func constantEqual(a, b string) bool { return len(a) == len(b) && subtleCompare(a, b) }
func subtleCompare(a, b string) bool {
	var v byte
	for i := range a {
		v |= a[i] ^ b[i]
	}
	return v == 0
}
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
