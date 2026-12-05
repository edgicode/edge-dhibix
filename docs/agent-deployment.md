# Edgicode Agent Release & Deployment Guide

This document describes the centralized build, release, and multi-server deployment architecture for the **Edgicode Agent**.

---

## 1. Architecture Overview

```text
┌─────────────────────────────────────────────────────────────────┐
│                   mood810/edge-dhibix (Single Source of Truth)  │
│                                                                 │
│  agent/                ─── Go Source Code                       │
│  .github/workflows/    ─── release-agent.yml (Builds & Publishes)│
│  scripts/              ─── install-agent.sh & update-agent.sh   │
└────────────────────────────────┬────────────────────────────────┘
                                 │
                     git tag / GitHub Release
                                 │
                                 ▼
┌─────────────────────────────────────────────────────────────────┐
│   GitHub Releases + Cloudflare R2 (cdn.edgicode.com/dhibix)     │
│  - edgicode-agent-linux-amd64                                   │
│  - edgicode-agent-linux-arm64                                   │
│  - checksums.txt                                                │
└───────────────┬─────────────────────────────────┬───────────────┘
                │ curl install-agent.sh           │ curl update-agent.sh
                ▼                                 ▼
    ┌───────────────────────┐         ┌───────────────────────┐
    │    Hetzner Mail Box   │         │    Web / App Server   │
    │  (Runs agent binary)  │         │  (Runs agent binary)  │
    └───────────────────────┘         └───────────────────────┘
```

### Key Principles
1. **Single Source of Truth:** `mood810/edge-dhibix` is the only repository with agent Go code, build workflows, and installation scripts.
2. **Lean Server Repos:** Application server repositories (like `mood810/mail`) do **not** contain any agent code, workflows, or systemd files.
3. **Architecture Agnostic:** Cross-compiles for both `linux/amd64` (Intel/AMD) and `linux/arm64` (ARM / Graviton / Ampere).
4. **Safety & Zero Downtime:** Checksum verification prior to binary swap, with automatic rollback if an updated binary fails to boot.

---

## 2. File Locations (in `edge-dhibix`)

| Path | Purpose |
| :--- | :--- |
| `agent/` | Go source code and unit tests for the agent. |
| `.github/workflows/release-agent.yml` | Builds static binaries and attaches them to GitHub Releases. |
| `scripts/install-agent.sh` | One-line installer for new servers (config, binary, systemd). |
| `scripts/update-agent.sh` | Safe in-place binary updater with automatic rollback. |
| `deploy/systemd/edgicode-agent.service` | Reference systemd unit template. |

---

## 3. How to Release a New Agent Version

### Option A: Via Git Tag (CLI)
From your local machine or terminal:
```bash
git tag v0.5.1
git push origin v0.5.1
```
The `release-agent.yml` workflow will automatically trigger, build static binaries for both architectures, generate `checksums.txt`, and publish GitHub Release `v0.5.1`.

### Option B: Via GitHub Actions UI
1. Navigate to `mood810/edge-dhibix` on GitHub.
2. Click **Actions** → **Release Edgicode Agent**.
3. Click **Run workflow**, then click the green **Run workflow** button (it automatically reads the version from `agent/cmd/agent/main.go`).

---

## 4. How to Install the Agent on Any Server

On any clean or newly provisioned Linux server (Hetzner, AWS, DigitalOcean, etc.), run as root:

```bash
curl -fsSL https://cdn.edgicode.com/dhibix/downloads/agent/install.sh | sudo \
  SERVER_ID="srv_your_unique_server_id" \
  AGENT_TOKEN="agt_your_agent_secret_token" \
  SERVER_API_URL="https://dhibix-api.edgicode.com" \
  bash
```

### What the installer does automatically:
1. Detects system architecture (`amd64` vs `arm64`).
2. Fetches release assets from the private GitHub repository.
3. Verifies the SHA256 checksum of the downloaded binary.
4. Installs the binary to `/usr/local/bin/edgicode-agent`.
5. Writes secure root-only environment configuration at `/etc/edgicode-agent/agent.env` (`chmod 0600`).
6. Configures and starts `/etc/systemd/system/edgicode-agent.service`.
7. Verifies the agent is reporting healthy status.

---

## 5. How to Update Existing Servers

When you publish a new version of the agent, update any server with one command:

```bash
curl -fsSL https://cdn.edgicode.com/dhibix/downloads/agent/update.sh | sudo \
  bash
```

To pin to a specific version instead of `latest`:
```bash
curl -fsSL https://cdn.edgicode.com/dhibix/downloads/agent/update.sh | sudo \
  VERSION="v0.5.2" \
  bash
```

### Safety Features:
- **No Config Overwrite:** `/etc/edgicode-agent/agent.env` is never altered.
- **Pre-Check:** If the running binary already matches the release checksum, no restart occurs.
- **Rollback:** If the new binary crashes on startup, the script automatically restores the previous binary from backup and restarts the service.

---

## 6. Cleaning Up Existing Server Repositories

For existing repos like `mood810/mail`:

1. **Delete Agent Code:**
   ```bash
   rm -rf agent/
   ```
2. **Delete Old Workflows:**
   ```bash
   rm -f .github/workflows/deploy-server-agent.yml
   ```
3. **Delete Systemd File (optional):**
   ```bash
   rm -f deploy/systemd/edgicode-agent.service
   ```
4. Commit and push:
   ```bash
   git commit -m "chore: remove agent code and deploy workflows in favor of centralized binary releases"
   git push origin main
   ```


---

## Public CDN Distribution (Cloudflare R2)

Agent binaries are published to the public Cloudflare R2 bucket `edgicode` (under the `dhibix/` prefix), served at
`https://cdn.edgicode.com/dhibix/downloads/agent/`. Servers never need a GitHub token.

| URL | Contents |
| :--- | :--- |
| `/install.sh` | One-line installer |
| `/update.sh` | In-place updater with rollback |
| `/releases/<tag>/` | Immutable binaries, `checksums.txt`, `VERSION` |
| `/releases/latest/` | Latest stable release (moving alias) |

Required GitHub Actions secrets: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`
(an R2 API token with Object Read & Write on the `edgicode` bucket).
