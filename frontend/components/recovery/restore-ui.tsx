"use client";

// Phase 8: restore wizard (preflight -> explicit confirmation -> live progress),
// restore-test history and snapshot management.

import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Operation, RecoveryPoint, RestoreJob, RestoreTest, Server, ServerSnapshot, api, restore, snapshots } from "../../lib/api";
import { ConfirmDialog, ConfirmSpec, Modal, errMsg, pillFor } from "../admin/admin-ui";
import { fmtTime, serverName } from "../maintenance/maint-ui";
import { JobPill, fmtBytes } from "../backups/backup-ui";

const fmtDur = (s?: number) => (!s ? "—" : s < 120 ? `${s}s` : s < 7200 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

/** Polls one operation until it reaches a terminal state. */
function useOperation(serverId: string, opId: string | null) {
  const [op, setOp] = useState<Operation | null>(null);
  useEffect(() => {
    if (!opId) return;
    let alive = true;
    const load = () => api<Operation>(`/servers/${serverId}/operations/${opId}`).then((o) => alive && setOp(o)).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => { alive = false; clearInterval(t); };
  }, [serverId, opId]);
  return op;
}

const terminal = (s?: string) => !!s && ["succeeded", "failed", "timed_out", "cancelled"].includes(s);

export function RestoreModal({ point, servers, onClose, onDone }:
  { point: RecoveryPoint; servers: Server[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [target, setTarget] = useState(point.server_id);
  const [mode, setMode] = useState<"alternate" | "original">("alternate");
  const [targetPath, setTargetPath] = useState("");
  const [paths, setPaths] = useState("");
  const [targets, setTargets] = useState("");
  const [targetDb, setTargetDb] = useState("");
  const [preflightOp, setPreflightOp] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [job, setJob] = useState<RestoreJob | null>(null);
  const pre = useOperation(target, preflightOp);
  const isDb = ["postgres", "mysql"].includes(point.kind);
  const isVol = point.kind === "docker_volume";
  const list = (s: string) => s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
  const req = () => ({ target_server_id: target, mode, target_path: mode === "alternate" ? targetPath.trim() : "", paths: list(paths), targets: list(targets),
    target_database: targetDb.trim(), overwrite: mode === "original" });
  const preOk = pre?.status === "succeeded";
  const confirmWord = mode === "original" ? "OVERWRITE" : "RESTORE";

  // Poll the running job.
  useEffect(() => {
    if (!job || terminal(job.status) || job.status === "succeeded") return;
    const t = setInterval(() => restore.job(job.id).then((r) => setJob("job" in r ? r.job : r)).catch(() => {}), 3000);
    return () => clearInterval(t);
  }, [job]);

  const runPreflight = async () => {
    setErr(null); setBusy(true); setPreflightOp(null); setTyped("");
    try { const r = await restore.run(point.server_id, point.id, { ...req(), dry_run: true }); setPreflightOp(r.operation.id); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const start = async () => {
    setErr(null); setBusy(true);
    try { const r = await restore.run(point.server_id, point.id, req()); if (r.job) setJob(r.job); onDone("Restore started."); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const report = (pre?.result || {}) as Record<string, unknown>;
  const warnings = (report.warnings as string[]) || [];
  const affected = (report.affected_services as string[]) || [];
  const existing = (report.existing_files as number) ?? (report.overwrite_count as number);

  return (
    <Modal title="Restore recovery point" wide onClose={onClose} actions={<>
      <button type="button" className="btn secondary" onClick={onClose}>{job ? "Close" : "Cancel"}</button>
      {!job && <button type="button" className="btn secondary" disabled={busy} onClick={runPreflight}>Run preflight check</button>}
      {!job && <button type="button" className={`btn ${mode === "original" ? "danger" : ""}`} disabled={busy || !preOk || typed !== confirmWord} onClick={start}>Start restore</button>}
    </>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13 }}>
        <div className="muted">{point.kind} · {fmtBytes(point.size_bytes)} · {point.file_count} files · created {fmtTime(point.created_at)} · snapshot <span className="mono">{point.snapshot_id.slice(0, 10)}</span></div>
        {point.verification !== "restore_tested" && <div className="fm-banner" role="status"><AlertTriangle size={14} /> This recovery point has not passed a restore test yet ({point.verification}).</div>}
        {job ? (
          <div className="card">
            <div><JobPill status={job.status} /> {job.message}</div>
            {!terminal(job.status) && job.status !== "succeeded" && <progress max={100} value={job.progress} style={{ width: "100%" }} />}
            <div className="muted">{job.files_restored} files · {fmtBytes(job.bytes_restored)} restored to {job.target_path || "original paths"} on {serverName(servers, job.target_server_id)}</div>
            {job.error && <div className="danger-text">{job.error}</div>}
            {job.output && <pre className="mono" style={{ whiteSpace: "pre-wrap", maxHeight: 220, overflow: "auto", fontSize: 12 }}>{job.output}</pre>}
          </div>
        ) : <>
          <label>Target server
            <select className="input" value={target} onChange={(e) => { setTarget(e.target.value); setPreflightOp(null); }}>
              {servers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.id === point.server_id ? " (original)" : ""}</option>)}
            </select>
          </label>
          <fieldset style={{ border: 0, padding: 0, display: "flex", gap: 16, flexWrap: "wrap" }}>
            <label><input type="radio" checked={mode === "alternate"} onChange={() => { setMode("alternate"); setPreflightOp(null); }} /> Alternate location (safe, nothing is overwritten)</label>
            <label><input type="radio" checked={mode === "original"} onChange={() => { setMode("original"); setPreflightOp(null); }} /> Original location (overwrites live data)</label>
          </fieldset>
          {mode === "alternate" && <label>Restore into directory<input className="input mono" placeholder="/restore/<timestamp> (default)" value={targetPath} onChange={(e) => setTargetPath(e.target.value)} /></label>}
          {!isDb && !isVol && <label>Only these paths (one per line, empty = everything)<textarea className="input mono" rows={2} value={paths} onChange={(e) => setPaths(e.target.value)} /></label>}
          {(isDb || isVol) && <label>{isDb ? "Databases" : "Volumes"} (empty = all in the backup)<input className="input mono" value={targets} onChange={(e) => setTargets(e.target.value)} /></label>}
          {isDb && <label>Restore into database name (empty = original)<input className="input mono" value={targetDb} onChange={(e) => setTargetDb(e.target.value)} /></label>}

          {preflightOp && (
            <div className="card">
              <strong>Preflight</strong> <JobPill status={pre?.status || "running"} />
              {!terminal(pre?.status) && <div className="muted">Checking backup integrity, encryption key, disk space and target compatibility…</div>}
              {pre?.status && pre.status !== "succeeded" && terminal(pre.status) && <div className="danger-text">{pre.error || "Preflight failed. The restore cannot start."}</div>}
              {preOk && <div style={{ marginTop: 6 }}>
                <div>Repository and encryption key: <span className={pillFor("ok")}>verified</span></div>
                {report.free_bytes !== undefined && <div>Free space on target: {fmtBytes(report.free_bytes as number)} (needs {fmtBytes(point.size_bytes)})</div>}
                {existing !== undefined && <div>Existing files that would be replaced: <strong>{existing}</strong></div>}
                {affected.length > 0 && <div>Affected services: {affected.join(", ")}</div>}
                {warnings.map((w) => <div key={w} className="danger-text">{w}</div>)}
                {pre?.output_summary && <pre className="mono" style={{ whiteSpace: "pre-wrap", maxHeight: 160, overflow: "auto", fontSize: 12 }}>{pre.output_summary}</pre>}
              </div>}
            </div>
          )}
          {preOk && (
            <div className="card">
              {mode === "original"
                ? <p className="danger-text" style={{ marginTop: 0 }}>Files at their original paths on {serverName(servers, target)} will be overwritten. Changes made after {fmtTime(point.created_at)} will be lost. Take a snapshot or backup first if you may need to undo this.</p>
                : <p style={{ marginTop: 0 }}>Data is written to a separate directory; live data is not touched.</p>}
              <label>Type <strong className="mono">{confirmWord}</strong> to confirm<input className="input mono" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
            </div>
          )}
        </>}
        {err && <div className="danger-text">{err}</div>}
      </div>
    </Modal>
  );
}

export function RestoreJobsTable({ jobs, servers, onChanged, empty = "No restores yet." }:
  { jobs: RestoreJob[]; servers: Server[]; onChanged: (m: string) => void; empty?: string }) {
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  if (!jobs.length) return <p className="muted" style={{ fontSize: 13 }}>{empty}</p>;
  return <>
    <div className="table-wrap"><table className="table">
      <thead><tr><th>Created</th><th>From → to</th><th>Kind</th><th>Destination path</th><th>Status</th><th>Restored</th><th /></tr></thead>
      <tbody>{jobs.map((j) => {
        const active = j.status === "queued" || j.status === "running";
        return <tr key={j.id}>
          <td style={{ fontSize: 12 }}>{fmtTime(j.created_at)}<div className="muted" style={{ fontSize: 11 }}>by {j.requested_by}</div></td>
          <td>{serverName(servers, j.source_server_id)} → {serverName(servers, j.target_server_id)}</td>
          <td>{j.kind}</td>
          <td className="mono" style={{ fontSize: 12 }}>{j.mode === "original" ? <span className="danger-text">original paths</span> : j.target_path}</td>
          <td><JobPill status={j.status} />{active && <progress max={100} value={j.progress} style={{ width: 80, display: "block" }} />}{j.error && <div className="danger-text" style={{ fontSize: 11 }}>{j.error.slice(0, 160)}</div>}</td>
          <td style={{ fontSize: 12 }}>{j.files_restored} files · {fmtBytes(j.bytes_restored)}</td>
          <td>{active && <button type="button" className="btn danger" onClick={() => setConfirm({ title: "Cancel restore", confirmLabel: "Cancel restore", danger: true,
            body: "The restore stops where it is. Files already written stay in place, so the target may be partially restored.",
            run: async () => { await restore.cancel(j.id); return "Restore cancelled."; } })}>Cancel</button>}</td>
        </tr>;
      })}</tbody>
    </table></div>
    <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={onChanged} />
  </>;
}

export function RestoreTestSummary({ tests }: { tests: RestoreTest[] }) {
  const done = tests.filter((t) => t.status === "passed" || t.status === "failed");
  const passed = done.filter((t) => t.status === "passed").length;
  const last = done[0];
  const cards: [string, React.ReactNode][] = [
    ["Last restore test", last ? <span style={{ fontSize: 13 }}>{fmtTime(last.finished_at || last.created_at)} <span className={pillFor(last.status === "passed" ? "ok" : "bad")}>{last.status}</span></span> : "—"],
    ["Success rate", done.length ? `${Math.round((passed * 100) / done.length)}%` : "—"],
    ["Failed tests", done.length - passed],
    ["Avg. time", fmtDur(done.length ? Math.round(done.reduce((a, t) => a + t.duration_seconds, 0) / done.length) : 0)],
  ];
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 12 }}>
    {cards.map(([l, v]) => <div key={l} className="card"><div className="muted" style={{ fontSize: 12 }}>{l}</div><div style={{ fontSize: 22, fontWeight: 600 }}>{v}</div></div>)}
  </div>;
}

export function RestoreTestsTable({ tests, servers, empty = "No restore tests yet." }: { tests: RestoreTest[]; servers: Server[]; empty?: string }) {
  const [open, setOpen] = useState<RestoreTest | null>(null);
  if (!tests.length) return <p className="muted" style={{ fontSize: 13 }}>{empty}</p>;
  return <>
    <div className="table-wrap"><table className="table">
      <thead><tr><th>When</th><th>Server</th><th>Kind</th><th>Result</th><th>Verified</th><th>DB check</th><th>Time</th><th>Backup age</th><th /></tr></thead>
      <tbody>{tests.map((t) => <tr key={t.id}>
        <td style={{ fontSize: 12 }}>{fmtTime(t.created_at)}<div className="muted" style={{ fontSize: 11 }}>{t.trigger}</div></td>
        <td>{serverName(servers, t.server_id)}</td>
        <td>{t.kind}</td>
        <td><span className={pillFor(t.status === "passed" ? "ok" : t.status === "failed" ? "bad" : "warn")}>{t.status}</span>{t.error && <div className="danger-text" style={{ fontSize: 11 }}>{t.error.slice(0, 120)}</div>}</td>
        <td style={{ fontSize: 12 }}>{t.integrity_ok ? "integrity ok · " : ""}{t.files_verified} files · {fmtBytes(t.bytes_verified)}</td>
        <td>{t.db_consistent === undefined || t.db_consistent === null ? <span className="muted">n/a</span> : t.db_consistent ? <span className={pillFor("ok")}>consistent</span> : <span className={pillFor("bad")}>failed</span>}</td>
        <td>{fmtDur(t.duration_seconds)}</td>
        <td>{fmtDur(t.backup_age_seconds)}</td>
        <td><button type="button" className="btn secondary" onClick={() => setOpen(t)}>Details</button></td>
      </tr>)}</tbody>
    </table></div>
    {open && <Modal title="Restore test details" wide onClose={() => setOpen(null)} actions={<button type="button" className="btn secondary" onClick={() => setOpen(null)}>Close</button>}>
      <pre className="mono" style={{ whiteSpace: "pre-wrap", maxHeight: 420, overflow: "auto", fontSize: 12 }}>{JSON.stringify(open.details, null, 2)}</pre>
    </Modal>}
  </>;
}

const SNAP_KINDS: Record<string, string> = { filesystem: "Local filesystem", vm: "Virtual machine", cloud: "Cloud provider disk" };

export function SnapshotManager({ serverId, onChanged }: { serverId: string; onChanged: (m: string) => void }) {
  const [list, setList] = useState<ServerSnapshot[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [form, setForm] = useState({ kind: "filesystem", provider: "zfs", volume: "", name: "", description: "" });
  const load = React.useCallback(() => snapshots.list(serverId).then((r) => { setList(r.snapshots || []); setErr(null); }).catch((e) => setErr(errMsg(e))), [serverId]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  const done = (m: string) => { onChanged(m); load(); };
  const create = () => snapshots.create(serverId, form).then(() => { setCreating(false); done("Snapshot queued on the server's agent."); }).catch((e) => setErr(errMsg(e)));

  return <div className="card" style={{ marginBottom: 12 }}>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <h2 style={{ fontSize: 16, margin: 0 }}>Snapshots</h2>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn secondary" onClick={() => snapshots.discover(serverId).then(() => done("Looking for existing snapshots on the server…")).catch((e) => setErr(errMsg(e)))}>Discover</button>
        <button type="button" className="btn" onClick={() => setCreating(true)}>Create snapshot</button>
      </div>
    </div>
    <p className="muted" style={{ fontSize: 12 }}>Snapshots live on the same disk or provider as the server. They are fast rollback points, <strong>not</strong> independent off-site backups.</p>
    {err && <div className="danger-text" style={{ fontSize: 13 }}>{err}</div>}
    {!list.length ? <p className="muted" style={{ fontSize: 13 }}>No snapshots recorded for this server.</p> : (
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Name</th><th>Type</th><th>Volume</th><th>Size</th><th>Status</th><th>Created</th><th /></tr></thead>
        <tbody>{list.map((s) => <tr key={s.id}>
          <td>{s.name}<div className="muted" style={{ fontSize: 11 }}>{s.description}</div></td>
          <td>{SNAP_KINDS[s.kind] || s.kind}<div className="muted" style={{ fontSize: 11 }}>{s.provider}</div></td>
          <td className="mono" style={{ fontSize: 12 }}>{s.volume}</td>
          <td>{s.size_bytes ? fmtBytes(s.size_bytes) : "—"}</td>
          <td><span className={pillFor(s.status === "available" ? "ok" : s.status === "failed" ? "bad" : "warn")}>{s.status}</span>{s.error && <div className="danger-text" style={{ fontSize: 11 }}>{s.error.slice(0, 120)}</div>}</td>
          <td style={{ fontSize: 12 }}>{fmtTime(s.created_at)}{s.expires_at && <div className="muted" style={{ fontSize: 11 }}>expires {fmtTime(s.expires_at)}</div>}</td>
          <td style={{ whiteSpace: "nowrap" }}>
            {s.status === "available" && <button type="button" className="btn danger" onClick={() => setConfirm({ title: `Roll back to ${s.name}`, confirmLabel: "Roll back", danger: true, typeToConfirm: s.name,
              body: `${s.volume} returns to its state at ${fmtTime(s.created_at)}. Everything written since then is lost, and newer snapshots of this volume may be destroyed.`,
              run: async () => { await snapshots.rollback(serverId, s.id); return "Rollback queued."; } })}>Roll back</button>}{" "}
            {(s.status === "available" || s.status === "failed") && <button type="button" className="btn secondary" onClick={() => setConfirm({ title: "Delete snapshot", confirmLabel: "Delete", danger: true,
              body: `Snapshot ${s.name} is removed permanently.`, run: async () => { await snapshots.remove(serverId, s.id); return "Snapshot deletion queued."; } })}>Delete</button>}
          </td>
        </tr>)}</tbody>
      </table></div>
    )}
    {creating && <Modal title="Create snapshot" onClose={() => setCreating(false)} actions={<>
      <button type="button" className="btn secondary" onClick={() => setCreating(false)}>Cancel</button>
      <button type="button" className="btn" disabled={!form.volume.trim() || !form.name.trim()} onClick={create}>Create</button>
    </>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
        <label>Provider<select className="input" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
          <option value="zfs">ZFS dataset</option><option value="lvm">LVM logical volume</option><option value="btrfs">Btrfs subvolume</option>
        </select></label>
        <label>Volume<input className="input mono" placeholder={form.provider === "zfs" ? "tank/data" : form.provider === "lvm" ? "vg0/root" : "/srv/data"} value={form.volume} onChange={(e) => setForm({ ...form, volume: e.target.value })} /></label>
        <label>Name<input className="input mono" placeholder="pre-upgrade-2026-11-05" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label>Description<input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>VM and cloud-provider snapshots need a provider integration that is not configured yet.</p>
      </div>
    </Modal>}
    <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={done} />
  </div>;
}
