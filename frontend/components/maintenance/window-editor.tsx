"use client";

// Phase 6: create / edit a maintenance window with step builder and preview.

import React, { useEffect, useState } from "react";
import { maint, MaintKind, MaintStep, MaintenanceWindow, Server, ServerGroup, WindowInput } from "../../lib/api";
import { Modal, errMsg } from "../admin/admin-ui";
import { fmtTime } from "./maint-ui";

const pad = (n: number) => String(n).padStart(2, "0");
function localInput(iso: string | undefined, tz: string, fallbackHours: number) {
  const d = iso ? new Date(iso) : new Date(Date.now() + fallbackHours * 3600_000);
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  } catch {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}
const browserTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };

function fromWindow(w: MaintenanceWindow | null, presetServer?: string): WindowInput {
  const tz = w?.timezone || browserTz();
  return {
    title: w?.title || "", description: w?.description || "", procedure: w?.procedure || "", timezone: tz,
    start: localInput(w?.starts_at, tz, 24), end: localInput(w?.ends_at, tz, 25), recurrence: w?.recurrence || "none",
    until: w?.recurrence_until ? localInput(w.recurrence_until, tz, 0) : "",
    server_ids: w?.server_ids || (presetServer ? [presetServer] : []), group_ids: w?.group_ids || [], responsible: w?.responsible || [],
    steps: w?.steps?.length ? w.steps : [{ kind: "health_check" }], suppress_alerts: w ? w.suppress_alerts : true, notify_before_minutes: w?.notify_before_minutes ?? 60,
  };
}

function StepFields({ step, set }: { step: MaintStep; set: (s: MaintStep) => void }) {
  const f = (k: keyof MaintStep, label: string, ph = "") => (
    <label className="fm-field">{label}<input className="input" value={(step[k] as string) || ""} placeholder={ph} onChange={(e) => set({ ...step, [k]: e.target.value })} /></label>
  );
  switch (step.kind) {
    case "service_restart": return f("unit", "Service", "nginx.service");
    case "docker_update": return <>{f("image", "Image", "nginx:latest")}{f("container", "Restart container (optional)", "web")}</>;
    case "os_updates": return (
      <label className="fm-field">Packages (blank = all)
        <input className="input" value={(step.packages || []).join(" ")} placeholder="openssl curl" onChange={(e) => set({ ...step, packages: e.target.value.split(/[\s,]+/).filter(Boolean) })} />
      </label>);
    case "disk_cleanup": return <>
      <label className="fm-field">Keep journal days<input className="input" type="number" min={1} max={365} value={step.journal_days || 14} onChange={(e) => set({ ...step, journal_days: Number(e.target.value) })} /></label>
      <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={!!step.docker_prune} onChange={(e) => set({ ...step, docker_prune: e.target.checked })} /> Prune unused Docker data</label>
    </>;
    case "custom": return <>
      {f("operation", "Operation type", "service.action")}
      <label className="fm-field">Parameters (JSON)
        <textarea className="input mono" rows={3} defaultValue={step.params ? JSON.stringify(step.params) : "{}"}
          onBlur={(e) => { try { set({ ...step, params: JSON.parse(e.target.value || "{}") }); } catch { /* keep previous */ } }} />
      </label>
    </>;
    default: return null;
  }
}

export function WindowEditor({ window: w, servers, groups, presetServer, onClose, onSaved }:
  { window: MaintenanceWindow | null; servers: Server[]; groups: ServerGroup[]; presetServer?: string; onClose: () => void; onSaved: (msg: string) => void }) {
  const [form, setForm] = useState<WindowInput>(() => fromWindow(w, presetServer));
  const [kinds, setKinds] = useState<MaintKind[]>([]);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof maint.preview>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDestructive, setConfirmDestructive] = useState(false);
  useEffect(() => { maint.kinds().then((k) => setKinds(k.kinds)).catch(() => {}); }, []);
  const up = (p: Partial<WindowInput>) => { setForm((f) => ({ ...f, ...p })); setPreview(null); };
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const setStep = (i: number, s: MaintStep) => up({ steps: form.steps.map((x, k) => (k === i ? s : x)) });

  const doPreview = async () => {
    setError(null);
    try { setPreview(await maint.preview(form)); } catch (e) { setError(errMsg(e)); }
  };
  const save = async () => {
    setBusy(true); setError(null);
    try {
      await maint.save({ ...form, confirm: confirmDestructive }, w?.id);
      onSaved(w ? "Maintenance window updated" : "Maintenance window scheduled");
      onClose();
    } catch (e) {
      const m = errMsg(e);
      setError(m.includes("destructive") ? "This plan includes destructive steps. Tick the confirmation box below, then save again." : m);
    } finally { setBusy(false); }
  };

  return (
    <Modal title={w ? "Edit maintenance window" : "Schedule maintenance"} onClose={busy ? () => {} : onClose} wide actions={<>
      <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className="btn secondary" onClick={doPreview} disabled={busy}>Preview</button>
      <button type="button" className="btn" onClick={save} disabled={busy || !form.title.trim()}>{busy ? "Saving…" : "Save"}</button>
    </>}>
      <div className="fm-form">
        <label className="fm-field">Title<input className="input" value={form.title} maxLength={200} onChange={(e) => up({ title: e.target.value })} /></label>
        <label className="fm-field">Description<textarea className="input" rows={2} value={form.description} onChange={(e) => up({ description: e.target.value })} /></label>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10 }}>
          <label className="fm-field">Starts<input className="input" type="datetime-local" value={form.start} onChange={(e) => up({ start: e.target.value })} /></label>
          <label className="fm-field">Ends<input className="input" type="datetime-local" value={form.end} onChange={(e) => up({ end: e.target.value })} /></label>
          <label className="fm-field">Timezone<input className="input" value={form.timezone} placeholder="Africa/Kampala" onChange={(e) => up({ timezone: e.target.value })} /></label>
          <label className="fm-field">Repeats
            <select className="input" value={form.recurrence} onChange={(e) => up({ recurrence: e.target.value })}>
              <option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
            </select>
          </label>
          {form.recurrence !== "none" && <label className="fm-field">Repeat until (optional)<input className="input" type="datetime-local" value={form.until} onChange={(e) => up({ until: e.target.value })} /></label>}
          <label className="fm-field">Remind before (minutes)<input className="input" type="number" min={0} max={10080} value={form.notify_before_minutes} onChange={(e) => up({ notify_before_minutes: Number(e.target.value) })} /></label>
        </div>

        <div>
          <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Servers</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {servers.map((s) => (
              <label key={s.id} className="fm-sort" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input type="checkbox" checked={form.server_ids.includes(s.id)} onChange={() => up({ server_ids: toggle(form.server_ids, s.id) })} />{s.name}
              </label>
            ))}
            {!servers.length && <span className="muted" style={{ fontSize: 13 }}>No servers registered.</span>}
          </div>
        </div>
        {groups.length > 0 && <div>
          <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Server groups</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {groups.map((g) => (
              <label key={g.id} className="fm-sort" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input type="checkbox" checked={form.group_ids.includes(g.id)} onChange={() => up({ group_ids: toggle(form.group_ids, g.id) })} />{g.name} ({g.server_ids.length})
              </label>
            ))}
          </div>
        </div>}

        <label className="fm-field">Responsible administrators (comma separated)
          <input className="input" value={form.responsible.join(", ")} placeholder="alice@example.com, bob"
            onChange={(e) => up({ responsible: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
        </label>

        <div>
          <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Steps (run in order on each server; a failure skips that server&apos;s remaining steps)</div>
          {form.steps.map((s, i) => (
            <div key={i} className="card" style={{ padding: 10, marginBottom: 8, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <strong style={{ fontSize: 13 }}>{i + 1}.</strong>
                <select className="input" value={s.kind} onChange={(e) => setStep(i, { kind: e.target.value })} style={{ flex: 1 }}>
                  {kinds.map((k) => <option key={k.kind} value={k.kind} disabled={!k.available}>{k.title}{k.available ? "" : ` — ${k.reason}`}</option>)}
                  {!kinds.length && <option value={s.kind}>{s.kind}</option>}
                </select>
                <button type="button" className="btn secondary" disabled={i === 0} onClick={() => { const a = [...form.steps]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; up({ steps: a }); }}>↑</button>
                <button type="button" className="btn secondary" onClick={() => up({ steps: form.steps.filter((_, k) => k !== i) })}>Remove</button>
              </div>
              <div className="muted" style={{ fontSize: 12 }}>{kinds.find((k) => k.kind === s.kind)?.description}</div>
              <StepFields step={s} set={(x) => setStep(i, x)} />
            </div>
          ))}
          <button type="button" className="btn secondary" disabled={form.steps.length >= 20} onClick={() => up({ steps: [...form.steps, { kind: "health_check" }] })}>+ Add step</button>
        </div>

        <label className="fm-field">Procedure / runbook notes<textarea className="input" rows={3} value={form.procedure} onChange={(e) => up({ procedure: e.target.value })} /></label>
        <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={form.suppress_alerts} onChange={(e) => up({ suppress_alerts: e.target.checked })} /> Suppress expected alerts during the window (telemetry is still collected)
        </label>
        <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={confirmDestructive} onChange={(e) => setConfirmDestructive(e.target.checked)} /> I understand this plan may reboot servers, change packages or delete data
        </label>

        {preview && (
          <div className="card" style={{ padding: 10, fontSize: 13 }}>
            <strong>Preview</strong>
            <div className="muted">{preview.targets.length} server(s) · {preview.actions.length} action(s) per server</div>
            <ul style={{ margin: "6px 0", paddingLeft: 18 }}>{preview.actions.map((a, i) => <li key={i}>{a.label} <span className="muted mono">{a.type}</span></li>)}</ul>
            <div className="muted">Next occurrences:</div>
            <ul style={{ margin: "6px 0", paddingLeft: 18 }}>{preview.occurrences.map((o) => <li key={o.start}>{fmtTime(o.start)} → {fmtTime(o.end)}</li>)}</ul>
          </div>
        )}
        {error && <p className="danger-text" style={{ fontSize: 13 }}>{error}</p>}
      </div>
    </Modal>
  );
}

export function GroupEditor({ group, servers, onClose, onSaved }: { group: ServerGroup | null; servers: Server[]; onClose: () => void; onSaved: (m: string) => void }) {
  const [name, setName] = useState(group?.name || "");
  const [description, setDescription] = useState(group?.description || "");
  const [ids, setIds] = useState<string[]>(group?.server_ids || []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setError(null);
    try { await maint.saveGroup({ name, description, server_ids: ids }, group?.id); onSaved("Group saved"); onClose(); }
    catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={group ? "Edit server group" : "New server group"} onClose={onClose} actions={<>
      <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="btn" onClick={save} disabled={busy || !name.trim()}>Save</button>
    </>}>
      <div className="fm-form">
        <label className="fm-field">Name<input className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></label>
        <label className="fm-field">Description<input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {servers.map((s) => (
            <label key={s.id} className="fm-sort" style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={ids.includes(s.id)} onChange={() => setIds(ids.includes(s.id) ? ids.filter((x) => x !== s.id) : [...ids, s.id])} />{s.name}
            </label>
          ))}
        </div>
        {error && <p className="danger-text" style={{ fontSize: 13 }}>{error}</p>}
      </div>
    </Modal>
  );
}
