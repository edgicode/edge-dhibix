# API reference (initial implementation)

Base URL: `https://server-api.edgicode.com/api/v1`

| Method | Path | Purpose |
|---|---|---|
| GET | `/servers` | List registered servers |
| POST | `/servers` | Register server metadata |
| GET | `/servers/{id}` | Get server metadata |
| POST | `/servers/{id}/enrollment-tokens` | Generate one-time agent enrollment token |
| POST | `/agents/enroll` | Enroll agent using one-time token |
| POST | `/agents/heartbeat` | Submit telemetry using `X-Agent-Token` |
| GET | `/servers/{id}/metrics/latest` | Latest metrics |

## Register server

```json
{
  "name": "Mail Server 1",
  "kind": "mail",
  "host": "2.29.133.15",
  "os": "Ubuntu"
}
```

## Enroll an agent

Generate a one-time token, then submit:

```json
{
  "server_id": "SERVER_UUID",
  "token": "ONE_TIME_TOKEN",
  "hostname": "mail-server-1",
  "os": "linux/amd64"
}
```

The initial implementation uses the enrollment token as the agent bearer credential after enrollment only as a transitional bootstrap. The production implementation must issue a distinct long-lived per-agent credential or client certificate, store only its hash, and return it once to the installer. Do not deploy this bootstrap flow as-is to untrusted networks.

## Heartbeat

Header: `X-Agent-Token: <agent-token>`

```json
{
  "server_id": "SERVER_UUID",
  "hostname": "mail-server-1",
  "os": "linux/amd64",
  "cpu_percent": 0,
  "memory_total_bytes": 8589934592,
  "memory_used_bytes": 2147483648,
  "disk_total_bytes": 100000000000,
  "disk_used_bytes": 30000000000,
  "load1": 0.25
}
```

## Authentication status

The current API is a development foundation and does not yet implement end-user SSO/RBAC. The frontend labels itself as a console but must be placed behind an authenticated identity-aware proxy until OIDC and server-scoped authorization are implemented.
