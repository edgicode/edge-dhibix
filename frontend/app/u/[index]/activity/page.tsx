"use client";

import React, { useCallback, useEffect, useState } from "react";
import { TabLink } from "../../../../components/tab-link";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { Shell } from "../../../../components/shell";
import { AuditEvent, Server, api, downloadAuditExport, fetchGlobalAudit } from "../../../../lib/api";

const ACTIONS: [string, string][] = [["", "All actions"], ["operation.", "Operations"], ["server.", "Servers"], ["agent.", "Agents"], ["user.", "Users"], ["auth.", "Authentication"], ["alert.", "Alerts"], ["fleet.", "Fleet"], ["audit.", "Audit"]];
const PAGE = 50;

function resultTone(e: AuditEvent): string {
  const m = e.metadata || {};
  const s = String(m.status ?? m.result ?? "");
  if (/fail|error|timed_out|denied|revoked/.test(s + e.action)) return "pill pill-bad";
  if (/cancel/.test(s + e.action)) return "pill pill-warn";
  if (/succeed|success|ok|created|completed/.test(s + e.action)) return "pill";
  return "pill pill-idle";
}

export default function ActivityPage() {
  const [servers, setServers] = useState<Server[]>([]);
  const [serverId, setServerId] = useState("");
  const [prefix, setPrefix] = useState("");
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [next, setNext] = useState<number | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => { api<Server[]>("/servers").then(setServers).catch(() => {}); }, []);

  const load = useCallback(async (before?: number) => {
    setLoading(true);
    try {
      const page = await fetchGlobalAudit({ server_id: serverId, action_prefix: prefix, limit: PAGE, before });
      setEvents((prev) => (before ? [...prev, ...page.events] : page.events));
      setNext(page.next_before);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load activity"); }
    finally { setLoading(false); }
  }, [serverId, prefix]);

  useEffect(() => { load(); }, [load]);

  const name = (id?: string) => (id ? servers.find((s) => s.id === id)?.name || id.slice(0, 8) : "—");

  return (
    <Shell>
      <main className="content">
        <div className="page-header">
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>Activity</h1>
            <p className="muted" style={{ margin: 0 }}>Tamper-resistant audit trail of actions across every server.</p>
          </div>
          <div className="page-header-actions" style={{ display: "flex", gap: 8 }}>
            {(["csv", "json"] as const).map((f) => (
              <button key={f} type="button" className="btn secondary touch" onClick={() => downloadAuditExport(f, { server_id: serverId, action_prefix: prefix }).catch((e) => setError(e instanceof Error ? e.message : "Export failed"))}>Export {f.toUpperCase()}</button>
            ))}
            <button type="button" className="btn secondary touch" onClick={() => load()} disabled={loading}>
              <RefreshCw size={13} className={loading ? "spin" : ""} style={{ marginRight: 5 }} />Refresh
            </button>
          </div>
        </div>

        <div className="card" style={{ marginTop: 16, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <label style={{ display: "grid", gap: 4, fontSize: 12 }} className="muted">Server
            <select className="input" value={serverId} onChange={(e) => setServerId(e.target.value)}>
              <option value="">All servers</option>
              {servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 12 }} className="muted">Action
            <select className="input" value={prefix} onChange={(e) => setPrefix(e.target.value)}>
              {ACTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        </div>

        {error && <div className="auth-banner error" style={{ margin: "16px 0" }}><span>{error}</span></div>}

        <div className="card table-wrap" style={{ marginTop: 16 }}>
          <table className="table">
            <thead><tr><th></th><th>Time</th><th>Actor</th><th>Server</th><th>Action</th><th>Result</th></tr></thead>
            <tbody>
              {!loading && events.length === 0 && <tr><td colSpan={6} className="muted">No activity recorded yet.</td></tr>}
              {events.map((e) => {
                const m = e.metadata || {};
                const result = String(m.status ?? m.result ?? "recorded");
                return (
                  <React.Fragment key={e.id}>
                    <tr>
                      <td><button type="button" className="btn secondary" style={{ padding: "4px 6px" }} aria-label="Show details" onClick={() => setOpen(open === e.id ? null : e.id)}>
                        {open === e.id ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button></td>
                      <td style={{ whiteSpace: "nowrap" }}>{new Date(e.created_at).toLocaleString()}</td>
                      <td className="wrap-anywhere">{e.actor}</td>
                      <td>{e.server_id ? <TabLink href={`/servers/${e.server_id}/overview`}>{name(e.server_id)}</TabLink> : "—"}</td>
                      <td><code>{e.action}</code></td>
                      <td><span className={resultTone(e)}>{result}</span></td>
                    </tr>
                    {open === e.id && (
                      <tr><td colSpan={6}><pre className="wrap-anywhere" style={{ whiteSpace: "pre-wrap", margin: 0, fontSize: 12 }}>{JSON.stringify(e.metadata, null, 2)}</pre></td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          {loading && <p className="muted">Loading…</p>}
          {next && !loading && (
            <div style={{ marginTop: 12 }}><button type="button" className="btn secondary" onClick={() => load(next)}>Load older</button></div>
          )}
        </div>
      </main>
    </Shell>
  );
}
