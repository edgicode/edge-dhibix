"use client";

// Phase 6: shared maintenance building blocks (status pills, run details).

import React, { useState } from "react";
import { maint, MaintenanceRun, MaintRunStep, Server } from "../../lib/api";
import { Modal, errMsg, pillFor } from "../admin/admin-ui";

export const fmtTime = (s?: string) => (s ? new Date(s).toLocaleString() : "—");

export function RunPill({ status }: { status: string }) {
  const tone = status === "completed" || status === "succeeded" ? "ok"
    : status === "failed" ? "bad"
    : status === "running" || status === "verifying" ? "warn" : "idle";
  return <span className={pillFor(tone)}>{status}</span>;
}

export function serverName(servers: Server[], id: string) {
  return servers.find((s) => s.id === id)?.name || id.slice(0, 8);
}

/** Modal with per-server step progress for one run; auto-refreshes while running. */
export function RunDetail({ runId, servers, onClose, canAbort = true }: { runId: string; servers: Server[]; onClose: () => void; canAbort?: boolean }) {
  const [data, setData] = useState<{ run: MaintenanceRun; steps: MaintRunStep[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  React.useEffect(() => {
    let alive = true;
    const load = () => maint.run(runId).then((d) => alive && (setData(d), setError(null))).catch((e) => alive && setError(errMsg(e)));
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [runId]);
  const byServer: Record<string, MaintRunStep[]> = {};
  data?.steps.forEach((s) => (byServer[s.server_id] ||= []).push(s));
  const abort = async () => {
    if (!confirm("Abort this maintenance run? Running operations are asked to cancel and remaining steps are skipped.")) return;
    setBusy(true);
    try { await maint.abort(runId); setData(await maint.run(runId)); } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={data ? data.run.window_title : "Maintenance run"} onClose={onClose} wide actions={<>
      {canAbort && data?.run.status === "running" && <button type="button" className="btn danger" onClick={abort} disabled={busy}>Abort run</button>}
      <button type="button" className="btn secondary" onClick={onClose}>Close</button>
    </>}>
      {error && <p className="danger-text" style={{ fontSize: 13 }}>{error}</p>}
      {!data ? <p className="muted">Loading…</p> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 13 }}>
            <RunPill status={data.run.status} /> <span className="muted">{fmtTime(data.run.occurrence_start)} → {fmtTime(data.run.occurrence_end)}</span>
            {data.run.message && <div className="muted" style={{ marginTop: 6 }}>{data.run.message}</div>}
            {data.run.suppress_alerts && <div className="muted" style={{ marginTop: 6 }}>Expected alerts are suppressed while this run is active. Telemetry keeps being collected.</div>}
          </div>
          {Object.entries(byServer).map(([sid, steps]) => (
            <div key={sid} className="card" style={{ padding: 12 }}>
              <strong style={{ fontSize: 14 }}>{serverName(servers, sid)}</strong>
              <div className="table-wrap"><table className="table"><tbody>
                {steps.map((s) => (
                  <tr key={s.id}>
                    <td style={{ width: 30 }}>{s.step_index + 1}</td>
                    <td>{s.label}<div className="muted mono" style={{ fontSize: 11 }}>{s.operation_type}</div></td>
                    <td><RunPill status={s.status} /></td>
                    <td className="muted wrap-anywhere" style={{ fontSize: 12 }}>{s.message && !s.message.startsWith("boot:") ? s.message : ""}</td>
                  </tr>
                ))}
              </tbody></table></div>
            </div>
          ))}
          {!data.steps.length && <p className="muted">No steps.</p>}
        </div>
      )}
    </Modal>
  );
}

export function RunsTable({ runs, servers, onOpen, empty }: { runs: MaintenanceRun[]; servers: Server[]; onOpen: (id: string) => void; empty: string }) {
  if (!runs.length) return <p className="muted" style={{ fontSize: 13 }}>{empty}</p>;
  return (
    <div className="table-wrap"><table className="table">
      <thead><tr><th>Maintenance</th><th>Window</th><th>Servers</th><th>Status</th><th /></tr></thead>
      <tbody>{runs.map((r) => (
        <tr key={r.id}>
          <td>{r.window_title}<div className="muted" style={{ fontSize: 11 }}>{r.message}</div></td>
          <td style={{ fontSize: 12 }}>{fmtTime(r.occurrence_start)}<div className="muted">to {fmtTime(r.occurrence_end)}</div></td>
          <td style={{ fontSize: 12 }}>{r.server_ids.map((id) => serverName(servers, id)).join(", ") || "—"}</td>
          <td><RunPill status={r.status} /></td>
          <td><button type="button" className="btn secondary" onClick={() => onOpen(r.id)}>Details</button></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}
