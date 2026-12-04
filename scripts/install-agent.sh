#!/usr/bin/env bash
# ==============================================================================
# Edge Dhibix Agent One-Line Installer
# Usage:
#   curl -fsSL https://.../install-agent.sh | sudo \
#     GITHUB_TOKEN="ghp_xxx" \
#     SERVER_ID="srv_..." \
#     AGENT_TOKEN="agt_..." \
#     [SERVER_API_URL="https://dhibix-api.edgicode.com"] \
#     bash
# ==============================================================================
set -euo pipefail

# 1. Root check
if [ "$(id -u)" -ne 0 ]; then
  echo "[-] Error: This installation script must be run as root (use sudo)." >&2
  exit 1
fi

# 2. Required parameter validation
MISSING=0
[ -n "${SERVER_ID:-}" ]   || { echo "[-] Missing required variable: SERVER_ID" >&2; MISSING=1; }
[ -n "${AGENT_TOKEN:-}" ] || { echo "[-] Missing required variable: AGENT_TOKEN" >&2; MISSING=1; }
[ -n "${GITHUB_TOKEN:-}" ] || { echo "[-] Missing required variable: GITHUB_TOKEN (needed for private repo release download)" >&2; MISSING=1; }

if [ "$MISSING" -ne 0 ]; then
  echo "" >&2
  echo "Usage:" >&2
  echo "  curl -fsSL ... | sudo GITHUB_TOKEN=\"...\" SERVER_ID=\"...\" AGENT_TOKEN=\"...\" bash" >&2
  exit 1
fi

REPO="mood810/edge-dhibix"
SERVER_API_URL="${SERVER_API_URL:-https://dhibix-api.edgicode.com}"
REPORT_INTERVAL="${REPORT_INTERVAL:-30s}"
VERSION="${VERSION:-latest}"

echo "============================================================"
echo "            EDGE DHIBIX AGENT INSTALLATION                  "
echo "============================================================"
echo "Target Server ID:   ${SERVER_ID}"
echo "Server API URL:     ${SERVER_API_URL}"
echo "Report Interval:    ${REPORT_INTERVAL}"
echo "Release Target:     ${VERSION}"
echo "============================================================"

# 3. Detect machine architecture
ARCH_RAW="$(uname -m)"
case "${ARCH_RAW}" in
  x86_64|amd64)
    ARCH="amd64"
    ;;
  aarch64|arm64)
    ARCH="arm64"
    ;;
  *)
    echo "[-] Unsupported architecture: ${ARCH_RAW}" >&2
    exit 1
    ;;
esac
BINARY_NAME="edgicode-agent-linux-${ARCH}"
echo "[+] Detected architecture: linux/${ARCH} (${BINARY_NAME})"

# 4. Resolve GitHub Release & Asset URL
TMP_DIR="$(mktemp -d -t edgicode-install-XXXXXX)"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

echo "[+] Querying release metadata from GitHub..."
if [ "${VERSION}" = "latest" ]; then
  RELEASE_API_URL="https://api.github.com/repos/${REPO}/releases/latest"
else
  RELEASE_API_URL="https://api.github.com/repos/${REPO}/releases/tags/${VERSION}"
fi

RELEASE_JSON="${TMP_DIR}/release.json"
curl -fsSL \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  "${RELEASE_API_URL}" -o "${RELEASE_JSON}"

TAG_NAME="$(grep -m1 '"tag_name":' "${RELEASE_JSON}" | cut -d'"' -f4)"
echo "[+] Installing version: ${TAG_NAME}"

# Extract asset download URLs
# GitHub private repo asset download requires Accept: application/octet-stream against the asset's api url
ASSET_API_URL="$(python3 -c "import json; data=json.load(open('${RELEASE_JSON}')); print(next(a['url'] for a in data['assets'] if a['name'] == '${BINARY_NAME}'))" 2>/dev/null || true)"
CHECKSUM_API_URL="$(python3 -c "import json; data=json.load(open('${RELEASE_JSON}')); print(next(a['url'] for a in data['assets'] if a['name'] == 'checksums.txt'))" 2>/dev/null || true)"

if [ -z "${ASSET_API_URL}" ]; then
  echo "[-] Could not find asset '${BINARY_NAME}' in release ${TAG_NAME}." >&2
  exit 1
fi

# 5. Download binary and checksums
echo "[+] Downloading ${BINARY_NAME}..."
curl -fSL \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" \
  -H "Accept: application/octet-stream" \
  "${ASSET_API_URL}" -o "${TMP_DIR}/${BINARY_NAME}"

if [ -n "${CHECKSUM_API_URL}" ]; then
  echo "[+] Verifying SHA256 checksum..."
  curl -fSL \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" \
  -H "Accept: application/octet-stream" \
  "${CHECKSUM_API_URL}" -o "${TMP_DIR}/checksums.txt"

  EXPECTED_SUM="$(grep "${BINARY_NAME}" "${TMP_DIR}/checksums.txt" | awk '{print $1}')"
  ACTUAL_SUM="$(sha256sum "${TMP_DIR}/${BINARY_NAME}" | awk '{print $1}')"

  if [ "${EXPECTED_SUM}" != "${ACTUAL_SUM}" ]; then
    echo "[-] Checksum verification failed! Mismatch detected." >&2
    echo "    Expected: ${EXPECTED_SUM}" >&2
    echo "    Actual:   ${ACTUAL_SUM}" >&2
    exit 1
  fi
  echo "[+] Checksum OK (${ACTUAL_SUM:0:16}...)"
fi

# 6. Stop existing service if running
if systemctl is-active --quiet edgicode-agent 2>/dev/null; then
  echo "[+] Stopping currently running edgicode-agent..."
  systemctl stop edgicode-agent
fi

# 7. Install binary and data directories
echo "[+] Installing binary to /usr/local/bin/edgicode-agent..."
install -d -m 0700 /var/lib/edge-dhibix
install -d -m 0755 /var/lib/edgicode-agent
install -m 0755 "${TMP_DIR}/${BINARY_NAME}" /usr/local/bin/edgicode-agent

# 8. Write configuration file (/etc/edgicode-agent/agent.env)
echo "[+] Configuring /etc/edgicode-agent/agent.env..."
install -d -m 0700 /etc/edgicode-agent
cat << EOF > /etc/edgicode-agent/agent.env
SERVER_ID=${SERVER_ID}
AGENT_TOKEN=${AGENT_TOKEN}
SERVER_API_URL=${SERVER_API_URL}
REPORT_INTERVAL=${REPORT_INTERVAL}
EOF
chmod 0600 /etc/edgicode-agent/agent.env

# 9. Install systemd unit
echo "[+] Writing systemd service /etc/systemd/system/edgicode-agent.service..."
cat << 'EOF' > /etc/systemd/system/edgicode-agent.service
[Unit]
Description=Edge Dhibix Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=/etc/edgicode-agent/agent.env
Environment=PRIVILEGED_HELPER=systemd-run
ExecStart=/usr/local/bin/edgicode-agent
Restart=always
RestartSec=5
User=root
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=false
PrivateTmp=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true
MemoryDenyWriteExecute=true
RestrictRealtime=true
CapabilityBoundingSet=CAP_DAC_READ_SEARCH CAP_SYS_ADMIN CAP_KILL
ReadWritePaths=/var/lib/edge-dhibix /var/lib/edgicode-agent -/srv -/var/www -/opt -/home

[Install]
WantedBy=multi-user.target
EOF

chmod 0644 /etc/systemd/system/edgicode-agent.service

# 10. Enable and start service
echo "[+] Reloading systemd and starting service..."
systemctl daemon-reload
systemctl enable edgicode-agent
systemctl start edgicode-agent

# 11. Verify service health
sleep 3
if systemctl is-active --quiet edgicode-agent; then
  echo "============================================================"
  echo "[✓] SUCCESS: edgicode-agent is active and running!"
  echo "============================================================"
  systemctl status edgicode-agent --no-pager | head -n 12
else
  echo "[-] Warning: edgicode-agent failed to start. Logs:" >&2
  journalctl -u edgicode-agent -n 25 --no-pager >&2
  exit 1
fi
