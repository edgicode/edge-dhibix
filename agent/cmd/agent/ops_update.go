package main

// agent.update: self-update to a published release.
//
// The API names a release tag, an allowlisted asset and the SHA-256 from the
// release's checksums.txt. The agent downloads the asset from its own API
// (authenticated with its agent credential, never from a URL it was given),
// verifies the digest, stages it next to the current binary, keeps a backup
// and swaps it in through the privileged helper. The restart runs in a
// transient unit that restores the backup if the new agent does not stay up.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const maxAgentBinary = 128 << 20

var (
	agentReleaseAssets = map[string]bool{"edgicode-agent-linux-amd64": true, "edgicode-agent-linux-arm64": true}
	agentTagRe         = regexp.MustCompile(`^(agent-)?v?\d+\.\d+\.\d+(-[0-9A-Za-z.-]{1,32})?$`)
	agentSHARe         = regexp.MustCompile(`^[0-9a-f]{64}$`)
	agentSafePath      = regexp.MustCompile(`^/[A-Za-z0-9._/-]+$`)
)

type agentUpdateParams struct {
	Version string `json:"version"`
	Asset   string `json:"asset"`
	SHA256  string `json:"sha256"`
}

func init() { handlers["agent.update"] = runAgentUpdate }

func validateAgentUpdateParams(p agentUpdateParams) (agentUpdateParams, error) {
	p.SHA256 = strings.ToLower(strings.TrimSpace(p.SHA256))
	if !agentTagRe.MatchString(p.Version) {
		return p, errors.New("version must be a release tag such as v0.5.2")
	}
	if !agentReleaseAssets[p.Asset] {
		return p, errors.New("asset must be an agent release binary")
	}
	if !agentSHARe.MatchString(p.SHA256) {
		return p, errors.New("sha256 must be a 64-character hex digest")
	}
	return p, nil
}

// downloadRelease fetches the asset from the API and verifies its digest.
func downloadRelease(ctx context.Context, cfg Config, p agentUpdateParams, progress progressFn) ([]byte, error) {
	u := strings.TrimRight(cfg.API, "/") + "/api/v1/agents/releases/" + url.PathEscape(p.Version) + "/" + url.PathEscape(p.Asset)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-Agent-Token", cfg.Token)
	req.Header.Set("X-Server-ID", cfg.ServerID)
	resp, err := (&http.Client{Timeout: 8 * time.Minute}).Do(req)
	if err != nil {
		return nil, fmt.Errorf("download failed: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("download failed (%d): %s", resp.StatusCode, limit(strings.TrimSpace(string(b)), 300))
	}
	total := resp.ContentLength
	h := sha256.New()
	buf := make([]byte, 0, max(total, 1<<20))
	chunk := make([]byte, 256<<10)
	lastPct := -1
	for {
		n, rerr := resp.Body.Read(chunk)
		if n > 0 {
			if len(buf)+n > maxAgentBinary {
				return nil, errors.New("release binary is larger than allowed")
			}
			buf = append(buf, chunk[:n]...)
			h.Write(chunk[:n])
			if total > 0 {
				if pct := int(int64(len(buf)) * 50 / total); pct != lastPct && pct%5 == 0 {
					lastPct = pct
					progress(5+pct, fmt.Sprintf("downloading %s (%d%%)", p.Asset, pct*2))
				}
			}
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			return nil, fmt.Errorf("download interrupted: %v", rerr)
		}
	}
	if got := hex.EncodeToString(h.Sum(nil)); got != p.SHA256 {
		return nil, fmt.Errorf("checksum mismatch: expected %s, got %s", p.SHA256, got)
	}
	return buf, nil
}

func runAgentUpdate(ctx context.Context, cfg Config, params json.RawMessage, progress progressFn) (opResult, error) {
	var p agentUpdateParams
	if err := decodeAdmin(params, &p); err != nil {
		return opResult{}, err
	}
	p, err := validateAgentUpdateParams(p)
	if err != nil {
		return opResult{}, err
	}
	if !privilegedAvailable() {
		_, reason := privilegedMode()
		return opResult{}, fmt.Errorf("self-update needs the privileged helper: %s", reason)
	}
	if _, err := exec.LookPath("systemctl"); err != nil {
		return opResult{}, errors.New("systemctl is not available; update the agent with scripts/update-agent.sh")
	}
	bin, err := os.Executable()
	if err != nil {
		return opResult{}, fmt.Errorf("cannot locate the agent binary: %v", err)
	}
	if r, err := filepath.EvalSymlinks(bin); err == nil {
		bin = r
	}
	if !agentSafePath.MatchString(bin) {
		return opResult{}, fmt.Errorf("refusing to update unusual binary path %q", bin)
	}
	staged, backup := bin+".new", bin+".bak"

	progress(5, "downloading "+p.Version)
	data, err := downloadRelease(ctx, cfg, p, progress)
	if err != nil {
		return opResult{}, err
	}
	progress(60, "checksum verified; staging binary")
	if err := privWriteFile(ctx, staged, data); err != nil {
		return opResult{}, fmt.Errorf("staging binary failed: %v", err)
	}
	if _, err := runPriv(ctx, "chmod", "0755", staged); err != nil {
		_, _ = runPriv(ctx, "rm", "-f", staged)
		return opResult{}, fmt.Errorf("chmod failed: %v", err)
	}
	progress(75, "backing up current binary")
	if _, err := runPriv(ctx, "cp", "-f", "--preserve=mode", bin, backup); err != nil {
		_, _ = runPriv(ctx, "rm", "-f", staged)
		return opResult{}, fmt.Errorf("backup failed: %v", err)
	}
	progress(85, "installing new binary")
	if _, err := runPriv(ctx, "mv", "-f", staged, bin); err != nil {
		_, _ = runPriv(ctx, "rm", "-f", staged)
		return opResult{}, fmt.Errorf("install failed: %v", err)
	}

	// Restart after the result is reported. The watchdog runs in its own
	// transient unit so it survives the agent stopping, and restores the
	// backup if the new agent is not active 15 seconds later.
	script := fmt.Sprintf(`sleep 3; systemctl restart edgicode-agent; sleep 15; `+
		`if systemctl is-active --quiet edgicode-agent; then rm -f '%[2]s'; `+
		`else cp -f '%[2]s' '%[1]s'; systemctl restart edgicode-agent; fi`, bin, backup)
	go func() {
		bctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		_, _ = runPriv(bctx, "sh", "-c", script)
	}()
	progress(95, "restart scheduled")
	return opResult{
		Output: fmt.Sprintf("agent %s installed (sha256 %s…); restarting from %s", p.Version, p.SHA256[:12], Version),
		Result: map[string]any{"previous_version": Version, "version": p.Version, "asset": p.Asset, "sha256": p.SHA256, "binary": bin, "restarting": true},
	}, nil
}
