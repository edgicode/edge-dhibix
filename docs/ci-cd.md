# CI and release guidance

## Current automation status

No committed GitHub Actions workflow was found under `.github/workflows/` during this repository update. This file documents reproducible local validation and recommended CI gates; it does not claim automated CI or deployment is currently configured.

## Validation commands

### Backend API

```bash
cd backend
go test ./...
go vet ./...
go build ./cmd/api
```

### Agent

```bash
cd agent
go test ./...
go vet ./...
go build ./cmd/agent
```

### Frontend

```bash
cd frontend
npm ci
npm run lint
npm run build
```

The frontend's `lint` script runs `tsc --noEmit`.

## Recommended CI jobs

1. **Backend:** Go 1.23, dependency download, tests, vet and API build.
2. **Agent:** Go 1.23, dependency download, tests, vet and agent build.
3. **Frontend:** Node 20+, npm install using the committed lockfile, type-check and production build.
4. **Security:** dependency review/scanning, secret scanning and static analysis.
5. **Integration:** disposable PostgreSQL; migrations; API enrollment, heartbeat, operation lifecycle, audit and authorization tests.
6. **Protocol compatibility:** test supported agent protocol versions and reject unsupported versions safely.

Use path filters only when they cannot accidentally skip shared contracts or cross-component changes.

## Release checklist

- Review API and agent protocol compatibility; document the minimum supported agent version.
- Run all component validation and integration tests.
- Review migrations and backup/restore procedures.
- Verify authentication, server-scoped authorization and audit behavior.
- Verify SSH host-key pinning, credential encryption, terminal tickets and session limits.
- Verify file-manager canonical path and symlink protections.
- Build backend and agent using the component version sources documented in the root README.
- Deploy to staging and test agent reconnect, cancellation, API outage and database recovery.
- Roll out gradually and monitor errors, agent versions and audit events.
- Record source release and deployment separately.

## Deployment caution

The Compose and Nginx files are examples, not a complete production deployment pipeline. Do not add automatic production deployment until secrets, approvals, migration ordering, rollback and health verification are in place.
