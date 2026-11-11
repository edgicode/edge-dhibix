# Edgicode Server Admin Agent

Go daemon installed on each managed Linux server. The agent initiates outbound API requests for telemetry and explicitly allowlisted operations; it does not require an inbound listening port.

## Build

```bash
go test ./...
go vet ./...
go build -o edgicode-agent ./cmd/agent
```

The agent version is declared by `Version` in `cmd/agent/main.go` and may be injected with linker flags.

## Configuration

Required:

- `AGENT_TOKEN`: credential issued for this agent/server.
- `SERVER_ID`: registered server identifier.

Optional:

- `SERVER_API_URL`: API origin; defaults to `https://server-api.edgicode.com`.
- `REPORT_INTERVAL`: heartbeat interval; values below five seconds are rejected.
- `BACKLOG_SIZE`: bounded offline report backlog, from 1 to 10000.
- `HOST_PROC` and `HOST_ROOT`: host filesystem roots for metrics collection.

Use HTTPS outside localhost. The agent warns when configured with a non-HTTPS API URL.

## Installation

See [../README.md](../README.md) and [../docs/API.md](../docs/API.md) for enrollment and the systemd unit example in `deploy/systemd/`. Store the environment file with restrictive permissions and rotate credentials after host rebuild or compromise.

## Operations safety

The agent validates operation types and parameters and supports only capabilities it advertises. Do not add arbitrary command strings or bypass the privileged helper's fixed-argument boundary. Disable privileged operations when not required. Run only on hosts for which Edgicode has explicit authorization.
