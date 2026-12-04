"use client";

import React, { useCallback, useEffect, useState } from "react";
import { TabLink } from "../../../../components/tab-link";
import { RefreshCw } from "lucide-react";
import { Shell } from "../../../../components/shell";
import { StatusPill, UsageBar } from "../../../../components/telemetry";
import { FleetLatest, HistoryPoint, fleet, fleetLatest, formatBitsPerSec, statusInfo } from "../../../../lib/api";

const ORDER = ["online", "stale", "offline", "disconnected", "pending"];

export default function FleetMonitoring() {
  const [data, setData] = useState<FleetLatest | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const d = await fleetLatest();
    setFailed(!d);
    if (d) setData(d);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 10000);
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);

  return (
    <Shell>
      <main className="content">
        <div className="page-header">
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>Monitoring</h1>
            <p className="muted" style={{ margin: 0 }}>Live health of every server. Updates every 10 seconds.</p>
          </div>
          <div className="page-header-actions">
            <button type="button" className="btn secondary touch" onClick={() => { setLoading(true); load(); }} disabled={loading}>
              <RefreshCw size={13} className={loading ? "spin" : ""} style={{ marginRight: 5 }} /> Refresh
            </button>
          </div>
        </div>

        <section className="grid metric-grid" style={{ marginTop: 20 }}>
          <div className="card"><div className="muted" style={{ fontSize: 12 }}>Total servers</div><div className="metric metric-sm">{data?.total ?? "—"}</div></div>
          {ORDER.filter((k) => k !== "pending" || (data?.status_count?.pending ?? 0) > 0).map((k) => (
            <div className="card" key={k}>
              <div className="muted" style={{ fontSize: 12 }}>{statusInfo(k).label}</div>
              <div className="metric metric-sm">{data?.status_count?.[k] ?? 0}</div>
            </div>
          ))}
        </section>

        {failed && !data && <p className="muted" style={{ marginTop: 20 }}>Unable to load fleet metrics.</p>}
        {loading && !data && <p className="muted" style={{ marginTop: 20 }}>Loading…</p>}

        {data && data.servers.length > 0 && <Compare servers={data.servers.map((x) => ({ id: x.server.id, name: x.server.name }))} />}

        {data && (
          <div className="card" style={{ marginTop: 18, padding: 0, overflow: "hidden" }}>
            <table className="table table-stack" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th>Server</th><th>Status</th><th>CPU</th><th>Memory</th><th>Disk</th><th>Network</th><th>Updated</th><th></th></tr></thead>
              <tbody>
                {data.servers.length === 0 && <tr><td colSpan={8} className="muted">No servers yet. <TabLink href="/servers/new">Add one</TabLink>.</td></tr>}
                {data.servers.map(({ server, metrics }) => {
                  const m = metrics?.metrics;
                  const root = m?.disks.find((d) => d.mount_point === "/") || m?.disks[0];
                  return (
                    <tr key={server.id}>
                      <td data-label="Server"><TabLink href={`/servers/${server.id}/overview`} className="wrap-anywhere"><b>{server.name}</b></TabLink><div className="muted" style={{ fontSize: 12 }}>{server.host}</div></td>
                      <td data-label="Status"><StatusPill status={metrics?.status || server.status} /></td>
                      <td data-label="CPU">{m ? <Cell v={m.cpu.usage_percent} /> : "—"}</td>
                      <td data-label="Memory">{m ? <Cell v={m.memory.used_percent} /> : "—"}</td>
                      <td data-label="Disk">{root ? <Cell v={root.used_percent} /> : "—"}</td>
                      <td data-label="Network">{m?.network.rate_valid ? <span style={{ fontSize: 12 }}>↓ {formatBitsPerSec(m.network.rx_bytes_per_sec)}<br />↑ {formatBitsPerSec(m.network.tx_bytes_per_sec)}</span> : "—"}</td>
                      <td data-label="Updated" className="muted" style={{ fontSize: 12 }}>{metrics ? ago(metrics.age_seconds) : "Never"}</td>
                      <td data-label=""><TabLink href={`/servers/${server.id}/monitoring`} className="btn secondary touch">Charts</TabLink></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </Shell>
  );
}

function Cell({ v }: { v: number }) {
  return <div style={{ minWidth: 70 }}><span style={{ fontSize: 13 }}>{v.toFixed(1)}%</span><UsageBar percent={v} label="usage" /></div>;
}
function ago(s: number) {
  if (s < 60) return `${Math.round(s)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

const COLORS = ["#3b82f6", "#22c55e", "#f59e0b", "#ef4444", "#a855f7", "#14b8a6", "#ec4899", "#84cc16"];

function Compare({ servers }: { servers: { id: string; name: string }[] }) {
  const [sel, setSel] = useState<string[]>([]);
  const [range, setRange] = useState("1h");
  const [series, setSeries] = useState<Record<string, { points: HistoryPoint[] }>>({});
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (sel.length === 0) { setSeries({}); return; }
    fleet.history(sel, range).then((r) => { setSeries(r.series || {}); setErr(null); }).catch((e) => setErr(e instanceof Error ? e.message : "Could not load history"));
  }, [sel, range]);
  const toggle = (id: string) => setSel((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 8 ? p : [...p, id]));
  return (
    <section className="card" style={{ marginTop: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>Compare servers</h2>
        <select className="input" style={{ maxWidth: 120 }} value={range} onChange={(e) => setRange(e.target.value)} aria-label="History range">
          {["15m", "1h", "6h", "24h", "7d", "30d"].map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "10px 0" }}>
        {servers.map((s) => {
          const i = sel.indexOf(s.id);
          return <button key={s.id} type="button" className={i >= 0 ? "btn touch" : "btn secondary touch"} style={i >= 0 ? { borderColor: COLORS[i] } : undefined} onClick={() => toggle(s.id)}>{i >= 0 && <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: COLORS[i], marginRight: 6 }} />}{s.name}</button>;
        })}
      </div>
      {err && <p className="muted">{err}</p>}
      {sel.length === 0 ? <p className="muted">Pick up to 8 servers to compare their history side by side.</p> : (
        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
          <Chart title="CPU %" sel={sel} series={series} pick={(p) => p.cpu_avg} />
          <Chart title="Memory %" sel={sel} series={series} pick={(p) => p.memory_avg} />
        </div>
      )}
    </section>
  );
}

function Chart({ title, sel, series, pick }: { title: string; sel: string[]; series: Record<string, { points: HistoryPoint[] }>; pick: (p: HistoryPoint) => number | null | undefined }) {
  const W = 600, H = 180;
  let t0 = Infinity, t1 = -Infinity;
  for (const id of sel) for (const p of series[id]?.points ?? []) { const t = new Date(p.t).getTime(); t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
  const span = t1 > t0 ? t1 - t0 : 1;
  return (
    <div>
      <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{title}</div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: H, border: "1px solid var(--border, #333)", borderRadius: 6 }} role="img" aria-label={`${title} comparison chart`}>
        {[25, 50, 75].map((y) => <line key={y} x1={0} x2={W} y1={H - (y / 100) * H} y2={H - (y / 100) * H} stroke="currentColor" opacity={0.1} />)}
        {sel.map((id, i) => {
          const pts = (series[id]?.points ?? []).filter((p) => pick(p) != null).map((p) => `${(((new Date(p.t).getTime() - t0) / span) * W).toFixed(1)},${(H - (Math.min(100, pick(p) as number) / 100) * H).toFixed(1)}`);
          return pts.length > 1 ? <polyline key={id} points={pts.join(" ")} fill="none" stroke={COLORS[i]} strokeWidth={1.5} /> : null;
        })}
      </svg>
    </div>
  );
}
