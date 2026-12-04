"use client";

// Phase 7: backups for one server.

import React, { use, useState } from "react";
import { TabLink } from "../../../../../../components/tab-link";
import { Plus } from "lucide-react";
import { ModulePage } from "../../../../../../components/module-page";
import { api, backup, restore, BackupDestination, Server, ServerGroup, maint } from "../../../../../../lib/api";
import { ErrorBanner, NoticeBanner, RefreshButton, errMsg, pillFor, useAgentData } from "../../../../../../components/admin/admin-ui";
import { fmtTime } from "../../../../../../components/maintenance/maint-ui";
import { JobsTable, RecoveryPointsTable, StatCards } from "../../../../../../components/backups/backup-ui";
import { PolicyEditor } from "../../../../../../components/backups/policy-editor";
import { RestoreJobsTable, RestoreTestSummary, RestoreTestsTable, SnapshotManager } from "../../../../../../components/recovery/restore-ui";

export default function ServerBackups({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const d = useAgentData(async () => {
    const [info, servers, groups, dests, rjobs, rtests] = await Promise.all([
      backup.forServer(serverId), api<Server[]>("/servers").catch(() => [] as Server[]),
      maint.groups().catch(() => ({ groups: [] as ServerGroup[] })), backup.destinations().catch(() => ({ destinations: [] as BackupDestination[] })),
      restore.jobs({ server_id: serverId, limit: "50" }).catch(() => ({ jobs: [] })), restore.tests({ server_id: serverId, limit: "50" }).catch(() => ({ tests: [] })),
    ]);
    return { info, servers: servers || [], groups: groups.groups || [], dests: dests.destinations || [], rjobs: rjobs.jobs || [], rtests: rtests.tests || [] };
  }, [serverId], 10000);
  const x = d.data;
  const servers = x?.servers || [];
  const dests = x?.dests || [];
  const jobs = x?.info.jobs || [];
  const active = jobs.filter((j) => ["queued", "running", "verifying"].includes(j.status));
  const done = (m: string) => { setNotice(m); d.reload(); };

  return (
    <ModulePage serverId={serverId} title="Backups">
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <RefreshButton loading={d.loading} onClick={d.reload} />
        <button type="button" className="btn touch" disabled={!dests.length} title={dests.length ? undefined : "Add a destination on the Backups page first"} onClick={() => setCreating(true)}><Plus size={13} /> New policy for this server</button>
        <TabLink href="/backups" className="btn secondary touch">All backups</TabLink>
      </div>
      <ErrorBanner message={d.error} />
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      {x && !dests.length && (
        <div className="fm-banner" style={{ marginBottom: 12 }} role="status">
          <span>No backup destination is configured. <TabLink href="/backups">Add one</TabLink> before creating a policy.</span>
        </div>
      )}

      <StatCards stats={x?.info.stats} next={x?.info.next_scheduled} />

      <div className="card" style={{ marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Policies covering this server</h2>
        {!(x?.info.policies.length) ? <p className="muted" style={{ fontSize: 13 }}>This server is not covered by any backup policy.</p> : (
          <div className="table-wrap"><table className="table"><tbody>{x!.info.policies.map((p) => (
            <tr key={p.id}>
              <td>{p.name} {!p.enabled && <span className={pillFor("idle")}>disabled</span>}<div className="muted" style={{ fontSize: 11 }}>{p.kind} · {p.schedule}</div></td>
              <td style={{ fontSize: 12 }}>next {fmtTime(p.next_run)}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                <button type="button" className="btn secondary" onClick={() => backup.runPolicy(p.id, serverId).then(() => done("Backup queued for this server.")).catch((e) => setNotice(errMsg(e)))}>Back up now</button>
              </td>
            </tr>
          ))}</tbody></table></div>
        )}
      </div>
      <div className="card" style={{ marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Running and queued</h2>
        <JobsTable jobs={active} servers={servers} destinations={dests} onChanged={done} empty="No backups are running on this server." />
      </div>
      <div className="card" style={{ marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Recovery points</h2>
        <RecoveryPointsTable points={x?.info.recovery_points || []} servers={servers} destinations={dests} onChanged={done} empty="No recovery points for this server yet." />
      </div>
      <div className="card" style={{ marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Restores</h2>
        <RestoreJobsTable jobs={x?.rjobs || []} servers={servers} onChanged={done} empty="No restores to or from this server." />
      </div>
      <div className="card" style={{ marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Restore tests</h2>
        <RestoreTestSummary tests={x?.rtests || []} />
        <RestoreTestsTable tests={x?.rtests || []} servers={servers} empty="No restore tests yet. Use Test restore on a recovery point." />
      </div>
      <SnapshotManager serverId={serverId} onChanged={done} />
      <div className="card">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>History</h2>
        <JobsTable jobs={jobs.filter((j) => !active.includes(j))} servers={servers} destinations={dests} onChanged={done} empty="No past backups on this server." />
      </div>
      {creating && <PolicyEditor policy={null} servers={servers} groups={x?.groups || []} destinations={dests} presetServer={serverId} onClose={() => setCreating(false)} onSaved={done} />}
    </ModulePage>
  );
}
