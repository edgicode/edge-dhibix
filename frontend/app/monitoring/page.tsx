"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { Shell } from "../../components/shell";
import { StatusPill, UsageBar } from "../../components/telemetry";
import { FleetLatest, fleetLatest, formatBitsPerSec, statusInfo } from "../../lib/api";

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

        {data && (
          <div className="card" style={{ marginTop: 18, padding: 0, overflow: "hidden" }}>
            <table className="table table-stack" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th>Server</th><th>Status</th><th>CPU</th><th>Memory</th><th>Disk</th><th>Network</th><th>Updated</th><th></th></tr></thead>
              <tbody>
                {data.servers.length === 0 && <tr><td colSpan={8} className="muted">No servers yet. <Link href="/servers/new">Add one</Link>.</td></tr>}
                {data.servers.map(({ server, metrics }) => {
                  const m = metrics?.metrics;
                  const root = m?.disks.find((d) => d.mount_point === "/") || m?.disks[0];
                  return (
                    <tr key={server.id}>
                      <td data-label="Server"><Link href={`/servers/${server.id}/overview`} className="wrap-anywhere"><b>{server.name}</b></Link><div className="muted" style={{ fontSize: 12 }}>{server.host}</div></td>
                      <td data-label="Status"><StatusPill status={metrics?.status || server.status} /></td>
                      <td data-label="CPU">{m ? <Cell v={m.cpu.usage_percent} /> : "—"}</td>
                      <td data-label="Memory">{m ? <Cell v={m.memory.used_percent} /> : "—"}</td>
                      <td data-label="Disk">{root ? <Cell v={root.used_percent} /> : "—"}</td>
                      <td data-label="Network">{m?.network.rate_valid ? <span style={{ fontSize: 12 }}>↓ {formatBitsPerSec(m.network.rx_bytes_per_sec)}<br />↑ {formatBitsPerSec(m.network.tx_bytes_per_sec)}</span> : "—"}</td>
                      <td data-label="Updated" className="muted" style={{ fontSize: 12 }}>{metrics ? ago(metrics.age_seconds) : "Never"}</td>
                      <td data-label=""><Link href={`/servers/${server.id}/monitoring`} className="btn secondary touch">Charts</Link></td>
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
