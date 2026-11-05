"use client";

// Phase 7: shared backup building blocks (stats, jobs, recovery points).

import React, { useState } from "react";
import { backup, BackupDestination, BackupJob, BackupStats, RecoveryPoint, Server } from "../../lib/api";
import { ConfirmDialog, ConfirmSpec, Modal, errMsg, pillFor } from "../admin/admin-ui";
import { fmtTime, serverName } from "../maintenance/maint-ui";
import { RestoreModal } from "../recovery/restore-ui";
import { restore } from "../../lib/api";

export const fmtBytes = (n?: number) => {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB", "PB"];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 && i ? 1 : 0)} ${u[i]}`;
};

export function JobPill({ status }: { status: string }) {
  const tone = status === "succeeded" ? "ok" : status === "failed" ? "bad" : status === "running" || status === "verifying" ? "warn" : "idle";
  return <span className={pillFor(tone)}>{status}</span>;
}

export function VerifyPill({ v }: { v: RecoveryPoint["verification"] }) {
  const label = v === "restore_tested" ? "restore tested" : v === "integrity_ok" ? "integrity verified" : v === "failed" ? "verification failed" : "not verified";
  return <span className={pillFor(v === "failed" ? "bad" : v === "unverified" ? "idle" : "ok")}>{label}</span>;
}

export function StatCards({ stats, next, destinations }: { stats?: BackupStats; next?: string; destinations?: number }) {
  const cards: [string, React.ReactNode][] = [
    ["Recovery points", stats?.recovery_points ?? 0],
    ["Succeeded (24h)", stats?.succeeded_24h ?? 0],
    ["Failed (24h)", stats?.failed_24h ?? 0],
    ["Running", stats?.running ?? 0],
    ["Stored", fmtBytes(stats?.stored_bytes)],
    ["Destinations", destinations ?? stats?.destinations ?? 0],
    ["Last success", <span key="l" style={{ fontSize: 13 }}>{fmtTime(stats?.last_success_at)}</span>],
    ["Next scheduled", <span key="n" style={{ fontSize: 13 }}>{fmtTime(next)}</span>],
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 14 }}>
      {cards.map(([l, v]) => <div key={l} className="card"><div className="muted" style={{ fontSize: 12 }}>{l}</div><div style={{ fontSize: 22, fontWeight: 600 }}>{v}</div></div>)}
    </div>
  );
}

const destName = (ds: BackupDestination[], id: string) => ds.find((d) => d.id === id)?.name || id.slice(0, 8);

export function JobsTable({ jobs, servers, destinations, onChanged, empty = "No backup jobs." }:
  { jobs: BackupJob[]; servers: Server[]; destinations: BackupDestination[]; onChanged: (msg: string) => void; empty?: string }) {
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  if (!jobs.length) return <p className="muted" style={{ fontSize: 13 }}>{empty}</p>;
  return (
    <>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Server</th><th>Kind</th><th>Destination</th><th>Status</th><th>Progress</th><th>Size added</th><th>Created</th><th /></tr></thead>
        <tbody>{jobs.map((j) => {
          const active = j.status === "queued" || j.status === "running" || j.status === "verifying";
          return (
            <tr key={j.id}>
              <td>{serverName(servers, j.server_id)}<div className="muted" style={{ fontSize: 11 }}>{j.trigger}{j.attempt > 1 ? ` · attempt ${j.attempt}` : ""}</div></td>
              <td>{j.kind}</td>
              <td>{destName(destinations, j.destination_id)}</td>
              <td><JobPill status={j.status} />{j.error && <div className="danger-text" style={{ fontSize: 11, maxWidth: 260 }}>{j.error.slice(0, 160)}</div>}</td>
              <td style={{ minWidth: 110 }}>{active ? <><progress max={100} value={j.progress} style={{ width: 90 }} /><div className="muted" style={{ fontSize: 11 }}>{j.message}</div></> : `${j.progress}%`}</td>
              <td>{fmtBytes(j.bytes_added)}</td>
              <td style={{ fontSize: 12 }}>{fmtTime(j.created_at)}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                <button type="button" className="btn secondary" onClick={() => setOpen(j.id)}>Details</button>{" "}
                {active && <button type="button" className="btn danger" onClick={() => setConfirm({
                  title: "Cancel backup", confirmLabel: "Cancel backup", danger: true,
                  body: "The running upload is stopped. Restic writes snapshots atomically, so no partial recovery point is created.",
                  run: async () => { await backup.cancelJob(j.id); return "Backup cancelled."; },
                })}>Cancel</button>}
              </td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={onChanged} />
      {open && <JobDetail id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function JobDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<Awaited<ReturnType<typeof backup.job>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  React.useEffect(() => {
    let alive = true;
    const load = () => backup.job(id).then((x) => alive && setD(x)).catch((e) => alive && setErr(errMsg(e)));
    load(); const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [id]);
  const j = d?.job;
  return (
    <Modal title="Backup job" wide onClose={onClose} actions={<button type="button" className="btn secondary" onClick={onClose}>Close</button>}>
      {err && <p className="danger-text">{err}</p>}
      {!j ? <p className="muted">Loading…</p> : (
        <div style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 6 }}>
          <div><JobPill status={j.status} /> {j.message}</div>
          {j.error && <div className="danger-text">{j.error}</div>}
          <div className="muted">Snapshot: <span className="mono">{j.snapshot_id || "—"}</span></div>
          <div className="muted">Files: {j.files_total} ({j.files_new} new) · processed {fmtBytes(j.bytes_processed)} · added {fmtBytes(j.bytes_added)}</div>
          <div className="muted">Started {fmtTime(j.started_at)} · finished {fmtTime(j.finished_at)} · requested by {j.requested_by}</div>
          {d?.operation?.output_summary && <><strong>Backup output</strong><pre className="mono" style={{ whiteSpace: "pre-wrap", maxHeight: 220, overflow: "auto", fontSize: 12 }}>{d.operation.output_summary}</pre></>}
          {d?.verify_operation?.output_summary && <><strong>Verification output</strong><pre className="mono" style={{ whiteSpace: "pre-wrap", maxHeight: 220, overflow: "auto", fontSize: 12 }}>{d.verify_operation.output_summary}</pre></>}
        </div>
      )}
    </Modal>
  );
}

export function RecoveryPointsTable({ points, servers, destinations, onChanged, keepIds, empty = "No recovery points yet." }:
  { points: RecoveryPoint[]; servers: Server[]; destinations: BackupDestination[]; onChanged: (msg: string) => void; keepIds?: Set<string>; empty?: string }) {
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [restoring, setRestoring] = useState<RecoveryPoint | null>(null);
  if (!points.length) return <p className="muted" style={{ fontSize: 13 }}>{empty}</p>;
  const lock = (p: RecoveryPoint) => {
    if (p.locked) {
      setConfirm({ title: "Remove retention lock", confirmLabel: "Unlock", danger: true,
        body: "This recovery point becomes eligible for expiry under its policy's retention rules.",
        run: async () => { await backup.lock(p.id, false); return "Lock removed."; } });
      return;
    }
    const reason = window.prompt("Reason for the retention lock (e.g. legal hold, pre-migration):");
    if (!reason?.trim()) return;
    backup.lock(p.id, true, reason.trim()).then(() => onChanged("Recovery point locked.")).catch((e) => onChanged(errMsg(e)));
  };
  return (
    <>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Created</th><th>Server</th><th>Kind</th><th>Destination</th><th>Size</th><th>Verification</th><th>Retention</th><th /></tr></thead>
        <tbody>{points.map((p) => (
          <tr key={p.id}>
            <td style={{ fontSize: 12 }}>{fmtTime(p.created_at)}<div className="muted mono" style={{ fontSize: 11 }}>{p.snapshot_id.slice(0, 10)}</div></td>
            <td>{serverName(servers, p.server_id)}</td>
            <td>{p.kind}<div className="muted" style={{ fontSize: 11 }}>{(p.paths || []).slice(0, 2).join(", ")}{(p.paths || []).length > 2 ? "…" : ""}</div></td>
            <td>{destName(destinations, p.destination_id)}</td>
            <td>{fmtBytes(p.size_bytes)}<div className="muted" style={{ fontSize: 11 }}>+{fmtBytes(p.added_bytes)} · {p.file_count} files</div></td>
            <td><VerifyPill v={p.verification} /></td>
            <td style={{ fontSize: 12 }}>
              {p.status !== "available" ? <span className={pillFor("idle")}>{p.status}</span>
                : p.locked ? <span title={p.lock_reason} className={pillFor("warn")}>locked</span>
                : keepIds ? (keepIds.has(p.id) ? <span className={pillFor("ok")}>protected</span> : <span className={pillFor("bad")}>eligible for deletion</span>)
                : <span className="muted">policy</span>}
            </td>
            <td style={{ whiteSpace: "nowrap" }}>
              {p.status === "available" && <>
                <button type="button" className="btn secondary" onClick={() => backup.verify(p.id).then(() => onChanged("Integrity check queued on the server's agent.")).catch((e) => onChanged(errMsg(e)))}>Verify</button>{" "}
                <button type="button" className="btn secondary" onClick={() => lock(p)}>{p.locked ? "Unlock" : "Lock"}</button>{" "}
                <button type="button" className="btn secondary" onClick={() => restore.test(p.server_id, p.id).then(() => onChanged("Restore test queued: it restores into an isolated sandbox and cleans up afterwards.")).catch((e) => onChanged(errMsg(e)))}>Test restore</button>{" "}
                <button type="button" className="btn" onClick={() => setRestoring(p)}>Restore</button>
              </>}
            </td>
          </tr>
        ))}</tbody>
      </table></div>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={onChanged} />
      {restoring && <RestoreModal point={restoring} servers={servers} onClose={() => setRestoring(null)} onDone={onChanged} />}
    </>
  );
}
