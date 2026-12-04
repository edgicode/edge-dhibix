"use client";

// Phase 7: global backups dashboard (destinations, policies, jobs, recovery points).

import React, { useState } from "react";
import { Shell } from "../../../../components/shell";
import { api, backup, restore, BackupDestination, BackupPolicy, Server, ServerGroup, maint } from "../../../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, NoticeBanner, RefreshButton, Tabs, errMsg, pillFor, useAgentData } from "../../../../components/admin/admin-ui";
import { fmtTime, serverName } from "../../../../components/maintenance/maint-ui";
import { JobsTable, RecoveryPointsTable, StatCards, fmtBytes } from "../../../../components/backups/backup-ui";
import { PolicyEditor } from "../../../../components/backups/policy-editor";
import { DestinationEditor } from "../../../../components/backups/destination-editor";
import { Plus } from "lucide-react";
import { RestoreJobsTable, RestoreTestSummary, RestoreTestsTable } from "../../../../components/recovery/restore-ui";

type Tab = "overview" | "policies" | "destinations" | "jobs" | "points" | "restores" | "notifications";

export default function BackupsPage() {
  const [tab, setTab] = useState<Tab>("overview");
  const [notice, setNotice] = useState<string | null>(null);
  const [editPolicy, setEditPolicy] = useState<BackupPolicy | null | "new">(null);
  const [editDest, setEditDest] = useState<BackupDestination | null | "new">(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [preview, setPreview] = useState<{ policyId: string; keep: Set<string> } | null>(null);
  const [testServer, setTestServer] = useState<Record<string, string>>({});

  const d = useAgentData(async () => {
    const [servers, groups, stats, kinds, dests, policies, jobs, points, notes] = await Promise.all([
      api<Server[]>("/servers").catch(() => [] as Server[]),
      maint.groups().catch(() => ({ groups: [] as ServerGroup[] })),
      backup.stats(), backup.kinds().catch(() => null), backup.destinations(), backup.policies(),
      backup.jobs({ limit: "200" }), backup.recoveryPoints({ limit: "500" }), backup.notifications().catch(() => ({ notifications: [] })),
    ]);
    const [rjobs, rtests] = await Promise.all([restore.jobs({ limit: "100" }).catch(() => ({ jobs: [] })), restore.tests({ limit: "200" }).catch(() => ({ tests: [] }))]);
    return {
      servers: servers || [], groups: groups.groups || [], stats: stats.stats, next: stats.next_scheduled, kinds,
      dests: dests.destinations || [], policies: policies.policies || [], jobs: jobs.jobs || [], points: points.recovery_points || [],
      notes: notes.notifications || [], rjobs: rjobs.jobs || [], rtests: rtests.tests || [],
    };
  }, [], 15000);
  const x = d.data;
  const servers = x?.servers || [];
  const dests = x?.dests || [];
  const done = (m: string) => { setNotice(m); d.reload(); };
  const active = (x?.jobs || []).filter((j) => ["queued", "running", "verifying"].includes(j.status));
  const history = (x?.jobs || []).filter((j) => !["queued", "running", "verifying"].includes(j.status) && (!statusFilter || j.status === statusFilter));
  const unread = (x?.notes || []).filter((n) => !n.read_at);
  const points = preview ? (x?.points || []).filter((p) => p.policy_id === preview.policyId) : x?.points || [];
  const verified = (x?.points || []).filter((p) => p.verification === "integrity_ok" || p.verification === "restore_tested").length;
  const restoreTested = (x?.points || []).filter((p) => p.verification === "restore_tested").length;

  const runPreview = (pid: string) => backup.retentionPreview(pid)
    .then((r) => { setPreview({ policyId: pid, keep: new Set(Object.keys(r.keep || {})) }); setTab("points"); })
    .catch((e) => setNotice(errMsg(e)));

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>Backups</h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Encrypted, off-server backups for every server: policies, destinations, jobs and recovery points.</p>
          </div>
          <div className="page-header-actions" style={{ display: "flex", gap: 8 }}>
            <RefreshButton loading={d.loading} onClick={d.reload} />
            <button type="button" className="btn secondary touch" onClick={() => setEditDest("new")}><Plus size={13} /> Destination</button>
            <button type="button" className="btn touch" disabled={!dests.length} title={dests.length ? undefined : "Add a destination first"} onClick={() => setEditPolicy("new")}><Plus size={13} /> Policy</button>
          </div>
        </div>
        <ErrorBanner message={d.error} />
        <NoticeBanner message={notice} onClose={() => setNotice(null)} />
        {x?.kinds && !x.kinds.encryption_configured && (
          <div className="fm-banner" style={{ marginBottom: 12 }} role="alert">
            <span>Backup encryption is not configured on the control plane. Set the repository encryption key before running backups.</span>
          </div>
        )}
        {x && !dests.length && (
          <div className="fm-banner" style={{ marginBottom: 12 }} role="status">
            <span>No off-server destination yet. Backups must not live only on the server being backed up — add an S3, R2, B2, GCS, SFTP or REST destination.</span>
          </div>
        )}

        <StatCards stats={x?.stats} next={x?.next} destinations={dests.length} />

        <Tabs<Tab> value={tab} onChange={setTab} tabs={[
          { key: "overview", label: "Overview" }, { key: "policies", label: `Policies (${x?.policies.length ?? 0})` },
          { key: "destinations", label: `Destinations (${dests.length})` }, { key: "jobs", label: "History" },
          { key: "points", label: `Recovery points (${x?.points.length ?? 0})` },
          { key: "notifications", label: `Notifications${unread.length ? ` (${unread.length})` : ""}` },
        ]} />

        <div className="card" style={{ marginTop: 12 }}>
          {tab === "overview" && <>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Running and queued</h2>
            <JobsTable jobs={active} servers={servers} destinations={dests} onChanged={done} empty="No backups are running." />
            <h2 style={{ fontSize: 16 }}>Verification</h2>
            <p className="muted" style={{ fontSize: 13 }}>
              {verified} of {x?.points.length ?? 0} recovery points integrity-verified · {restoreTested} restore-tested.
              {" "}Automated restore testing arrives with Phase 8.
            </p>
            <h2 style={{ fontSize: 16 }}>Recent failures</h2>
            <JobsTable jobs={(x?.jobs || []).filter((j) => j.status === "failed").slice(0, 10)} servers={servers} destinations={dests} onChanged={done} empty="No recent failures." />
          </>}

          {tab === "policies" && (!(x?.policies.length) ? <p className="muted">No backup policies yet.</p> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Policy</th><th>Schedule</th><th>Targets</th><th>Retention</th><th>Next run</th><th /></tr></thead>
              <tbody>{x!.policies.map((p) => (
                <tr key={p.id}>
                  <td>{p.name} {!p.enabled && <span className={pillFor("idle")}>disabled</span>}<div className="muted" style={{ fontSize: 11 }}>{p.kind}</div></td>
                  <td style={{ fontSize: 12 }}>{p.schedule}{p.schedule.startsWith("cron:") ? "" : ` @ ${p.schedule_time}`}<div className="muted" style={{ fontSize: 11 }}>{p.timezone}</div></td>
                  <td style={{ fontSize: 12 }}>{[...p.server_ids.map((id) => serverName(servers, id)), ...p.group_ids.map((g) => `group: ${x!.groups.find((y) => y.id === g)?.name || g.slice(0, 8)}`)].join(", ") || "—"}</td>
                  <td style={{ fontSize: 12 }}>last {p.keep_last} · d{p.keep_daily} w{p.keep_weekly} m{p.keep_monthly} y{p.keep_yearly}</td>
                  <td style={{ fontSize: 12 }}>{fmtTime(p.next_run)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="btn secondary" onClick={() => backup.runPolicy(p.id).then((r) => done(`${r.jobs.length} backup job(s) queued.`)).catch((e) => setNotice(errMsg(e)))}>Run now</button>{" "}
                    <button type="button" className="btn secondary" onClick={() => runPreview(p.id)}>Retention</button>{" "}
                    <button type="button" className="btn secondary" onClick={() => setEditPolicy(p)}>Edit</button>{" "}
                    <button type="button" className="btn secondary" onClick={() => setConfirm({ title: "Delete policy", danger: true, confirmLabel: "Delete",
                      body: `Delete "${p.name}"? Existing recovery points are kept and stay restorable.`,
                      run: async () => { await backup.removePolicy(p.id); d.reload(); return "Policy deleted."; } })}>Delete</button>
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          ))}

          {tab === "destinations" && (!dests.length ? <p className="muted">No destinations yet.</p> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Destination</th><th>Status</th><th>Used</th><th>Test from server</th><th /></tr></thead>
              <tbody>{dests.map((ds) => (
                <tr key={ds.id}>
                  <td>{ds.name} {ds.is_default && <span className={pillFor("ok")}>default</span>} {ds.object_lock && <span className={pillFor("warn")}>object lock</span>}
                    <div className="muted" style={{ fontSize: 11 }}>{ds.kind}{ds.config.bucket ? ` · ${ds.config.bucket}` : ""}{ds.config.host ? ` · ${ds.config.host}` : ""}</div></td>
                  <td style={{ fontSize: 12 }}><span className={pillFor(ds.status === "ok" ? "ok" : ds.status === "error" ? "bad" : "idle")}>{ds.status || "untested"}</span>
                    <div className="muted" style={{ fontSize: 11 }}>{ds.last_tested_at ? `tested ${fmtTime(ds.last_tested_at)}` : "never tested"}</div>
                    {ds.last_error && <div className="danger-text" style={{ fontSize: 11, maxWidth: 260 }}>{ds.last_error.slice(0, 160)}</div>}</td>
                  <td>{fmtBytes(ds.used_bytes)}</td>
                  <td>
                    <select className="input" style={{ maxWidth: 180 }} value={testServer[ds.id] || ""} onChange={(e) => setTestServer({ ...testServer, [ds.id]: e.target.value })}>
                      <option value="">Pick a server…</option>
                      {servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>{" "}
                    <button type="button" className="btn secondary" disabled={!testServer[ds.id]} onClick={() => backup.testDestination(ds.id, testServer[ds.id]).then(() => done("Connection test queued on the server's agent. Refresh in a moment for the result.")).catch((e) => setNotice(errMsg(e)))}>Test</button>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="btn secondary" onClick={() => setEditDest(ds)}>Edit</button>{" "}
                    <button type="button" className="btn secondary" onClick={() => setConfirm({ title: "Remove destination", danger: true, confirmLabel: "Remove", typeToConfirm: ds.name,
                      body: "The destination is removed from Edgicode. Data already stored in the bucket or server is not deleted.",
                      run: async () => { await backup.removeDestination(ds.id); d.reload(); return "Destination removed."; } })}>Remove</button>
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          ))}

          {tab === "jobs" && <>
            <div style={{ marginBottom: 10 }}>
              <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ maxWidth: 200 }}>
                <option value="">All results</option><option value="succeeded">Succeeded</option><option value="failed">Failed</option><option value="cancelled">Cancelled</option>
              </select>
            </div>
            <JobsTable jobs={history} servers={servers} destinations={dests} onChanged={done} empty="No finished backups yet." />
          </>}

          {tab === "points" && <>
            {preview && (
              <div className="fm-banner" style={{ marginBottom: 10 }} role="status">
                <span>Retention preview for “{x?.policies.find((p) => p.id === preview.policyId)?.name}”: protected points are kept, others are eligible for deletion at the next prune. The only verified recovery point is never deleted.</span>
                <button type="button" className="btn secondary" onClick={() => setPreview(null)}>Show all</button>
              </div>
            )}
            <RecoveryPointsTable points={points} servers={servers} destinations={dests} onChanged={done} keepIds={preview?.keep} />
          </>}

          {tab === "notifications" && <>
            {unread.length > 0 && <button type="button" className="btn secondary" style={{ marginBottom: 10 }} onClick={async () => { await backup.markRead(); d.reload(); }}>Mark all read</button>}
            {!(x?.notes.length) ? <p className="muted" style={{ fontSize: 13 }}>No notifications.</p> : (
              <div className="table-wrap"><table className="table"><tbody>{x!.notes.map((n) => (
                <tr key={n.id} style={{ opacity: n.read_at ? 0.6 : 1 }}>
                  <td><span className={pillFor(n.kind === "failed" ? "bad" : n.kind === "succeeded" ? "ok" : "warn")}>{n.kind}</span></td>
                  <td>{n.title}<div className="muted" style={{ fontSize: 11 }}>{n.message}</div></td>
                  <td className="muted" style={{ fontSize: 12 }}>{n.server_id ? serverName(servers, n.server_id) : ""}</td>
                  <td className="muted" style={{ fontSize: 12 }}>{fmtTime(n.created_at)}</td>
                </tr>
              ))}</tbody></table></div>
            )}
          </>}
        </div>

        {editPolicy && <PolicyEditor policy={editPolicy === "new" ? null : editPolicy} servers={servers} groups={x?.groups || []} destinations={dests} onClose={() => setEditPolicy(null)} onSaved={done} />}
        {editDest && <DestinationEditor dest={editDest === "new" ? null : editDest} onClose={() => setEditDest(null)} onSaved={done} />}
        <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
      </main>
    </Shell>
  );
}
