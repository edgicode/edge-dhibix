# Edgicode Server Admin

Centralized infrastructure management monorepo.

- Frontend: `server-admin.edgicode.com` (Next.js App Router)
- API: `server-api.edgicode.com` (Go)
- Agent: Go daemon installed on each managed Linux server
- Connection model: hybrid agent + SSH. The agent provides telemetry and controlled operations; SSH is retained for break-glass administration and SFTP-compatible workflows.

## Important production boundary

This repository is a production-oriented foundation, not a security-audited turnkey remote-root system. Before exposing it publicly, complete the deployment checklist below, run the tests, configure TLS, rotate secrets, restrict network access, and perform an independent security review. The initial implementation deliberately does **not** expose an unrestricted arbitrary-command endpoint. The terminal API is an explicit integration boundary to implement with a hardened PTY/session broker, per-user authorization, session recording, and SSH host-key verification.

## Repository layout

```text
frontend/   Next.js dashboard
backend/    Go API, worker, PostgreSQL persistence, agent enrollment/telemetry
agent/      Linux server agent, outbound mTLS-ready HTTPS polling/reporting
deploy/     Docker Compose and reverse-proxy examples
docs/       Architecture, API, security and agent installation
```

## Local development

Requirements: Go 1.23+, Node.js 20+, PostgreSQL 16+, Docker (optional).

1. Copy `backend/.env.example` to `backend/.env`; set a long random `APP_SECRET`.
2. Start PostgreSQL: `docker compose -f deploy/docker-compose.yml up -d postgres`.
3. Apply schema: `cd backend && go run ./cmd/api migrate` (or start API with `AUTO_MIGRATE=true`).
4. Start API: `cd backend && go run ./cmd/api`.
5. Start frontend: `cd frontend && cp .env.example .env.local && npm install && npm run dev`.
6. Build the agent: `cd agent && go build -o edgicode-agent ./cmd/agent`.

Default local API: `http://localhost:8080`; frontend: `http://localhost:3000`.

## Versioning

Each component carries its own semantic version:

- Backend (API + worker): `backend/VERSION`. Docker builds read it and inject it with `-ldflags`
  (optional `--build-arg COMMIT=... --build-arg BUILD_TIME=...`). It is logged at startup and
  served at `GET /api/v1/version` and `GET /healthz`. Keep `backend/internal/version/version.go`
  in sync; a unit test fails when they differ.
- Agent: `Version` in `agent/cmd/agent/main.go` (overridable with `-ldflags "-X main.Version=..."`),
  reported with every heartbeat.
- Frontend: `version` in `frontend/package.json`.

## Agent enrollment

1. Sign in to the dashboard and create an enrollment token through the API (endpoint described in `docs/API.md`).
2. Install the agent on a server and provide `SERVER_API_URL`, `AGENT_TOKEN`, and a stable `SERVER_ID`.
3. The agent initiates outbound HTTPS requests to the API. No inbound agent port is required.
4. Revoke the enrollment token after use. Rotate agent credentials if a host is rebuilt or compromised.

Example:

```bash
sudo install -m 0755 edgicode-agent /usr/local/bin/edgicode-agent
sudo install -d -m 0700 /etc/edgicode-agent
sudo install -m 0600 agent.env /etc/edgicode-agent/agent.env
sudo cp deploy/systemd/edgicode-agent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now edgicode-agent
```

## DNS and deployment

- `server-admin.edgicode.com` -> frontend deployment.
- `server-api.edgicode.com` -> Go API deployment.
- Use HTTPS only. Configure your reverse proxy to forward `/api` and WebSocket upgrades as documented in `deploy/nginx/server-api.conf`.
- Do not expose PostgreSQL, Redis, Docker socket, or agent control ports publicly.
- For a public deployment, use a managed secret store and managed PostgreSQL with encrypted backups.

## Production checklist

- [ ] Configure Edgicode SSO/OIDC. The included development auth middleware is not a replacement for SSO.
- [ ] Add MFA and enforce short-lived sessions.
- [ ] Configure TLS certificates and HSTS at the ingress.
- [ ] Use a managed secrets store; never commit `.env` files or private keys.
- [ ] Use per-agent credentials, rotate/revoke them, and bind agents to registered server records.
- [ ] Implement agent mTLS (client certificates) before broad deployment.
- [ ] Implement SSH host-key pinning and key storage in a KMS/secrets manager.
- [ ] Implement terminal PTY broker with command/session authorization, audit recording, idle timeout and output limits.
- [ ] Add rate limiting, request size limits, CSRF protection where cookie auth is used, and brute-force controls.
- [ ] Add RBAC enforcement on every server-scoped operation.
- [ ] Add immutable audit log export and alerting.
- [ ] Review file manager path traversal, symlink handling, upload limits and permissions.
- [ ] Run SAST, dependency scanning, fuzzing and external penetration testing.
- [ ] Test recovery from database/agent/API outages.

## Security model

The API never asks an agent to run arbitrary shell commands in this starter. The agent reports metrics and host facts and supports a narrow health response. SSH is kept as a separately configured administrative channel. Do not add a generic `exec(command)` handler without a privileged-access design review.
