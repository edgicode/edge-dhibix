"use client";

// Agent updates: current version, published releases and one-click self-update
// to the latest release. The update is an audited agent.update operation; the
// agent verifies the SHA-256 and rolls back if the new binary does not start.

import React, { useState } from "react";
import { Download, RefreshCw, Tag, CheckCircle2, ArrowUpCircle } from "lucide-react";
import { AgentRelease, Operation, fetchOperation, getAgentReleases, requestAgentUpdate } from "../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, NoticeBanner, errMsg, pillFor, useAgentData } from "./admin-ui";
import { SettingsNav } from "./settings-nav";

const TERMINAL = new Set(["succeeded", "failed", "cancelled", "timed_out"]);

export function AgentUpdates({ serverId }: { serverId: string }) {
  const [refresh, setRefresh] = useState(0);
  const rel = useAgentData(() => getAgentReleases(serverId, refresh > 0), [serverId, refresh]);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [op, setOp] = useState<Operation | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const d = rel.data;
  const latest = d?.latest;
  const busy = !!op && !TERMINAL.has(op.status);

  const track = async (start: Operation) => {
    let cur = start;
    setOp(cur);
    const deadline = Date.now() + 10 * 60_000;
    while (!TERMINAL.has(cur.status) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      try { cur = (await fetchOperation(serverId, cur.id)).operation; setOp(cur); } catch { /* agent restarting */ }
    }
    if (cur.status === "succeeded") {
      // Give the restarted agent time to report its new version.
      setTimeout(() => setRefresh((n) => n + 1), 20_000);
      return `Agent updated to ${(cur.result as { version?: string } | null)?.version ?? "the new release"}. It is restarting now.`;
    }
    throw new Error(cur.error || cur.message || `Update ${cur.status}`);
  };

  const upgrade = (r: AgentRelease) => setConfirm({
    title: `Upgrade agent to ${r.tag}?`,
    danger: true,
    body: (
      <p style={{ margin: 0 }}>
        The agent downloads {r.tag} for {d?.arch || "this server"}, verifies its SHA-256 checksum, replaces its binary and restarts.
        Monitoring pauses for a few seconds. If the new agent fails to start, the previous version is restored automatically.
      </p>
    ),
    confirmLabel: "Upgrade",
    run: async () => {
      setError(null);
      try { return await track(await requestAgentUpdate(serverId, r.tag)); }
      catch (e) { setError(errMsg(e)); throw e; }
    },
  });

  const archOk = (r: AgentRelease) => !d?.arch || !!r.checksums[d.arch];

  return (
    <div>
      <SettingsNav serverId={serverId} activeTab="updates" />
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      <ErrorBanner message={error || rel.error || d?.error || null} />

      <section className="grid metric-grid" style={{ marginBottom: 14 }}>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Current version</div><div className="metric metric-sm mono">{d?.current_version || "—"}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Latest release</div><div className="metric metric-sm mono">{latest?.tag || "—"}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Architecture</div><div className="metric metric-sm">{d?.arch || "unknown"}</div></div>
        <div className="card">
          <div className="muted" style={{ fontSize: 12 }}>Status</div>
          <div style={{ marginTop: 8 }}>
            {!d ? "—" : d.update_available
              ? <span className={pillFor("warn")}>Update available</span>
              : <span className={pillFor("ok")}>Up to date</span>}
          </div>
        </div>
      </section>

      {op && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <strong>Updating agent</strong>
            <span className={pillFor(op.status === "succeeded" ? "ok" : TERMINAL.has(op.status) ? "bad" : "idle")}>{op.status}</span>
          </div>
          <div style={{ height: 6, background: "#1f1f1f", borderRadius: 4, marginTop: 10, overflow: "hidden" }}>
            <div style={{ width: `${op.status === "succeeded" ? 100 : op.progress || 0}%`, height: "100%", background: "#2864bd", transition: "width .3s" }} />
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{op.error || op.message || "Waiting for the agent…"}</div>
        </div>
      )}

      {latest && (
        <div className="card" style={{ marginBottom: 14, borderColor: d?.update_available ? "#2864bd" : undefined }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <h2 style={{ fontSize: 18, margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                {d?.update_available ? <ArrowUpCircle size={18} color="#6ea8fe" /> : <CheckCircle2 size={18} color="#22c55e" />}
                Latest: {latest.name || latest.tag}
              </h2>
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                {latest.tag} · published {new Date(latest.published_at).toLocaleDateString()}
              </div>
            </div>
            {d?.update_available ? (
              <button type="button" className="btn" disabled={busy || !archOk(latest)} onClick={() => upgrade(latest)} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                <Download size={14} /> Upgrade to {latest.tag}
              </button>
            ) : (
              <span className="muted" style={{ fontSize: 13 }}>This agent is running the latest release.</span>
            )}
          </div>
          {latest.notes && <pre className="wrap-anywhere" style={{ whiteSpace: "pre-wrap", fontSize: 13, marginTop: 12, marginBottom: 0 }}>{latest.notes}</pre>}
        </div>
      )}

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <h2 style={{ fontSize: 16, margin: 0, display: "flex", gap: 8, alignItems: "center" }}><Tag size={16} color="#6ea8fe" /> Releases</h2>
          <button type="button" className="btn secondary" disabled={rel.loading} onClick={() => setRefresh((n) => n + 1)} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <RefreshCw size={14} /> {rel.loading ? "Checking…" : "Check for updates"}
          </button>
        </div>
        {rel.loading && !d ? <p className="muted" style={{ margin: 0 }}>Loading releases…</p>
          : !(d?.releases ?? []).length ? <p className="muted" style={{ margin: 0 }}>No published agent releases found{d?.repo ? ` in ${d.repo}` : ""}.</p> : (
            <div className="table-wrap"><table className="table table-stack">
              <thead><tr><th>Release</th><th>Published</th><th>Binary ({d?.arch || "arch"})</th><th>Status</th><th /></tr></thead>
              <tbody>{d!.releases.map((r) => {
                const isCurrent = (d!.current_version || "").replace(/^(agent-)?v/, "") === r.version;
                return (
                  <React.Fragment key={r.tag}>
                    <tr>
                      <td data-label="Release" className="mono">
                        <a href={r.url} target="_blank" rel="noreferrer">{r.tag}</a>
                        {r.prerelease && <span className={pillFor("warn")} style={{ marginLeft: 6 }}>pre-release</span>}
                      </td>
                      <td data-label="Published">{new Date(r.published_at).toLocaleString()}</td>
                      <td data-label="Binary" className="mono" style={{ fontSize: 12 }}>{archOk(r) ? (d?.arch ? `${r.checksums[d.arch].slice(0, 12)}…` : "verified") : "not available"}</td>
                      <td data-label="Status">
                        {isCurrent ? <span className={pillFor("ok")}>installed</span>
                          : latest?.tag === r.tag ? <span className={pillFor("idle")}>latest</span> : "—"}
                      </td>
                      <td className="row-action">
                        {r.notes && <button type="button" className="btn secondary" onClick={() => setOpen(open === r.tag ? null : r.tag)}>{open === r.tag ? "Hide notes" : "Notes"}</button>}
                      </td>
                    </tr>
                    {open === r.tag && (
                      <tr><td colSpan={5}><pre className="wrap-anywhere" style={{ whiteSpace: "pre-wrap", fontSize: 12, margin: 0 }}>{r.notes}</pre></td></tr>
                    )}
                  </React.Fragment>
                );
              })}</tbody>
            </table></div>
          )}
      </div>

      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={(m) => setNotice(m)} />
    </div>
  );
}
