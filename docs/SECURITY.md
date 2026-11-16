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

## File manager filesystem policy

- `/` in the file manager is the real Linux filesystem root. The agent enumerates it on the server; nothing is hardcoded.
- `FILE_ROOTS` is the allow-list of folders that can be opened, read and modified (default `/srv,/var/www,/opt,/home,/etc,/var/log,/tmp`). It is never used as the current directory.
- `/` and the parents of allowed roots (for example `/var`) can be browsed read-only. Entries outside the allow-list are shown locked and can't be opened.
- `FILE_READONLY_ROOTS` (default `/etc,/var/log`) can be read but every write, rename, delete, chmod, chown, upload, copy destination, archive destination and extract destination is refused there. Set it to `none` to allow writes (and extend `ReadWritePaths=` in a `edgicode-agent.service` systemd drop-in if using `ProtectSystem=strict`).
- Every path is canonicalised with symlink resolution before the allow-list check, `..` is rejected, and `/proc`, `/sys`, `/dev` and credential files stay blocked. These checks run in the agent, not the browser.
