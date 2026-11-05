"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Shell } from "../../components/shell";
import { AlertSummary, AuditEvent, ENVIRONMENTS, FleetGroup, FleetLatest, Server, alerts, api, fetchGlobalAudit, fleet, fleetLatest, formatBitsPerSec, backup, BackupStats, statusInfo } from "../../lib/api";
import { RefreshCw, Plus, AlertCircle } from "lucide-react";

export default function Dashboard() {
  const [servers, setServers] = useState<Server[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<AlertSummary | null>(null);
  const [groups, setGroups] = useState<FleetGroup[]>([]);
  const [placements, setPlacements] = useState<Record<string, { group_id?: string; environment: string }>>({});

  const [latest, setLatest] = useState<FleetLatest | null>(null);
  const [activity, setActivity] = useState<AuditEvent[]>([]);
  const [fGroup, setFGroup] = useState("");
  const [fEnv, setFEnv] = useState("");
  const [fStatus, setFStatus] = useState("");
  const [bk, setBk] = useState<{ stats: BackupStats; next_scheduled?: string } | null>(null);
  const [upcoming, setUpcoming] = useState<{ title: string; start: string }[]>([]);
  useEffect(() => {
    backup.stats().then(setBk).catch(() => setBk(null));
    const now = new Date(), to = new Date(now.getTime() + 14 * 86400000);
    api<{ events?: { title: string; start: string }[] }>(`/maintenance/calendar?from=${encodeURIComponent(now.toISOString())}&to=${encodeURIComponent(to.toISOString())}`)
      .then((r) => setUpcoming((r.events || []).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 5))).catch(() => setUpcoming([]));
  }, []);

  // Phase 9: fleet-wide alert health and group/environment placement.
  useEffect(() => {
    fleetLatest().then((d) => setLatest(d)).catch(() => setLatest(null));
    fetchGlobalAudit({ limit: 8 }).then((p) => setActivity(p.events || [])).catch(() => setActivity([]));
    alerts.summary().then(setSummary).catch(() => setSummary(null));
    Promise.all([fleet.groups().then((r) => r.groups).catch(() => []), fleet.placements().then((r) => r.placements).catch(() => [])])
      .then(([gs, ps]) => {
        setGroups(gs);
        const map: Record<string, { group_id?: string; environment: string }> = {};
        for (const p of ps) map[p.server_id] = { group_id: p.group_id, environment: p.environment };
        setPlacements(map);
      });
  }, []);

  const loadServers = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<Server[]>("/servers");
      setServers(data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "API unavailable");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServers();
  }, []);

  const online = servers.filter((s) => s.status === "online").length;
  const degraded = servers.filter((s) => s.status === "stale").length;
  const inMaint = servers.filter((s) => s.in_maintenance).length;
  // Aggregate live utilisation across servers that reported fresh metrics.
  const agg = (() => {
    let cpu = 0, n = 0, memU = 0, memT = 0, dU = 0, dT = 0, rx = 0, tx = 0;
    for (const { metrics } of latest?.servers ?? []) {
      const m = metrics?.metrics;
      if (!m) continue;
      n++; cpu += m.cpu.usage_percent;
      memU += m.memory.used_bytes; memT += m.memory.total_bytes;
      for (const d of m.disks) { dU += d.used_bytes; dT += d.total_bytes; }
      if (m.network.rate_valid) { rx += m.network.rx_bytes_per_sec; tx += m.network.tx_bytes_per_sec; }
    }
    const p = (u: number, t: number) => (t > 0 ? `${((u / t) * 100).toFixed(1)}%` : "—");
    return { cpu: n ? `${(cpu / n).toFixed(1)}%` : "—", mem: p(memU, memT), disk: p(dU, dT), net: n ? `↓ ${formatBitsPerSec(rx)} ↑ ${formatBitsPerSec(tx)}` : "—" };
  })();
  const visible = servers.filter((s) =>
    (!fGroup || placements[s.id]?.group_id === fGroup) &&
    (!fEnv || (placements[s.id]?.environment ?? "production") === fEnv) &&
    (!fStatus || s.status === fStatus));
  const envCounts = new Map<string, number>();
  for (const srv of servers) {
    const env = placements[srv.id]?.environment ?? "production";
    envCounts.set(env, (envCounts.get(env) ?? 0) + 1);
  }

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              Infrastructure overview
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Monitor and manage your registered servers.
            </p>
          </div>
          <div className="page-header-actions" style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button
              type="button"
              className="btn secondary touch"
              onClick={loadServers}
              disabled={loading}
              title="Refresh server inventory"
            >
              <RefreshCw size={14} className={loading ? "spin" : ""} style={{ marginRight: 6 }} />
              Refresh
            </button>
            <Link className="btn" href="/servers/new">
              <Plus size={15} style={{ marginRight: 6 }} /> Add server
            </Link>
          </div>
        </div>

        <section className="grid" style={{ marginTop: 24 }}>
          {[
            ["Total servers", servers.length],
            ["Online", online],
            ["Offline / pending", servers.length - online - degraded],
            ["Degraded", degraded],
            ["In maintenance", inMaint],
            ["Agent coverage", `${servers.filter((s) => s.last_seen).length}/${servers.length}`],
            ["Fleet CPU (avg)", agg.cpu],
            ["Fleet memory", agg.mem],
            ["Fleet storage", agg.disk],
            ["Network throughput", agg.net],
          ].map(([k, v]) => (
            <div className="card" key={String(k)}>
              <div className="muted" style={{ fontSize: 12 }}>
                {k}
              </div>
              <div className="metric">{loading && servers.length === 0 ? "..." : v}</div>
            </div>
          ))}
        </section>

        <section className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <div className="muted" style={{ fontSize: 12 }}>Active alerts</div>
            <div className="metric">{summary ? summary.active : "—"}</div>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              {summary && summary.critical > 0 ? `${summary.critical} critical` : "No critical alerts"}
            </div>
            <Link className="btn secondary touch" style={{ marginTop: 10 }} href="/alerts">View alerts</Link>
          </div>
          <div className="card">
            <div className="muted" style={{ fontSize: 12 }}>Environments</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
              {ENVIRONMENTS.map((env) => (
                <span key={env} className="pill pill-idle" style={{ fontSize: 12 }}>{env}: {envCounts.get(env) ?? 0}</span>
              ))}
            </div>
            <Link className="btn secondary touch" style={{ marginTop: 10 }} href="/settings">Manage placement</Link>
          </div>
          <div className="card">
            <div className="muted" style={{ fontSize: 12 }}>Server groups</div>
            <div className="metric">{groups.length}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
              {groups.slice(0, 6).map((g) => (
                <span key={g.id} className="pill pill-idle" style={{ fontSize: 12 }}>
                  <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: g.color, marginRight: 6, verticalAlign: 0 }} />
                  {g.name} ({g.server_count})
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="card" style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Latest administrative activity</h2>
          {activity.length === 0 ? <p className="muted">No recent activity.</p> : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
              {activity.map((e) => (
                <li key={e.id} style={{ fontSize: 13 }}>
                  <span className="mono">{e.action}</span> <span className="muted">by {e.actor} · {new Date(e.created_at).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          )}
          <Link className="btn secondary touch" style={{ marginTop: 10 }} href="/activity">All activity</Link>
        </section>

        <section className="card" style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Your servers</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <select className="input" style={{ maxWidth: 180 }} value={fGroup} onChange={(e) => setFGroup(e.target.value)} aria-label="Filter by group">
              <option value="">All groups</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <select className="input" style={{ maxWidth: 180 }} value={fEnv} onChange={(e) => setFEnv(e.target.value)} aria-label="Filter by environment">
              <option value="">All environments</option>
              {ENVIRONMENTS.map((env) => <option key={env} value={env}>{env}</option>)}
            </select>
            <select className="input" style={{ maxWidth: 180 }} value={fStatus} onChange={(e) => setFStatus(e.target.value)} aria-label="Filter by status">
              <option value="">All statuses</option>
              {["online", "stale", "offline", "disconnected", "pending"].map((st) => <option key={st} value={st}>{statusInfo(st).label}</option>)}
            </select>
          </div>
          {error ? (
            <div style={{ padding: "12px 0" }}>
              <div
                className="auth-banner error"
                style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}
              >
                <AlertCircle size={16} />
                <span>Could not load server inventory: {error}. Check the API URL and database.</span>
              </div>
              <button
                type="button"
                className="btn secondary touch"
                onClick={loadServers}
                disabled={loading}
              >
                <RefreshCw size={14} style={{ marginRight: 6 }} /> Try Again
              </button>
            </div>
          ) : loading && servers.length === 0 ? (
            <p className="muted">Loading server inventory...</p>
          ) : (
            <div className="table-wrap">
              <table className="table table-stack">
                <thead>
                  <tr>
                    <th>Server</th>
                    <th>ID</th>
                    <th>Type</th>
                    <th>Host</th>
                    <th>OS</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((s) => (
                    <tr key={s.id}>
                      <td data-label="Server">
                        <strong className="wrap-anywhere">{s.name}</strong>
                      </td>
                      <td data-label="ID">
                        <span className="mono wrap-anywhere" style={{ fontSize: 12 }}>
                          {s.id}
                        </span>
                      </td>
                      <td data-label="Type">{s.kind}</td>
                      <td data-label="Host" className="wrap-anywhere">
                        {s.host}
                      </td>
                      <td data-label="OS">{s.os || "—"}</td>
                      <td data-label="Status">
                        <span
                          style={{
                            color: s.status === "online" ? "#78e0b0" : s.status === "stale" ? "#f4c27b" : s.status === "offline" || s.status === "disconnected" ? "#f59aa3" : "#c0c0c0",
                            fontWeight: 500,
                            fontSize: 13,
                          }}
                        >
                          {statusInfo(s.status).label}
                        </span>
                        {s.in_maintenance && <span className="pill pill-warn" style={{ marginLeft: 8 }}>In maintenance</span>}
                      </td>
                      <td className="row-action">
                        <Link className="btn secondary touch" href={`/servers/${s.id}/overview`}>
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {servers.length === 0 && <p className="muted">No servers registered yet.</p>}
            </div>
          )}
        </section>

        <section className="grid" style={{ marginTop: 24, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
          <div className="card">
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Upcoming maintenance</h2>
            {upcoming.length === 0 ? <p className="muted">Nothing scheduled in the next 14 days.</p> : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>{upcoming.map((u, i) => <li key={i}><strong>{u.title}</strong> <span className="muted">{new Date(u.start).toLocaleString()}</span></li>)}</ul>
            )}
            <Link href="/maintenance" className="btn secondary touch" style={{ marginTop: 10 }}>Open maintenance</Link>
          </div>
          <div className="card">
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Backup health</h2>
            {!bk ? <p className="muted">Backup status unavailable.</p> : (
              <div style={{ display: "grid", gap: 4, fontSize: 13 }}>
                <span>Succeeded (24h): <strong>{bk.stats.succeeded_24h}</strong></span>
                <span>Failed (24h): <strong className={bk.stats.failed_24h ? "pill pill-bad" : ""}>{bk.stats.failed_24h}</strong></span>
                <span>Running: <strong>{bk.stats.running}</strong></span>
                <span>Last success: {bk.stats.last_success_at ? new Date(bk.stats.last_success_at).toLocaleString() : "never"}</span>
                <span>Next scheduled: {bk.next_scheduled ? new Date(bk.next_scheduled).toLocaleString() : "none"}</span>
              </div>
            )}
            <Link href="/backups" className="btn secondary touch" style={{ marginTop: 10 }}>Open backups</Link>
          </div>
        </section>
      </main>
    </Shell>
  );
}
