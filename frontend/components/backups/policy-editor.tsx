"use client";

// Phase 7: create or edit a backup policy (what, where, when, how long).

import React, { useEffect, useState } from "react";
import { api, backup, BackupDestination, BackupPolicy, BackupPolicyInput, Server, ServerGroup } from "../../lib/api";
import { Modal, errMsg } from "../admin/admin-ui";

const KIND_LABELS: Record<string, string> = {
  filesystem: "Selected directories", full: "Full server", config: "System configuration",
  postgres: "PostgreSQL databases", mysql: "MySQL / MariaDB databases", docker_volumes: "Docker volumes",
};
const lines = (s: string) => s.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);

export function PolicyEditor({ policy, servers, groups, destinations, presetServer, onClose, onSaved }:
  { policy: BackupPolicy | null; servers: Server[]; groups: ServerGroup[]; destinations: BackupDestination[]; presetServer?: string; onClose: () => void; onSaved: (m: string) => void }) {
  const p = policy;
  const preset = p?.schedule?.startsWith("cron:") ? "cron" : p?.schedule || "daily";
  const [f, setF] = useState<BackupPolicyInput>({
    name: p?.name || "", description: p?.description || "", kind: p?.kind || "filesystem",
    server_ids: p?.server_ids || (presetServer ? [presetServer] : []), group_ids: p?.group_ids || [],
    destination_ids: p?.destination_ids || destinations.filter((d) => d.is_default).map((d) => d.id),
    include_paths: p?.include_paths || [], exclude_paths: p?.exclude_paths || [], targets: p?.targets || [],
    schedule: p?.schedule || "daily", schedule_time: p?.schedule_time || "02:00",
    timezone: p?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", window_minutes: p?.window_minutes || 0,
    max_concurrent: p?.max_concurrent || 2, max_retries: p?.max_retries ?? 2, retry_delay_minutes: p?.retry_delay_minutes || 15,
    bandwidth_kbps: p?.bandwidth_kbps || 0, priority: p?.priority || 5,
    keep_last: p?.keep_last ?? 3, keep_hourly: p?.keep_hourly || 0, keep_daily: p?.keep_daily ?? 7, keep_weekly: p?.keep_weekly ?? 4, keep_monthly: p?.keep_monthly ?? 6, keep_yearly: p?.keep_yearly || 0,
    verify_after: p?.verify_after ?? true, notify_on_failure: p?.notify_on_failure ?? true, enabled: p?.enabled ?? true,
  });
  const [sched, setSched] = useState(preset);
  const [cron, setCron] = useState(p?.schedule?.startsWith("cron:") ? p.schedule.slice(5) : "0 3 * * *");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rtDays, setRtDays] = useState(0);
  useEffect(() => {
    if (!p?.id) return;
    api<{ intervals: Record<string, number> }>("/backups/policies/restore-test-intervals").then((r) => setRtDays(r.intervals?.[p.id] || 0)).catch(() => {});
  }, [p?.id]);
  const up = (x: Partial<BackupPolicyInput>) => setF({ ...f, ...x });
  const toggle = (k: "server_ids" | "group_ids" | "destination_ids", id: string) =>
    up({ [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id] } as Partial<BackupPolicyInput>);
  const num = (k: keyof BackupPolicyInput, label: string, min = 0, max = 100000) => (
    <label className="fm-field">{label}<input className="input" type="number" min={min} max={max} value={f[k] as number} onChange={(e) => up({ [k]: Number(e.target.value) } as Partial<BackupPolicyInput>)} /></label>
  );
  const isDb = f.kind === "postgres" || f.kind === "mysql" || f.kind === "docker_volumes";

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const saved = await backup.savePolicy({ ...f, schedule: sched === "cron" ? `cron:${cron.trim()}` : sched }, p?.id);
      await api(`/backups/policies/${saved.id}/restore-test-interval`, { method: "PUT", body: JSON.stringify({ days: rtDays }) });
      onSaved(p ? "Policy updated." : "Backup policy created.");
      onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const box = (on: boolean, label: string, onChange: () => void, key: string) => (
    <label key={key} style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={on} onChange={onChange} /> {label}</label>
  );

  return (
    <Modal title={p ? `Edit ${p.name}` : "New backup policy"} onClose={onClose} wide actions={<>
      <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="btn" onClick={save} disabled={busy || !f.name.trim()}>{busy ? "Saving…" : "Save policy"}</button>
    </>}>
      <div className="fm-form" style={{ display: "grid", gap: 10 }}>
        {err && <p className="danger-text" style={{ fontSize: 13 }}>{err}</p>}
        <label className="fm-field">Name<input className="input" value={f.name} onChange={(e) => up({ name: e.target.value })} /></label>
        <label className="fm-field">Description<input className="input" value={f.description} onChange={(e) => up({ description: e.target.value })} /></label>
        <label className="fm-field">What to back up
          <select className="input" value={f.kind} onChange={(e) => up({ kind: e.target.value })}>
            {Object.entries(KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        {(f.kind === "filesystem" || f.kind === "config") && (
          <label className="fm-field">{f.kind === "config" ? "Extra paths (added to /etc, crontabs, …)" : "Paths to include (one per line)"}
            <textarea className="input mono" rows={3} value={f.include_paths.join("\n")} placeholder="/var/www&#10;/srv/app" onChange={(e) => up({ include_paths: lines(e.target.value) })} /></label>
        )}
        {(f.kind === "filesystem" || f.kind === "full" || f.kind === "config") && (
          <label className="fm-field">Exclude patterns (one per line)
            <textarea className="input mono" rows={2} value={f.exclude_paths.join("\n")} placeholder="*.log&#10;/var/www/cache" onChange={(e) => up({ exclude_paths: lines(e.target.value) })} /></label>
        )}
        {isDb && (
          <label className="fm-field">{f.kind === "docker_volumes" ? "Volume names" : "Database names"} (comma or line separated)
            <textarea className="input mono" rows={2} value={f.targets.join("\n")} onChange={(e) => up({ targets: lines(e.target.value) })} />
            {f.kind !== "docker_volumes" && <span className="muted" style={{ fontSize: 11 }}>Dumped in a single transaction and streamed into the encrypted backup — live data files are never copied.</span>}
          </label>
        )}

        <strong style={{ fontSize: 14 }}>Servers</strong>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {servers.map((s) => box(f.server_ids.includes(s.id), s.name, () => toggle("server_ids", s.id), s.id))}
          {groups.map((g) => box(f.group_ids.includes(g.id), `group: ${g.name}`, () => toggle("group_ids", g.id), g.id))}
        </div>

        <strong style={{ fontSize: 14 }}>Destinations</strong>
        {!destinations.length ? <p className="danger-text" style={{ fontSize: 13 }}>Add an off-server destination first.</p> : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            {destinations.map((d) => box(f.destination_ids.includes(d.id), `${d.name} (${d.kind})`, () => toggle("destination_ids", d.id), d.id))}
          </div>
        )}
        <span className="muted" style={{ fontSize: 11 }}>Each selected destination receives an independent copy.</span>

        <strong style={{ fontSize: 14 }}>Schedule</strong>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10 }}>
          <label className="fm-field">Frequency
            <select className="input" value={sched} onChange={(e) => setSched(e.target.value)}>
              {["manual", "hourly", "daily", "weekly", "monthly", "cron"].map((x) => <option key={x} value={x}>{x === "cron" ? "custom cron" : x === "manual" ? "manual only" : x}</option>)}
            </select>
          </label>
          {sched === "cron" ? <label className="fm-field">Cron (min hour dom mon dow)<input className="input mono" value={cron} onChange={(e) => setCron(e.target.value)} /></label>
            : sched !== "manual" && <label className="fm-field">{sched === "hourly" ? "Minute (HH:MM, minute used)" : "Time"}<input className="input" type="time" value={f.schedule_time} onChange={(e) => up({ schedule_time: e.target.value })} /></label>}
          <label className="fm-field">Timezone<input className="input" value={f.timezone} onChange={(e) => up({ timezone: e.target.value })} /></label>
          {num("window_minutes", "Backup window (min, 0 = any)", 0, 1440)}
          {num("max_concurrent", "Max concurrent", 1, 50)}
          {num("max_retries", "Retries", 0, 10)}
          {num("retry_delay_minutes", "Retry delay (min)", 1, 1440)}
          {num("bandwidth_kbps", "Upload limit (kbit/s, 0 = none)")}
          {num("priority", "Priority (1 = highest)", 1, 10)}
        </div>

        <strong style={{ fontSize: 14 }}>Automated restore testing</strong>
        <label className="fm-field">Test a restore every N days (0 = manual only)
          <input className="input" type="number" min={0} max={365} value={rtDays} onChange={(e) => setRtDays(Math.max(0, Math.min(365, Number(e.target.value) || 0)))} />
          <span className="muted" style={{ fontSize: 11 }}>Restores the newest recovery point into an isolated sandbox, verifies checksums and database dumps, then cleans up.</span>
        </label>

        <strong style={{ fontSize: 14 }}>Retention</strong>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(110px,1fr))", gap: 10 }}>
          {num("keep_last", "Keep latest")}{num("keep_hourly", "Hourly")}{num("keep_daily", "Daily")}{num("keep_weekly", "Weekly")}{num("keep_monthly", "Monthly")}{num("keep_yearly", "Yearly")}
        </div>
        <span className="muted" style={{ fontSize: 11 }}>Locked recovery points and the newest verified one are never deleted.</span>

        {box(f.verify_after, "Verify integrity after each backup (re-reads 5% of stored data)", () => up({ verify_after: !f.verify_after }), "v")}
        {box(f.notify_on_failure, "Notify on failure", () => up({ notify_on_failure: !f.notify_on_failure }), "n")}
        {box(f.enabled, "Enabled", () => up({ enabled: !f.enabled }), "e")}
      </div>
    </Modal>
  );
}
