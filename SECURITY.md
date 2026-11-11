# Security policy

Edgicode Server Admin can manage infrastructure and establish privileged SSH sessions. Treat reports involving remote execution, credentials, host trust, authorization or filesystem access as high priority.

## Reporting a vulnerability

Do not report vulnerabilities through public GitHub issues, pull requests, discussions or social media.

Use Edgicode's approved private security-reporting channel. If GitHub private vulnerability reporting is enabled for this repository, use **Security → Report a vulnerability**. Otherwise contact the repository owner or security/engineering team through an established private Edgicode channel and request a secure reporting destination.

Include the affected component, commit/deployment version, impact, reproducible steps and sanitized evidence. Do not include real credentials, tokens, private keys, session contents, personal data or production database dumps.

## High-priority areas

- Authentication bypass, missing authorization or cross-server access.
- Agent enrollment, credential reuse, token leakage or spoofed heartbeats.
- Arbitrary command execution or bypass of the allowlisted operation protocol.
- SSH host-key verification bypass, credential disclosure or terminal ticket replay.
- Privilege escalation through the agent's systemd helper.
- File-manager path traversal, symlink escape or unauthorized file mutation.
- WebSocket origin checks, session fixation, CSRF or terminal session takeover.
- Audit-log tampering, secrets in logs or database exposure.

## Safe testing

Only test systems for which you have explicit authorization. Do not access or modify other users' servers, execute destructive operations, or run intrusive tests against production infrastructure without written approval.

## Exposed credentials

Notify maintainers immediately and revoke or rotate exposed credentials. Removing a secret from the latest commit does not invalidate copies in Git history, logs, caches, artifacts or deployed systems.
