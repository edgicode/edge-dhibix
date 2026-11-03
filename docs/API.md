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
| GET | `/version` | Backend build information (public) |

## Version

`GET /api/v1/version` (public, no secrets):

```json
{ "version": "0.5.0", "commit": "abc1234", "build_time": "2026-11-03T03:40:00Z", "go_version": "go1.23.4" }
```

`commit` and `build_time` are omitted when the binary was built without them.
`GET /healthz` also reports `{"status":"ok","version":"0.5.0"}`.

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


## Live telemetry (Part 3)

### `GET /api/v1/servers/{id}/metrics/stream` (admin)

Server-Sent Events stream. Sends `event: metrics` with the same body as
`/metrics/latest` immediately, whenever the agent reports new telemetry, and
every 5 s (so status/age stay current when an agent goes quiet). Before the
first heartbeat it sends `event: status` with `{"server_id","status","metrics":null}`.
A `: keep-alive` comment is written every 15 s and `retry: 5000` is advertised.
The route is exempt from the 30 s request timeout. Clients that cannot use
SSE should poll `/metrics/latest` every 5 s.

### `GET /api/v1/metrics/latest` (admin)

Fleet summary: `{"servers":[{"server":Server,"metrics":Latest|null}],"total","status_count","generated_at"}`.

### IP classification

`/metrics/latest`, the stream and the fleet summary include
`ip_addresses: {public_ips, private_ips, primary_public_ip, primary_private_ip}`.
Private covers RFC 1918, RFC 6598 (CGNAT) and IPv6 ULA; loopback and
link-local addresses are omitted; IPv4 is preferred as primary.


## Authentication

### Login
`POST /api/v1/auth/login`
Body:
```json
{
  "username": "mood810",
  "password": "Strong@123"
}
```
Response:
```json
{
  "token": "SESSION_BEARER_TOKEN",
  "expires_at": "2026-11-02T11:25:51Z",
  "expires_in_seconds": 3600,
  "user": {
    "id": "UUID",
    "username": "mood810",
    "email": "mahmood.kaliika@edgicode.com",
    "given_name": "Mahmood",
    "surname": "Kaliika",
    "role": "super_admin",
    "must_change_password": true
  }
}
```

### Verify Session / Profile
`GET /api/v1/auth/me`
Header: `Authorization: Bearer <token>`

### Change Password
`POST /api/v1/auth/change-password`
Header: `Authorization: Bearer <token>`
Body:
```json
{
  "current_password": "Strong@123",
  "new_password": "NewSecurePassword456"
}
```

### Logout
`POST /api/v1/auth/logout`
Header: `Authorization: Bearer <token>`

### Users Roster
`GET /api/v1/users`
Header: `Authorization: Bearer <token>`
