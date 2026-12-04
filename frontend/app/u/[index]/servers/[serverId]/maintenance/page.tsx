"use client";

// Phase 6: maintenance for one server.

import React, { use, useState } from "react";
import { ModulePage } from "../../../../../../components/module-page";
import { api, maint, Server, ServerGroup } from "../../../../../../lib/api";
import { ErrorBanner, NoticeBanner, RefreshButton, useAgentData } from "../../../../../../components/admin/admin-ui";
import { RunDetail, RunsTable, fmtTime } from "../../../../../../components/maintenance/maint-ui";
import { WindowEditor } from "../../../../../../components/maintenance/window-editor";
import { TabLink } from "../../../../../../components/tab-link";
import { Plus, Wrench } from "lucide-react";

export default function ServerMaintenance({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const d = useAgentData(async () => {
    const [info, servers, groups] = await Promise.all([
      maint.forServer(serverId), api<Server[]>("/servers").catch(() => [] as Server[]), maint.groups().catch(() => ({ groups: [] as ServerGroup[] })),
    ]);
    return { info, servers: servers || [], groups: groups.groups };
  }, [serverId], 15000);
  const x = d.data;

  return (
    <ModulePage serverId={serverId} title="Maintenance">
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <RefreshButton loading={d.loading} onClick={d.reload} />
        <button type="button" className="btn touch" onClick={() => setCreating(true)}><Plus size={13} /> Schedule for this server</button>
        <TabLink href="/maintenance" className="btn secondary touch">All maintenance</TabLink>
      </div>
      <ErrorBanner message={d.error} />
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      {x?.info.in_maintenance && (
        <div className="fm-banner" style={{ marginBottom: 12 }} role="status">
          <span><Wrench size={14} /> This server is under maintenance. Expected alerts may be suppressed; telemetry is still collected.</span>
        </div>
      )}
      <div className="card" style={{ marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Active</h2>
        <RunsTable runs={x?.info.active || []} servers={x?.servers || []} onOpen={setOpenRun} empty="No maintenance is running on this server." />
      </div>
      <div className="card" style={{ marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Upcoming</h2>
        {!(x?.info.upcoming.length) ? <p className="muted" style={{ fontSize: 13 }}>Nothing scheduled for this server.</p> : (
          <div className="table-wrap"><table className="table"><tbody>{x!.info.upcoming.map((u) => (
            <tr key={u.window_id}><td>{u.title}</td><td style={{ fontSize: 12 }}>{fmtTime(u.next.start)} → {fmtTime(u.next.end)}</td></tr>
          ))}</tbody></table></div>
        )}
      </div>
      <div className="card">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>History</h2>
        <RunsTable runs={(x?.info.history || []).filter((r) => r.status !== "running")} servers={x?.servers || []} onOpen={setOpenRun} empty="No past maintenance on this server." />
      </div>
      {creating && <WindowEditor window={null} servers={x?.servers || []} groups={x?.groups || []} presetServer={serverId} onClose={() => setCreating(false)} onSaved={(m) => { setNotice(m); d.reload(); }} />}
      {openRun && <RunDetail runId={openRun} servers={x?.servers || []} onClose={() => { setOpenRun(null); d.reload(); }} />}
    </ModulePage>
  );
}
