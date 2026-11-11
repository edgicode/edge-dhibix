# Edgicode Server Admin

Private monorepo for centralized infrastructure management across Edgicode-managed Linux servers.

- **Dashboard:** `server-admin.edgicode.com` — Next.js App Router frontend.
- **API:** `server-api.edgicode.com` — Go API with PostgreSQL persistence, inventory, telemetry, operations, audit and SSH terminal broker.
- **Agent:** Go daemon installed on each managed Linux server. It initiates outbound API connections for telemetry and allowlisted operations.
- **Connection model:** hybrid agent + SSH. The agent handles routine telemetry and explicitly allowlisted work; SSH is a separately configured break-glass and interactive administration channel.

> This repository is a production-oriented foundation, not a security-audited turnkey remote-root system. Follow the hardening checklist and security design before exposing it broadly.

## Repository layout

| Path | Responsibility |
|---|---|
| `frontend/` | Next.js dashboard and browser terminal UI |
| `backend/` | Go API, worker/process entry points, PostgreSQL migrations, agent enrollment, telemetry, operations, audit and SSH broker |
| `agent/` | Go Linux agent, metrics collection, bounded report backlog and allowlisted operation runner |
| `deploy/` | Docker Compose, Nginx and systemd deployment examples |
| `docs/` | API, architecture and security documentation |

## Requirements

- Go 1.23+
- Node.js 20+
- PostgreSQL 16+
- Docker Compose (optional for local PostgreSQL)

## Local development

1. Configure the backend environment:

   ```bash
   cp backend/.env.example backend/.env
   ```

   Set unique random values for `APP_SECRET` and `AGENT_TOKEN_PEPPER`. Configure a local PostgreSQL instance and SMTP credentials as needed.

2. Start PostgreSQL:

   ```bash
   docker compose -f deploy/docker-compose.yml up -d postgres
   ```

3. Run database migrations and start the API:

   ```bash
   cd backend
   go run ./cmd/api migrate
   go run ./cmd/api
   ```

   The API listens on port 8080 by default. Alternatively, set `AUTO_MIGRATE=true` to apply migrations at startup.

4. Start the dashboard in a separate terminal:

   ```bash
   cd frontend
   cp .env.example .env.local
   npm install
   npm run dev
   ```

   The dashboard listens on port 3000. Its public API URL is configured with `NEXT_PUBLIC_API_URL`.

5. Build the agent:

   ```bash
   cd agent
   go build -o edgicode-agent ./cmd/agent
   ```

## Component validation

Backend:

```bash
cd backend
go test ./...
go vet ./...
go build ./cmd/api
```

Agent:

```bash
cd agent
go test ./...
go vet ./...
go build ./cmd/agent
```

Frontend:

```bash
cd frontend
npm ci
npm run lint
npm run build
```

The frontend `lint` script runs TypeScript type-checking (`tsc --noEmit`), not ESLint.

## Versioning

Components have independent version sources:

- Backend API/worker: `backend/VERSION`; `backend/internal/version/version.go` has a default value checked against that file by a unit test. Docker builds can inject version, commit and build time through linker flags.
- Agent: `Version` in `agent/cmd/agent/main.go`, overridable with `-ldflags "-X main.Version=..."`.
- Frontend: `version` in `frontend/package.json`.

Keep these component versions independent unless a coordinated release explicitly requires otherwise.

## Agent enrollment

1. Sign in to the dashboard and create an enrollment token through the API.
2. Install the agent and configure `SERVER_API_URL`, `AGENT_TOKEN` and a stable `SERVER_ID`.
3. The agent initiates outbound HTTPS requests; no inbound agent port is required.
4. Revoke bootstrap/enrollment credentials after use and rotate credentials if a host is rebuilt or compromised.

The exact API payloads and current bootstrap limitations are documented in [docs/API.md](docs/API.md). The initial enrollment flow is transitional; do not treat it as the final production credential lifecycle without implementing the distinct per-agent credential or mTLS design.

## Domains and deployment

| Hostname | Component |
|---|---|
| `server-admin.edgicode.com` | Dashboard |
| `server-api.edgicode.com` | API |

The Compose file in `deploy/docker-compose.yml` starts PostgreSQL and the API; it does not provision the frontend or a production-grade high-availability stack. The API port is bound to loopback for reverse-proxy access. Configure TLS at the ingress using the supplied Nginx example as a starting point.

Never expose PostgreSQL, Redis, Docker socket, or agent control interfaces publicly. Use managed secrets and encrypted database backups in production.

## Security boundaries and known limitations

- The browser must never receive SSH credentials, agent tokens, API secrets or private keys.
- Agent operations are named and allowlisted; do not add a generic arbitrary shell-command endpoint.
- SSH host keys must be explicitly pinned. Connections must fail closed on unknown or changed host keys.
- The API's initial user authentication is a development foundation. The API reference explicitly states that end-user Edgicode SSO/OIDC and server-scoped RBAC are not yet implemented. Place the console behind an authenticated identity-aware proxy until those controls are complete.
- The initial enrollment-token-as-agent-credential behavior is transitional. Use unique per-agent credentials or mTLS with revocation for production.
- A terminal is a privileged interactive shell. Keep PTY brokering, authorization, session limits and auditing in the API/SSH broker; never route terminal commands through telemetry.
- File operations must enforce canonical-path allowlists and symlink checks in the agent, not just the browser.
- Validate authorization and ownership on every server-scoped backend operation.
- The provided Compose and Nginx files are deployment examples, not proof of a hardened production environment.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SECURITY.md](docs/SECURITY.md), [docs/API.md](docs/API.md) and [SECURITY.md](SECURITY.md).

## Documentation

- [API reference](docs/API.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Security design and hardening](docs/SECURITY.md)
- [CI and release guidance](docs/ci-cd.md)
- [Contributing](CONTRIBUTING.md)
- [Security reporting](SECURITY.md)
- [Changelog](CHANGELOG.md)
