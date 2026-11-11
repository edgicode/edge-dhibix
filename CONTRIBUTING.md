# Contributing to Edgicode Server Admin

This is a private, proprietary repository. Contributions are limited to Edgicode personnel and collaborators explicitly authorized by the repository owners. Do not redistribute source code or repository materials.

## Before changing code

1. Read the root README and relevant documents in `docs/`.
2. Identify all affected components: frontend, API, agent, deployment or database migrations.
3. Review the API contract and agent protocol before changing request/response structures.
4. Consider the impact on managed hosts and existing agent versions.

## Local validation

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

Use disposable databases and non-production credentials for integration testing.

## Security requirements

- Never add an unrestricted arbitrary-command execution API.
- Keep agent operations explicitly allowlisted and validate operation type and parameters on both API and agent.
- Enforce server-scoped authorization in backend handlers, not only in frontend controls.
- Require explicit SSH host-key trust; never disable host-key verification or silently accept changed keys.
- Keep SSH credentials, agent tokens and API secrets out of browser bundles, browser storage, logs and source control.
- Canonicalize filesystem paths and enforce allowed-root and symlink policies in the agent.
- Bound request sizes, output sizes, execution time, concurrency and session lifetime.
- Audit privileged operations, SSH session lifecycle and credential changes.
- Preserve cancellation, idempotency and operation state-transition guarantees.
- Document database migrations, backward compatibility and minimum supported agent protocol versions.

## Pull requests

Include the motivation, affected components, API/protocol compatibility, tests performed, security implications and deployment/rollback notes. Do not claim a production deployment based solely on a passing build.

Security vulnerabilities must be reported privately using [SECURITY.md](SECURITY.md), not through public issues.
