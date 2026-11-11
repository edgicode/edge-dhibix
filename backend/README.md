# Server Admin API

Go API and backend processes for Edgicode Server Admin. The module uses Go 1.23 and PostgreSQL.

## Development

```bash
cp .env.example .env
go mod download
go test ./...
go vet ./...
go run ./cmd/api migrate
go run ./cmd/api
```

The API listens on `:8080` by default. Configure PostgreSQL with `DATABASE_URL`. Use unique random values for `APP_SECRET` and `AGENT_TOKEN_PEPPER`; never reuse development placeholders in production.

## Build

```bash
go build ./cmd/api
```

The repository also includes separate process/worker entry points where present; consult the current `cmd/` tree before defining deployment process topology.

## Version

The backend release is recorded in `VERSION`. Keep the default `Version` in `internal/version/version.go` synchronized; the package test checks this relationship. Container builds can inject commit and build-time metadata through linker flags.

## API documentation

See [../docs/API.md](../docs/API.md), [../docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) and [../docs/SECURITY.md](../docs/SECURITY.md).

## Security

The initial user authentication and agent enrollment flows have documented production limitations. Do not expose the console without an authenticated identity-aware proxy and server-scoped authorization. Use unique per-agent credentials or mTLS for production. Never add arbitrary shell execution to the normal agent operations API.
