#!/usr/bin/env bash
# ==============================================================================
# Edgicode Agent Safe In-Place Updater (with Automatic Rollback)
# Usage:
#   curl -fsSL https://.../update-agent.sh | sudo GITHUB_TOKEN="ghp_xxx" bash
# Or with a specific version:
#   curl -fsSL https://.../update-agent.sh | sudo GITHUB_TOKEN="ghp_xxx" VERSION="v0.5.2" bash
# ==============================================================================
set -euo pipefail

# 1. Root check
if [ "$(id -u)" -ne 0 ]; then
  echo "[-] Error: This update script must be run as root (use sudo)." >&2
  exit 1
fi

# 2. Verify agent is already installed
if [ ! -f /usr/local/bin/edgicode-agent ] || [ ! -f /etc/edgicode-agent/agent.env ]; then
  echo "[-] Error: edgicode-agent is not installed on this system." >&2
  echo "    Please run install-agent.sh first." >&2
  exit 1
fi

# 3. Check for GITHUB_TOKEN
if [ -z "${GITHUB_TOKEN:-}" ]; then
  echo "[-] Error: GITHUB_TOKEN is required to download release assets from private repo." >&2
  echo "    Usage: curl -fsSL ... | sudo GITHUB_TOKEN=\"ghp_...\" bash" >&2
  exit 1
fi

REPO="mood810/server-admin"
VERSION="${VERSION:-latest}"
INSTALL_BIN="/usr/local/bin/edgicode-agent"
BACKUP_BIN="/usr/local/bin/edgicode-agent.bak"

echo "============================================================"
echo "          EDGICODE SERVER AGENT IN-PLACE UPDATE             "
echo "============================================================"
echo "Target Release: ${VERSION}"
echo "Current Binary: ${INSTALL_BIN}"
echo "============================================================"

# 4. Detect machine architecture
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
echo "[+] Architecture: linux/${ARCH} (${BINARY_NAME})"

# 5. Resolve Release Metadata from GitHub
TMP_DIR="$(mktemp -d -t edgicode-update-XXXXXX)"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

if [ "${VERSION}" = "latest" ]; then
  RELEASE_API_URL="https://api.github.com/repos/${REPO}/releases/latest"
else
  RELEASE_API_URL="https://api.github.com/repos/${REPO}/releases/tags/${VERSION}"
fi

RELEASE_JSON="${TMP_DIR}/release.json"
echo "[+] Fetching release information from GitHub..."
curl -fsSL \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  "${RELEASE_API_URL}" -o "${RELEASE_JSON}"

TAG_NAME="$(grep -m1 '"tag_name":' "${RELEASE_JSON}" | cut -d'"' -f4)"
echo "[+] Target version: ${TAG_NAME}"

# Locate asset URLs
ASSET_API_URL="$(python3 -c "import json; data=json.load(open('${RELEASE_JSON}')); print(next(a['url'] for a in data['assets'] if a['name'] == '${BINARY_NAME}'))" 2>/dev/null || true)"
CHECKSUM_API_URL="$(python3 -c "import json; data=json.load(open('${RELEASE_JSON}')); print(next(a['url'] for a in data['assets'] if a['name'] == 'checksums.txt'))" 2>/dev/null || true)"

if [ -z "${ASSET_API_URL}" ]; then
  echo "[-] Could not find asset '${BINARY_NAME}' in release ${TAG_NAME}." >&2
  exit 1
fi

# 6. Download new binary to temporary directory
echo "[+] Downloading new binary (${BINARY_NAME})..."
curl -fSL \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" \
  -H "Accept: application/octet-stream" \
  "${ASSET_API_URL}" -o "${TMP_DIR}/${BINARY_NAME}"

# 7. Verify Checksum
if [ -n "${CHECKSUM_API_URL}" ]; then
  echo "[+] Verifying SHA256 checksum..."
  curl -fSL \
    -H "Authorization: Bearer ${GITHUB_TOKEN}" \
    -H "Accept: application/octet-stream" \
    "${CHECKSUM_API_URL}" -o "${TMP_DIR}/checksums.txt"

  EXPECTED_SUM="$(grep "${BINARY_NAME}" "${TMP_DIR}/checksums.txt" | awk '{print $1}')"
  ACTUAL_SUM="$(sha256sum "${TMP_DIR}/${BINARY_NAME}" | awk '{print $1}')"

  if [ "${EXPECTED_SUM}" != "${ACTUAL_SUM}" ]; then
    echo "[-] Checksum verification failed! Update aborted." >&2
    echo "    Expected: ${EXPECTED_SUM}" >&2
    echo "    Actual:   ${ACTUAL_SUM}" >&2
    exit 1
  fi
  echo "[+] Checksum OK (${ACTUAL_SUM:0:16}...)"

  # Check if current installed binary is already identical
  CURRENT_SUM="$(sha256sum "${INSTALL_BIN}" | awk '{print $1}')"
  if [ "${CURRENT_SUM}" = "${ACTUAL_SUM}" ]; then
    echo "[✓] Server is already running this exact binary version (${TAG_NAME}). No update needed."
    exit 0
  fi
fi

# 8. Create safety backup of existing binary
echo "[+] Creating rollback backup at ${BACKUP_BIN}..."
cp -f "${INSTALL_BIN}" "${BACKUP_BIN}"

# 9. In-place atomic replacement
echo "[+] Installing updated binary to ${INSTALL_BIN}..."
install -m 0755 "${TMP_DIR}/${BINARY_NAME}" "${INSTALL_BIN}"

# 10. Restart service and test health
echo "[+] Restarting edgicode-agent service..."
systemctl restart edgicode-agent

# Wait 3 seconds to ensure no immediate crash
sleep 3

if systemctl is-active --quiet edgicode-agent; then
  echo "============================================================"
  echo "[✓] UPDATE SUCCESSFUL: edgicode-agent updated to ${TAG_NAME}!"
  echo "============================================================"
  rm -f "${BACKUP_BIN}"
  systemctl status edgicode-agent --no-pager | head -n 10
else
  echo "[-] CRITICAL: Updated agent failed to start! Rolling back..." >&2
  journalctl -u edgicode-agent -n 15 --no-pager >&2

  # Automatic Rollback
  cp -f "${BACKUP_BIN}" "${INSTALL_BIN}"
  systemctl restart edgicode-agent
  echo "[!] Rolled back to previous binary. Service status:" >&2
  systemctl status edgicode-agent --no-pager | head -n 10 >&2
  exit 1
fi
