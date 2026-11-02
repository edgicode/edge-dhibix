# Security design and required hardening

## Trust boundaries

- Browser -> API: HTTPS, OIDC session, CSRF protection if cookie-based.
- Agent -> API: outbound HTTPS; production target is mutual TLS with a unique client certificate per server.
- API -> SSH target: outbound SSH from a restricted management worker, strict host-key verification, dedicated non-root account and short-lived credentials.
- API -> database: private network, TLS in production, least-privilege DB role.

## SSH policy

Never disable host-key checking. Maintain a host-key inventory and require explicit approval when a host key changes. Prefer a dedicated `edgicode-admin` account with sudo rules limited to approved commands. Do not store private keys in frontend code, browser storage, logs or plaintext database columns.

## Agent policy

The starter agent only reports telemetry. Expand it with allowlisted RPC operations, not arbitrary command strings. Validate every operation server-side and again agent-side. Require per-operation authorization and audit records. Use mTLS and certificate revocation.

## File manager

Resolve paths relative to an explicitly configured allowed root. Reject `..`, NUL bytes and absolute path escapes. Resolve symlinks and verify the final canonical path remains within the allowed root. Enforce file size limits, MIME handling, upload quotas and audit every mutation.

## Terminal

A browser terminal is a privileged interactive shell. Implement a separate session broker using SSH PTY, short-lived signed session tickets, per-user permissions, session idle timeout, output limits, recording, explicit server selection and audit. Do not proxy arbitrary shell commands through the normal agent heartbeat channel.
