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


## Operations (Phase 1)

Operations are named, allowlisted jobs executed by the agent. The API never
sends arbitrary commands: each type is validated by the API and again by the
agent, and only types the agent advertises in its capabilities are dispatched.
All dashboard routes accept the admin token or a user session
(`Authorization: Bearer <token>`).

### Lifecycle

```text
queued -> pending -> running -> succeeded | failed | cancelled | timed_out
queued -> cancelled | timed_out | failed   (before delivery)
```

`queued` and `pending` are owned by the API; the agent reports `running` and
terminal states. Queued operations expire after 10 minutes if no agent polls.
The deadline is the execution timeout plus a 30 s result grace period.

### Allowlisted types

| Type | Default / max timeout | Params |
|---|---|---|
| `agent.ping` | 30 s / 2 min | none (optional echo) |
| `system.inventory` | 60 s / 5 min | none |

`GET /api/v1/operations/types` returns `{"protocol_version":1,"types":[{type,title,description,destructive,privileged,default_timeout_seconds,max_timeout_seconds}]}`.

### `GET /api/v1/servers/{id}/capabilities`

Agent operations state plus `available` and `unavailable` (each unavailable
entry carries a human-readable `reason`, e.g. agent too old, helper missing,
credential revoked).

### `POST /api/v1/servers/{id}/operations`

Optional header: `Idempotency-Key` (max 128 chars). Replaying the same key
returns the existing operation with `200` instead of `201`.

```json
{ "type": "system.inventory", "params": {}, "timeout_seconds": 60, "confirm": false }
```

Unknown fields are rejected. Responses:

| Code | Meaning |
|---|---|
| 201 | Operation created (body: Operation) |
| 200 | Idempotent replay of an existing operation |
| 400 | Invalid JSON, unknown type, bad Idempotency-Key |
| 409 | Agent cannot run this type (`reason` in message) |
| 422 | Parameters or timeout failed validation |
| 428 | Destructive type sent without `"confirm": true` |
| 429 | More than 32 operations in flight for this server |

Operation object:

```json
{
  "id": "UUID", "server_id": "UUID", "type": "system.inventory", "params": {},
  "status": "running", "progress": 40, "message": "detecting package managers",
  "requested_by": "user:mood810", "requested_by_user_id": "UUID",
  "timeout_seconds": 60, "attempt": 1, "retry_of": null,
  "created_at": "...", "updated_at": "...", "dispatched_at": "...", "started_at": "...",
  "completed_at": null, "deadline_at": "...",
  "cancel_requested_at": null, "cancel_requested_by": "",
  "output_summary": "", "result": null, "error": ""
}
```

### `GET /api/v1/servers/{id}/operations`

Query: `status`, `type`, `active=true`, `limit` (1-200), `before` (cursor).
Returns `{"operations":[Operation]}`.

### `GET /api/v1/servers/{id}/operations/{job_id}`

Returns `{"operation":Operation,"events":[{id,created_at,kind,status,progress,message,actor}]}`.
`404` if the operation does not belong to this server.

### `POST /api/v1/servers/{id}/operations/{job_id}/cancel`

Requests cancellation. Queued operations are cancelled immediately; delivered
ones are cancelled on the agent's next poll. `409` if already terminal.

### `POST /api/v1/servers/{id}/operations/{job_id}/retry`

Body (optional): `{"confirm": true}` for destructive types. Only `failed`,
`cancelled` and `timed_out` operations can be retried; the new operation has
`retry_of` set and `attempt` incremented.

### Agent channel

Authenticated with the agent credential and `X-Server-ID`.

- `POST /api/v1/agents/operations/poll` — body
  `{protocol_version, capabilities, held:[op ids], max_operations (1-16), wait_seconds (0-20)}`.
  Long-polls up to 20 s; returns `{protocol_version, operations:[Assignment], cancel:[op ids], poll_after_seconds}`.
  `426` with `min_protocol_version` if the protocol is unsupported.
- `POST /api/v1/agents/operations/{job_id}/report` — `{status, progress, message, output_summary, result, error}`.
  Limits: message 2 KiB, error 4 KiB, output summary 64 KiB, result 128 KiB, body 256 KiB (`413`).
  Returns `{status, cancel_requested}`; `409` on an invalid transition.

## Audit log

Every operation create, cancel, retry, dispatch and completion is written to
the audit log together with the actor and remote address.

### `GET /api/v1/audit`

Query parameters:

| Param | Notes |
|---|---|
| `server_id` | UUID, narrows to one server |
| `operation_id` | UUID |
| `action_prefix` | e.g. `operation.` (max 64 chars) |
| `limit` | 1-200, default 50 |
| `before` | positive event id cursor |

Response:

```json
{
  "events": [
    { "id": 812, "actor": "user:mood810", "action": "operation.created",
      "server_id": "UUID", "metadata": { "operation_id": "UUID", "type": "agent.ping" },
      "created_at": "2026-11-03T05:00:00Z" }
  ],
  "next_before": 763
}
```

`next_before` is present only when a full page was returned; pass it as
`before` to fetch the next page.

### `GET /api/v1/servers/{id}/audit`

Same filters (except `server_id`), scoped to one server.
