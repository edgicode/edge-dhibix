"use client";

// Phase 8: disaster recovery hub, recovery plans, drills/incidents and
// emergency procedures (including agent-independent recovery).

import React, { useState } from "react";
import { Plus } from "lucide-react";
import { Shell } from "../../../../components/shell";
import { api, dr, maint, PlanContact, PlanStep, RecoveryPlan, RecoveryRun, Server, ServerGroup } from "../../../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, Modal, NoticeBanner, RefreshButton, Tabs, errMsg, pillFor, useAgentData } from "../../../../components/admin/admin-ui";
import { fmtTime, serverName } from "../../../../components/maintenance/maint-ui";

type Tab = "hub" | "plans" | "runs" | "emergency";
const TIERS: Record<string, string> = { tier1: "Tier 1 · mission critical", tier2: "Tier 2 · business critical", tier3: "Tier 3 · standard", unassigned: "No plan" };
const ageText = (s?: number) => (s === undefined ? "never" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`);

const TEMPLATES: { name: string; steps: string[] }[] = [
  { name: "Mail infrastructure", steps: ["Provision replacement server", "Configure networking and firewall", "Restore mail-server configuration", "Restore mail data",
    "Restore database dependencies where applicable", "Verify DNS and mail routing", "Start Postfix and Dovecot", "Run inbound and outbound mail tests", "Confirm service health", "Mark recovery complete"] },
  { name: "Database server", steps: ["Provision replacement server or volume", "Install matching database engine version", "Restore latest database recovery point into a new database",
    "Run consistency checks", "Point applications at the restored database", "Verify application health", "Mark recovery complete"] },
  { name: "Web / application server", steps: ["Provision replacement server", "Install the agent and enroll the server", "Restore application and configuration files",
    "Restore Docker volumes", "Start services", "Switch DNS or load balancer", "Run smoke tests", "Mark recovery complete"] },
];

const EMERGENCY: { title: string; steps: string[] }[] = [
  { title: "Agent unavailable", steps: ["Check the server's status and last heartbeat on the Servers page.", "Connect with SSH (Terminal page falls back to SSH when the agent is down).",
    "Run: systemctl status edgicode-agent ; journalctl -u edgicode-agent -n 200", "Restart: systemctl restart edgicode-agent", "If the token was revoked, re-enroll the agent from the server's Agent settings."] },
  { title: "SSH unavailable", steps: ["Use the provider's web/serial console.", "Check sshd: systemctl status ssh ; ss -tlnp | grep :22", "Check firewall rules (ufw status / nft list ruleset) and fail2ban bans.",
    "If the agent is still online, use the Security and Services pages to repair sshd."] },
  { title: "Disk failure", steps: ["Stop writes: put the server into maintenance.", "Check SMART and kernel logs: smartctl -a /dev/sdX ; dmesg | tail", "Attach a new disk or provision a replacement server.",
    "Restore the latest verified recovery point to the new disk (Restore → different server or alternate directory)."] },
  { title: "Filesystem corruption", steps: ["Boot into rescue mode from the provider console.", "Run fsck on the unmounted filesystem.", "If a local snapshot exists, roll back to it; otherwise restore files from a backup."] },
  { title: "Database corruption", steps: ["Stop the application writing to the database.", "Restore the last recovery point into a new database name (Restore → database name).",
    "Run consistency checks, then swap the application to the restored database."] },
  { title: "Accidental deletion", steps: ["Find the latest recovery point taken before the deletion.", "Restore only the affected paths to an alternate directory.", "Compare, then copy files back into place."] },
  { title: "Failed OS upgrade", steps: ["Roll back the pre-upgrade snapshot if one was taken (maintenance creates one when configured).", "Otherwise boot the previous kernel from GRUB, or restore a full backup to a fresh server."] },
  { title: "Server compromise", steps: ["Isolate: block network access at the provider firewall. Do NOT restore onto the compromised server.",
    "Rotate all credentials the server had (agent token, SSH keys, database passwords, backup destination keys).", "Provision a clean server and restore from a recovery point taken before the compromise.", "Review the Activity log for the attacker's actions."] },
  { title: "Complete server loss", steps: ["Provision a replacement server and enroll the agent.", "Run the server's recovery plan (Plans tab) as an incident.", "Restore each recovery point to the new server using cross-server restore."] },
];

export default function DisasterRecoveryPage() {
  const [tab, setTab] = useState<Tab>("hub");
  const [notice, setNotice] = useState<string | null>(null);
  const [edit, setEdit] = useState<RecoveryPlan | "new" | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const d = useAgentData(async () => {
    const [hub, plans, servers, groups] = await Promise.all([dr.hub(), dr.plans(), api<Server[]>("/servers").catch(() => [] as Server[]),
      maint.groups().catch(() => ({ groups: [] as ServerGroup[] }))]);
    return { hub, plans: plans.plans || [], runs: plans.runs || [], servers: servers || [], groups: groups.groups || [] };
  }, [], 15000);
  const x = d.data;
  const done = (m: string) => { setNotice(m); d.reload(); };
  const start = (p: RecoveryPlan, kind: "drill" | "incident") => dr.startRun(p.id, kind).then((r) => { setRunId(r.id); done(kind === "drill" ? "Drill started." : "Incident recovery started."); }).catch((e) => setNotice(errMsg(e)));
  const h = x?.hub;

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>Disaster recovery</h1>
            <p className="muted" style={{ margin: 0 }}>Recovery objectives, plans, drills and emergency procedures for all servers.</p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <RefreshButton loading={d.loading} onClick={d.reload} />
            <button type="button" className="btn touch" onClick={() => { setTab("plans"); setEdit("new"); }}><Plus size={13} /> New plan</button>
          </div>
        </div>
        <ErrorBanner message={d.error} />
        <NoticeBanner message={notice} onClose={() => setNotice(null)} />
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: "hub", label: "Overview" }, { key: "plans", label: `Plans (${x?.plans.length ?? 0})` },
          { key: "runs", label: "History" }, { key: "emergency", label: "Emergency procedures" }]} />

        {tab === "hub" && <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10, margin: "12px 0" }}>
            {([["RPO compliance", h ? `${Math.round(h.rpo_compliance_pct)}%` : "—", `${h?.rpo_compliant ?? 0}/${h?.server_count ?? 0} servers`],
              ["Restore tests (30d)", h?.restore_tests_30d ?? 0, `${h?.restore_passed_30d ?? 0} passed`],
              ["Unverified recovery points", h?.unverified_points ?? 0, "not integrity or restore tested"],
              ["Active drills / incidents", `${h?.active_drills ?? 0} / ${h?.active_incidents ?? 0}`, ""],
              ["Recovery plans", h?.plans ?? 0, ""]] as [string, React.ReactNode, string][]).map(([l, v, sub]) =>
              <div key={l} className="card"><div className="muted" style={{ fontSize: 12 }}>{l}</div><div style={{ fontSize: 22, fontWeight: 600 }}>{v}</div><div className="muted" style={{ fontSize: 11 }}>{sub}</div></div>)}
          </div>
          <div className="card">
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Servers by recovery point objective</h2>
            <p className="muted" style={{ fontSize: 12 }}>Servers without a plan use a 24 h default RPO.</p>
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Server</th><th>Tier</th><th>RPO</th><th>Last backup</th><th>Verification</th><th>Last restore test</th></tr></thead>
              <tbody>{(h?.servers || []).map((s) => <tr key={s.server_id}>
                <td>{s.name}</td>
                <td>{TIERS[s.tier] || s.tier}</td>
                <td>{s.rpo_minutes} min</td>
                <td><span className={pillFor(s.compliant ? "ok" : "bad")}>{s.compliant ? "within RPO" : "RPO breached"}</span> <span style={{ fontSize: 12 }}>{ageText(s.age_seconds)}</span></td>
                <td>{s.verification || "—"}</td>
                <td style={{ fontSize: 12 }}>{s.last_restore_test_at ? <>{fmtTime(s.last_restore_test_at)} <span className={pillFor(s.last_restore_test_passed ? "ok" : "bad")}>{s.last_restore_test_passed ? "passed" : "failed"}</span></> : <span className="muted">never</span>}</td>
              </tr>)}</tbody>
            </table></div>
          </div>
        </>}

        {tab === "plans" && <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
          {!x?.plans.length && <p className="muted">No recovery plans yet. Create one from a template.</p>}
          {[...(x?.plans || [])].sort((a, b) => a.priority - b.priority).map((p) => <div key={p.id} className="card">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div>
                <strong>{p.name}</strong> <span className={pillFor(p.tier === "tier1" ? "bad" : p.tier === "tier2" ? "warn" : "idle")}>{TIERS[p.tier]}</span>
                <div className="muted" style={{ fontSize: 12 }}>RPO {p.rpo_minutes} min · RTO {p.rto_minutes} min · priority {p.priority} · {(p.steps || []).length} steps
                  {p.server_ids.length > 0 && <> · {p.server_ids.map((id) => serverName(x!.servers, id)).join(", ")}</>}
                  {p.group_ids.length > 0 && <> · groups: {p.group_ids.map((g) => x!.groups.find((y) => y.id === g)?.name || g.slice(0, 8)).join(", ")}</>}
                  {p.depends_on.length > 0 && <> · after {p.depends_on.map((id) => x!.plans.find((y) => y.id === id)?.name || "?").join(", ")}</>}
                </div>
                {p.description && <div style={{ fontSize: 13 }}>{p.description}</div>}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="btn secondary" onClick={() => start(p, "drill")}>Start drill</button>
                <button type="button" className="btn danger" onClick={() => setConfirm({ title: "Start incident recovery", confirmLabel: "Start incident", danger: true,
                  body: `This records a real incident for ${p.name} and starts its runbook.`, run: async () => { const r = await dr.startRun(p.id, "incident"); setRunId(r.id); return "Incident recovery started."; } })}>Incident</button>
                <button type="button" className="btn secondary" onClick={() => setEdit(p)}>Edit</button>
                <button type="button" className="btn secondary" onClick={() => setConfirm({ title: "Delete plan", confirmLabel: "Delete", danger: true, body: `Delete ${p.name}? Its run history is kept.`,
                  run: async () => { await dr.removePlan(p.id); return "Plan deleted."; } })}>Delete</button>
              </div>
            </div>
            {(p.contacts || []).length > 0 && <div style={{ fontSize: 12, marginTop: 6 }}>Emergency contacts: {p.contacts.map((c) => `${c.name} (${c.role}${c.phone ? ", " + c.phone : ""}${c.email ? ", " + c.email : ""})`).join(" · ")}</div>}
          </div>)}
        </div>}

        {tab === "runs" && <div className="card" style={{ marginTop: 12 }}>
          {!x?.runs.length ? <p className="muted">No drills or incidents recorded.</p> : <div className="table-wrap"><table className="table">
            <thead><tr><th>Started</th><th>Plan</th><th>Type</th><th>Status</th><th>Progress</th><th>Elapsed / RTO</th><th /></tr></thead>
            <tbody>{x.runs.map((r) => {
              const steps = r.steps || [];
              const mins = Math.round(((r.finished_at ? new Date(r.finished_at).getTime() : Date.now()) - new Date(r.started_at).getTime()) / 60000);
              return <tr key={r.id}>
                <td style={{ fontSize: 12 }}>{fmtTime(r.started_at)}<div className="muted" style={{ fontSize: 11 }}>by {r.started_by}</div></td>
                <td>{x.plans.find((p) => p.id === r.plan_id)?.name || "deleted plan"}</td>
                <td>{r.kind}</td>
                <td><span className={pillFor(r.status === "passed" ? "ok" : r.status === "running" ? "warn" : r.status === "failed" ? "bad" : "idle")}>{r.status}</span></td>
                <td>{steps.filter((s) => s.done).length}/{steps.length}</td>
                <td className={r.rto_minutes && mins > r.rto_minutes ? "danger-text" : ""}>{mins} / {r.rto_minutes || "—"} min</td>
                <td><button type="button" className="btn secondary" onClick={() => setRunId(r.id)}>Open</button></td>
              </tr>;
            })}</tbody>
          </table></div>}
        </div>}

        {tab === "emergency" && <div style={{ marginTop: 12 }}>
          <div className="card" style={{ marginBottom: 12 }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Emergency recovery without the agent</h2>
            <p style={{ fontSize: 13 }}>Backups are ordinary encrypted restic repositories at your off-server destination, so they can be restored on any machine even if this platform or the original server is gone:</p>
            <pre className="mono" style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{`# On any Linux machine with restic installed
export RESTIC_REPOSITORY="<destination repository URL>/<server id>"
export RESTIC_PASSWORD="<repository password>"
# plus the destination credentials, e.g. AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY
restic snapshots
restic restore <snapshot id> --target /restore`}</pre>
            <p className="danger-text" style={{ fontSize: 12 }}>Repository passwords are encrypted with the platform's backup encryption key. Keep an offline copy of that key and of each destination's credentials; without them the backups cannot be decrypted.</p>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 12 }}>
            {EMERGENCY.map((e) => <div key={e.title} className="card"><strong>{e.title}</strong><ol style={{ fontSize: 13, paddingLeft: 18, marginBottom: 0 }}>{e.steps.map((s) => <li key={s}>{s}</li>)}</ol></div>)}
          </div>
        </div>}

        {edit && x && <PlanEditor plan={edit === "new" ? null : edit} plans={x.plans} servers={x.servers} groups={x.groups} onClose={() => setEdit(null)} onSaved={(m) => { setEdit(null); done(m); }} />}
        {runId && <RunPanel id={runId} onClose={() => { setRunId(null); d.reload(); }} />}
        <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={done} />
      </main>
    </Shell>
  );
}

function PlanEditor({ plan, plans, servers, groups, onClose, onSaved }:
  { plan: RecoveryPlan | null; plans: RecoveryPlan[]; servers: Server[]; groups: ServerGroup[]; onClose: () => void; onSaved: (m: string) => void }) {
  const [p, setP] = useState<Partial<RecoveryPlan>>(plan ?? { name: "", description: "", tier: "tier2", rpo_minutes: 1440, rto_minutes: 240, priority: 100,
    server_ids: [], group_ids: [], depends_on: [], steps: [], contacts: [], notes: "" });
  const [err, setErr] = useState<string | null>(null);
  const steps = p.steps || [];
  const contacts = p.contacts || [];
  const set = <K extends keyof RecoveryPlan>(k: K, v: RecoveryPlan[K]) => setP({ ...p, [k]: v });
  const toggle = (k: "server_ids" | "group_ids" | "depends_on", id: string) => {
    const cur = (p[k] as string[]) || [];
    set(k, cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  };
  const setStep = (i: number, s: Partial<PlanStep>) => set("steps", steps.map((x, j) => (j === i ? { ...x, ...s } : x)));
  const moveStep = (i: number, dlt: number) => { const a = [...steps]; const [s] = a.splice(i, 1); a.splice(i + dlt, 0, s); set("steps", a); };
  const setContact = (i: number, c: Partial<PlanContact>) => set("contacts", contacts.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const save = () => dr.savePlan({ ...p, steps: steps.filter((s) => s.title.trim()), contacts: contacts.filter((c) => c.name.trim()) }, plan?.id)
    .then(() => onSaved(plan ? "Plan saved." : "Plan created.")).catch((e) => setErr(errMsg(e)));

  return (
    <Modal title={plan ? `Edit ${plan.name}` : "New recovery plan"} wide onClose={onClose} actions={<>
      <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="btn" disabled={!p.name?.trim()} onClick={save}>Save</button>
    </>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13 }}>
        {!plan && <div>Start from a template: {TEMPLATES.map((t) => <button key={t.name} type="button" className="btn secondary" style={{ marginRight: 6 }}
          onClick={() => setP({ ...p, name: p.name || `${t.name} recovery`, steps: t.steps.map((s) => ({ title: s, detail: "" })) })}>{t.name}</button>)}</div>}
        <label>Name<input className="input" value={p.name} onChange={(e) => set("name", e.target.value)} /></label>
        <label>Description<input className="input" value={p.description} onChange={(e) => set("description", e.target.value)} /></label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 8 }}>
          <label>Tier<select className="input" value={p.tier} onChange={(e) => set("tier", e.target.value as RecoveryPlan["tier"])}>
            <option value="tier1">Tier 1 (critical)</option><option value="tier2">Tier 2</option><option value="tier3">Tier 3</option></select></label>
          <label>RPO (minutes)<input className="input" type="number" min={0} value={p.rpo_minutes} onChange={(e) => set("rpo_minutes", +e.target.value)} /></label>
          <label>RTO (minutes)<input className="input" type="number" min={0} value={p.rto_minutes} onChange={(e) => set("rto_minutes", +e.target.value)} /></label>
          <label>Priority (lower first)<input className="input" type="number" value={p.priority} onChange={(e) => set("priority", +e.target.value)} /></label>
        </div>
        <div><strong>Servers</strong><div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>{servers.map((s) =>
          <label key={s.id}><input type="checkbox" checked={(p.server_ids || []).includes(s.id)} onChange={() => toggle("server_ids", s.id)} /> {s.name}</label>)}</div></div>
        {groups.length > 0 && <div><strong>Server groups</strong><div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>{groups.map((g) =>
          <label key={g.id}><input type="checkbox" checked={(p.group_ids || []).includes(g.id)} onChange={() => toggle("group_ids", g.id)} /> {g.name}</label>)}</div></div>}
        {plans.filter((x) => x.id !== plan?.id).length > 0 && <div><strong>Recover after (dependencies)</strong><div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          {plans.filter((x) => x.id !== plan?.id).map((x) => <label key={x.id}><input type="checkbox" checked={(p.depends_on || []).includes(x.id)} onChange={() => toggle("depends_on", x.id)} /> {x.name}</label>)}</div></div>}
        <div><strong>Runbook steps</strong>
          {steps.map((s, i) => <div key={i} style={{ display: "flex", gap: 6, marginTop: 6, alignItems: "flex-start" }}>
            <span className="muted" style={{ width: 20, paddingTop: 8 }}>{i + 1}.</span>
            <div style={{ flex: 1 }}>
              <input className="input" placeholder="Step" value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} />
              <input className="input" placeholder="Details / commands (optional)" value={s.detail} onChange={(e) => setStep(i, { detail: e.target.value })} />
            </div>
            <button type="button" className="btn secondary" disabled={i === 0} onClick={() => moveStep(i, -1)} aria-label="Move up">↑</button>
            <button type="button" className="btn secondary" disabled={i === steps.length - 1} onClick={() => moveStep(i, 1)} aria-label="Move down">↓</button>
            <button type="button" className="btn secondary" onClick={() => set("steps", steps.filter((_, j) => j !== i))} aria-label="Remove">✕</button>
          </div>)}
          <button type="button" className="btn secondary" style={{ marginTop: 6 }} onClick={() => set("steps", [...steps, { title: "", detail: "" }])}>Add step</button>
        </div>
        <div><strong>Emergency contacts</strong>
          {contacts.map((c, i) => <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr auto", gap: 6, marginTop: 6 }}>
            <input className="input" placeholder="Name" value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} />
            <input className="input" placeholder="Role" value={c.role} onChange={(e) => setContact(i, { role: e.target.value })} />
            <input className="input" placeholder="Phone" value={c.phone || ""} onChange={(e) => setContact(i, { phone: e.target.value })} />
            <input className="input" placeholder="Email" value={c.email || ""} onChange={(e) => setContact(i, { email: e.target.value })} />
            <button type="button" className="btn secondary" onClick={() => set("contacts", contacts.filter((_, j) => j !== i))} aria-label="Remove">✕</button>
          </div>)}
          <button type="button" className="btn secondary" style={{ marginTop: 6 }} onClick={() => set("contacts", [...contacts, { name: "", role: "" }])}>Add contact</button>
        </div>
        <label>Notes (recovery test schedule, escalation, etc.)<textarea className="input" rows={3} value={p.notes} onChange={(e) => set("notes", e.target.value)} /></label>
        {err && <div className="danger-text">{err}</div>}
      </div>
    </Modal>
  );
}

function RunPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const [run, setRun] = useState<RecoveryRun | null>(null);
  const [planName, setPlanName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [stepNotes, setStepNotes] = useState<Record<number, string>>({});
  React.useEffect(() => { dr.run(id).then((r) => { setRun(r.run); setPlanName(r.plan?.name || ""); }).catch((e) => setErr(errMsg(e))); }, [id]);
  const open = run?.status === "running";
  const step = (i: number, done: boolean) => dr.step(id, i, done, stepNotes[i] ?? run?.steps[i]?.note ?? "").then(setRun).catch((e) => setErr(errMsg(e)));
  const finish = (s: "passed" | "failed" | "aborted") => dr.finish(id, s, notes).then(setRun).catch((e) => setErr(errMsg(e)));
  const download = () => dr.exportRun(id).then((md) => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" })); a.download = `runbook-${id.slice(0, 8)}.md`; a.click(); URL.revokeObjectURL(a.href);
  }).catch((e) => setErr(errMsg(e)));
  const mins = run ? Math.round(((run.finished_at ? new Date(run.finished_at).getTime() : Date.now()) - new Date(run.started_at).getTime()) / 60000) : 0;

  return (
    <Modal title={`${planName || "Recovery"} · ${run?.kind || ""}`} wide onClose={onClose} actions={<>
      <button type="button" className="btn secondary" onClick={download}>Download report</button>
      {open && <><button type="button" className="btn secondary" onClick={() => finish("aborted")}>Abort</button>
        <button type="button" className="btn danger" onClick={() => finish("failed")}>Mark failed</button>
        <button type="button" className="btn" onClick={() => finish("passed")}>Mark recovered</button></>}
      <button type="button" className="btn secondary" onClick={onClose}>Close</button>
    </>}>
      {err && <p className="danger-text">{err}</p>}
      {!run ? <p className="muted">Loading…</p> : <div style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 8 }}>
        <div><span className={pillFor(run.status === "passed" ? "ok" : run.status === "running" ? "warn" : "bad")}>{run.status}</span> started {fmtTime(run.started_at)} by {run.started_by}
          · <span className={run.rto_minutes && mins > run.rto_minutes ? "danger-text" : ""}>{mins} min elapsed (RTO {run.rto_minutes || "—"} min)</span></div>
        {(run.steps || []).map((s, i) => <div key={i} className="card" style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
          <input type="checkbox" checked={s.done} disabled={!open} onChange={(e) => step(i, e.target.checked)} aria-label={`Step ${i + 1} done`} style={{ marginTop: 3 }} />
          <div style={{ flex: 1 }}>
            <strong>{i + 1}. {s.title}</strong>{s.detail && <div className="muted mono" style={{ fontSize: 12 }}>{s.detail}</div>}
            {s.done && <div className="muted" style={{ fontSize: 11 }}>done {fmtTime(s.done_at)} by {s.done_by}</div>}
            {open ? <input className="input" placeholder="Note" value={stepNotes[i] ?? s.note ?? ""} onChange={(e) => setStepNotes({ ...stepNotes, [i]: e.target.value })}
              onBlur={() => stepNotes[i] !== undefined && stepNotes[i] !== (s.note ?? "") && step(i, s.done)} /> : s.note && <div style={{ fontSize: 12 }}>{s.note}</div>}
          </div>
        </div>)}
        {open && <label>Final notes<textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>}
        {!open && run.notes && <div><strong>Notes:</strong> {run.notes}</div>}
      </div>}
    </Modal>
  );
}
