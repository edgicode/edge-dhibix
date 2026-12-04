"use client";

// Phase 6: global scheduled maintenance.

import React, { useState } from "react";
import { Shell } from "../../../../components/shell";
import { api, maint, MaintenanceWindow, Server, ServerGroup } from "../../../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, NoticeBanner, RefreshButton, Tabs, useAgentData } from "../../../../components/admin/admin-ui";
import { RunDetail, RunsTable, fmtTime, serverName } from "../../../../components/maintenance/maint-ui";
import { GroupEditor, WindowEditor } from "../../../../components/maintenance/window-editor";
import { Plus } from "lucide-react";

type Tab = "overview" | "scheduled" | "history" | "groups" | "notifications";

export default function MaintenancePage() {
  const [tab, setTab] = useState<Tab>("overview");
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<MaintenanceWindow | null | "new">(null);
  const [editingGroup, setEditingGroup] = useState<ServerGroup | null | "new">(null);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [statusFilter, setStatusFilter] = useState("");

  const d = useAgentData(async () => {
    const [servers, windows, running, recent, groups, notes] = await Promise.all([
      api<Server[]>("/servers").catch(() => [] as Server[]), maint.windows(), maint.runs({ status: "running" }),
      maint.runs({ limit: "200" }), maint.groups(), maint.notifications(),
    ]);
    return { servers: servers || [], windows: windows.windows, running: running.runs, recent: recent.runs, groups: groups.groups, notes: notes.notifications };
  }, [], 15000);
  const x = d.data;
  const servers = x?.servers || [];
  const scheduled = (x?.windows || []).filter((w) => w.status === "scheduled");
  const upcoming = scheduled.filter((w) => w.next_occurrence).sort((a, b) => a.next_occurrence!.start.localeCompare(b.next_occurrence!.start));
  const completed = (x?.recent || []).filter((r) => r.status === "completed").length;
  const failed = (x?.recent || []).filter((r) => r.status === "failed").length;
  const unread = (x?.notes || []).filter((n) => !n.read_at);
  const history = (x?.recent || []).filter((r) => r.status !== "running" && (!statusFilter || r.status === statusFilter));
  const done = (m: string) => { setNotice(m); d.reload(); };
  const targetsLabel = (w: MaintenanceWindow) => [
    ...w.server_ids.map((id) => serverName(servers, id)),
    ...w.group_ids.map((id) => `group: ${x?.groups.find((g) => g.id === id)?.name || id.slice(0, 8)}`),
  ].join(", ");

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>Maintenance</h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Schedule maintenance windows, follow runs and review history.</p>
          </div>
          <div className="page-header-actions" style={{ display: "flex", gap: 8 }}>
            <RefreshButton loading={d.loading} onClick={d.reload} />
            <button type="button" className="btn touch" onClick={() => setEditing("new")}><Plus size={13} /> Schedule</button>
          </div>
        </div>
        <ErrorBanner message={d.error} />
        <NoticeBanner message={notice} onClose={() => setNotice(null)} />

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 14 }}>
          {[["Active", x?.running.length ?? 0], ["Upcoming", upcoming.length], ["Completed", completed], ["Failed", failed]].map(([l, v]) => (
            <div key={l as string} className="card"><div className="muted" style={{ fontSize: 12 }}>{l}</div><div style={{ fontSize: 24, fontWeight: 600 }}>{v}</div></div>
          ))}
        </div>

        <Tabs<Tab> value={tab} onChange={setTab} tabs={[
          { key: "overview", label: "Overview" }, { key: "scheduled", label: `Scheduled (${scheduled.length})` }, { key: "history", label: "History" },
          { key: "groups", label: "Server groups" }, { key: "notifications", label: `Notifications${unread.length ? ` (${unread.length})` : ""}` },
        ]} />

        <div className="card" style={{ marginTop: 12 }}>
          {tab === "overview" && <>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Active maintenance</h2>
            <RunsTable runs={x?.running || []} servers={servers} onOpen={setOpenRun} empty="No maintenance is running." />
            <h2 style={{ fontSize: 16 }}>Upcoming</h2>
            {!upcoming.length ? <p className="muted" style={{ fontSize: 13 }}>Nothing scheduled.</p> : (
              <div className="table-wrap"><table className="table"><tbody>{upcoming.slice(0, 10).map((w) => (
                <tr key={w.id}><td>{w.title}<div className="muted" style={{ fontSize: 11 }}>{targetsLabel(w)}</div></td>
                  <td style={{ fontSize: 12 }}>{fmtTime(w.next_occurrence!.start)}</td><td className="muted" style={{ fontSize: 12 }}>{w.recurrence}</td></tr>
              ))}</tbody></table></div>
            )}
          </>}

          {tab === "scheduled" && (!(x?.windows.length) ? <p className="muted">No maintenance windows yet.</p> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Title</th><th>Next</th><th>Repeats</th><th>Targets</th><th>Status</th><th /></tr></thead>
              <tbody>{x!.windows.map((w) => (
                <tr key={w.id}>
                  <td>{w.title}<div className="muted" style={{ fontSize: 11 }}>{w.steps.length} step(s) · {w.timezone}{w.responsible.length ? ` · ${w.responsible.join(", ")}` : ""}</div></td>
                  <td style={{ fontSize: 12 }}>{w.next_occurrence ? fmtTime(w.next_occurrence.start) : "—"}</td>
                  <td style={{ fontSize: 12 }}>{w.recurrence}</td>
                  <td style={{ fontSize: 12 }}>{targetsLabel(w)}</td>
                  <td><span className={w.status === "scheduled" ? "pill" : "pill pill-idle"}>{w.status}</span></td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {w.status === "scheduled" && <button type="button" className="btn secondary" onClick={() => setEditing(w)}>Edit</button>}{" "}
                    {w.status === "scheduled" && <button type="button" className="btn secondary" onClick={() => setConfirm({ title: "Cancel maintenance", body: `Cancel all future occurrences of "${w.title}"? History is kept.`, confirmLabel: "Cancel window", danger: true, run: async () => { await maint.cancel(w.id); d.reload(); return "Window cancelled"; } })}>Cancel</button>}{" "}
                    <button type="button" className="btn secondary" onClick={() => setConfirm({ title: "Delete maintenance window", body: `Delete "${w.title}" and its run history?`, confirmLabel: "Delete", danger: true, typeToConfirm: "delete", run: async () => { await maint.remove(w.id); d.reload(); return "Window deleted"; } })}>Delete</button>
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          ))}

          {tab === "history" && <>
            <div style={{ marginBottom: 10 }}>
              <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ maxWidth: 200 }}>
                <option value="">All results</option><option value="completed">Completed</option><option value="failed">Failed</option><option value="cancelled">Cancelled</option>
              </select>
            </div>
            <RunsTable runs={history} servers={servers} onOpen={setOpenRun} empty="No finished maintenance yet." />
          </>}

          {tab === "groups" && <>
            <button type="button" className="btn secondary" style={{ marginBottom: 10 }} onClick={() => setEditingGroup("new")}><Plus size={13} /> New group</button>
            {!(x?.groups.length) ? <p className="muted" style={{ fontSize: 13 }}>No groups. Groups let you target many servers at once.</p> : (
              <div className="table-wrap"><table className="table"><tbody>{x!.groups.map((g) => (
                <tr key={g.id}><td>{g.name}<div className="muted" style={{ fontSize: 11 }}>{g.description}</div></td>
                  <td style={{ fontSize: 12 }}>{g.server_ids.map((id) => serverName(servers, id)).join(", ") || "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="btn secondary" onClick={() => setEditingGroup(g)}>Edit</button>{" "}
                    <button type="button" className="btn secondary" onClick={() => setConfirm({ title: "Delete group", body: `Delete group "${g.name}"? Servers are not affected.`, confirmLabel: "Delete", danger: true, run: async () => { await maint.removeGroup(g.id); d.reload(); return "Group deleted"; } })}>Delete</button>
                  </td></tr>
              ))}</tbody></table></div>
            )}
          </>}

          {tab === "notifications" && <>
            {unread.length > 0 && <button type="button" className="btn secondary" style={{ marginBottom: 10 }} onClick={async () => { await maint.markRead(unread.map((n) => n.id)); d.reload(); }}>Mark all read</button>}
            {!(x?.notes.length) ? <p className="muted" style={{ fontSize: 13 }}>No notifications.</p> : (
              <div className="table-wrap"><table className="table"><tbody>{x!.notes.map((n) => (
                <tr key={n.id} style={{ opacity: n.read_at ? 0.6 : 1 }}>
                  <td><span className={n.kind === "failed" ? "pill pill-bad" : n.kind === "completed" ? "pill" : "pill pill-warn"}>{n.kind}</span></td>
                  <td>{n.title}<div className="muted" style={{ fontSize: 11 }}>{n.message}</div></td>
                  <td className="muted" style={{ fontSize: 12 }}>{fmtTime(n.created_at)}</td>
                  <td>{n.run_id && <button type="button" className="btn secondary" onClick={() => setOpenRun(n.run_id!)}>Run</button>}</td>
                </tr>
              ))}</tbody></table></div>
            )}
          </>}
        </div>

        {editing && <WindowEditor window={editing === "new" ? null : editing} servers={servers} groups={x?.groups || []} onClose={() => setEditing(null)} onSaved={done} />}
        {editingGroup && <GroupEditor group={editingGroup === "new" ? null : editingGroup} servers={servers} onClose={() => setEditingGroup(null)} onSaved={done} />}
        {openRun && <RunDetail runId={openRun} servers={servers} onClose={() => { setOpenRun(null); d.reload(); }} />}
        <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
      </main>
    </Shell>
  );
}
