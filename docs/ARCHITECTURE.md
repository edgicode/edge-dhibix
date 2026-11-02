# Architecture

The system uses three independently deployable components.

1. Next.js frontend: presentation and user interaction only. It must not hold SSH keys or agent secrets.
2. Go API: server inventory, enrollment, telemetry ingestion, identity integration, authorization, audit and job orchestration.
3. Go agent: outbound-only host telemetry reporter. It should be extended with a signed, allowlisted operation protocol.

## Hybrid agent + SSH

- Agent: routine metrics and explicitly allowlisted operations.
- SSH: break-glass and interactive shell/file transfer via a dedicated SSH broker.
- The SSH broker should run as a separate restricted service, not inside the public web process.
- SSH host keys must be pinned. Never use insecure host-key callbacks.
- Keep SSH credentials in a KMS or secret manager.

## Scaling

- API instances are stateless.
- PostgreSQL is the source of truth.
- Redis can be introduced for ephemeral terminal sessions, queues and rate limiting.
- Prometheus stores time-series metrics; do not use PostgreSQL as a long-term high-cardinality metrics store.
- Loki stores logs.
