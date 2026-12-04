"use client";

import React, { use } from "react";
import { Shell } from "../../../../../../components/shell";
import { LatestMetrics, Server, formatBytes, formatBitsPerSec, formatDuration } from "../../../../../../lib/api";
import { useLiveMetrics } from "../../../../../../lib/use-live-metrics";
import { FreshnessBanner, LiveNote } from "../../../../../../components/live-indicator";
import { StatusPill } from "../../../../../../components/telemetry";
import { OperationsPanel } from "../../../../../../components/operations-panel";
import { SSHFallbackCard } from "../../../../../../components/terminal/ssh-fallback";
import { TabLink } from "../../../../../../components/tab-link";
import { RefreshCw, AlertCircle, Activity } from "lucide-react";

export default function ServerOverview({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const live = useLiveMetrics(serverId);
  const { server: s, metrics, loading, error } = live;

  return (
    <Shell>
      <main className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 8, flexWrap: "wrap" }}>
          <TabLink href="/dashboard" className="muted">
            ← All servers
          </TabLink>
          <div style={{ display: "flex", gap: 8 }}>
            <TabLink href={`/servers/${serverId}/monitoring`} className="btn secondary touch">
              <Activity size={13} style={{ marginRight: 5 }} />
              Charts
            </TabLink>
            <button
              type="button"
              className="btn secondary touch"
              onClick={live.refresh}
              disabled={loading}
              title="Refresh server metrics"
            >
              <RefreshCw size={13} className={loading ? "spin" : ""} style={{ marginRight: 5 }} />
              Refresh
            </button>
          </div>
        </div>

        {error ? (
          <div className="auth-banner error" style={{ margin: "20px 0" }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        ) : loading && !s ? (
          <p className="muted">Loading server details...</p>
        ) : (
          s && (
            <>
              <div className="page-header">
                <div className="page-header-text">
                  <h1 className="page-title wrap-anywhere" style={{ margin: "0 0 6px" }}>{s.name}</h1>
                  <p className="muted wrap-anywhere" style={{ margin: 0 }}>
                    {s.host} · {s.kind} · {s.os}
                  </p>
                </div>
                <div className="page-header-actions">
                  <StatusPill status={live.status} />
                </div>
              </div>

              {s.in_maintenance && (
                <div className="auth-banner" style={{ margin: "0 0 16px" }}>
                  <AlertCircle size={16} />
                  <span>This server is in a maintenance window. Alerts are paused and reboots or brief outages are expected.</span>
                </div>
              )}

              <FreshnessBanner live={live} />
              <SSHFallbackCard serverId={serverId} />

              <section className="grid metric-grid" style={{ marginTop: 24 }}>
                {metricCards(metrics).map(([k, v, sub]) => (
                  <div className="card" key={k}>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {k}
                    </div>
                    <div className="metric metric-sm wrap-anywhere">{v}</div>
                    {sub && (
                      <div className="muted wrap-anywhere" style={{ fontSize: 12, marginTop: 4 }}>
                        {sub}
                      </div>
                    )}
                  </div>
                ))}
              </section>

              <LiveNote live={live} />

              <section className="card" style={{ marginTop: 24 }} aria-labelledby="system-info-title">
                <h2 id="system-info-title" style={{ fontSize: 15, margin: "0 0 12px" }}>System information</h2>
                <dl
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: "12px 24px",
                    margin: 0,
                  }}
                >
                  {systemInfo(s, metrics).map(([k, v]) => (
                    <div key={k} style={{ minWidth: 0 }}>
                      <dt className="muted" style={{ fontSize: 12 }}>{k}</dt>
                      <dd className="wrap-anywhere" style={{ margin: "2px 0 0", fontSize: 14 }}>{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <OperationsPanel serverId={serverId} />
            </>
          )
        )}
      </main>
    </Shell>
  );
}

type Card = [string, string, string?];

// All values come from the agent's structured snapshot; nothing is estimated.
function metricCards(l: LatestMetrics | null): Card[] {
  const m = l?.metrics;
  if (!m) return ["CPU", "Memory", "Disk", "Swap", "Network in", "Network out", "Load average"].map((k) => [k, "Waiting"] as Card);

  const failed = (section: string) => (m.errors || []).some((e) => e.startsWith(section + ":"));
  const root = m.disks.find((d) => d.mount_point === "/") || m.disks[0];
  const net = m.network;
  const cores = m.system.logical_cores || m.cpu.cores;

  return [
    ["CPU", failed("cpu") ? "Unavailable" : `${m.cpu.usage_percent.toFixed(1)}%`, `${m.cpu.cores} cores`],
    [
      "Memory",
      `${m.memory.used_percent.toFixed(1)}%`,
      `${formatBytes(m.memory.used_bytes)} of ${formatBytes(m.memory.total_bytes)} · ${formatBytes(m.memory.available_bytes)} available`,
    ],
    root
      ? ["Disk", `${root.used_percent.toFixed(1)}%`, `${root.mount_point}: ${formatBytes(root.used_bytes)} of ${formatBytes(root.total_bytes)}${m.disks.length > 1 ? ` · ${m.disks.length} filesystems` : ""}`]
      : ["Disk", "No disks"],
    m.swap.total_bytes > 0
      ? ["Swap", `${m.swap.used_percent.toFixed(1)}%`, `${formatBytes(m.swap.used_bytes)} of ${formatBytes(m.swap.total_bytes)}`]
      : ["Swap", "Not configured"],
    ["Network in", net.rate_valid ? formatBitsPerSec(net.rx_bytes_per_sec) : "Measuring…"],
    ["Network out", net.rate_valid ? formatBitsPerSec(net.tx_bytes_per_sec) : "Measuring…"],
    [
      "Load average",
      m.system.load1.toFixed(2),
      `5m ${m.system.load5.toFixed(2)} · 15m ${m.system.load15.toFixed(2)}${cores ? ` · ${((m.system.load1 / cores) * 100).toFixed(0)}% of ${cores} cores` : ""}`,
    ],
  ];
}

const NR = "Not reported";

function formatTime(iso?: string): string {
  if (!iso) return NR;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? NR : d.toLocaleString();
}

function ipList(ips?: string[]): string {
  return ips && ips.length ? ips.join(", ") : NR;
}

// Static host facts. Prefer the live agent snapshot, fall back to the server record.
function systemInfo(s: Server, l: LatestMetrics | null): [string, string][] {
  const sys = l?.metrics?.system;
  const cores = sys?.logical_cores || l?.metrics?.cpu?.cores || s.logical_cores;
  const mem = l?.metrics?.memory?.total_bytes || s.memory_total_bytes;
  const uptime = sys?.uptime_seconds;
  return [
    ["Hostname", sys?.hostname || s.hostname || NR],
    ["Operating system", sys?.os || s.os || NR],
    ["Kernel version", sys?.kernel || s.kernel || NR],
    ["Architecture", sys?.arch || s.arch || NR],
    ["CPU model", sys?.cpu_model || s.cpu_model || NR],
    ["CPU cores", cores ? String(cores) : NR],
    ["Total memory", mem ? formatBytes(mem) : NR],
    ["Uptime", uptime && uptime > 0 ? formatDuration(uptime) : NR],
    ["Public IP addresses", ipList(l?.ip_addresses?.public_ips)],
    ["Private IP addresses", ipList(l?.ip_addresses?.private_ips)],
    ["Last agent heartbeat", s.last_seen ? formatTime(s.last_seen) : "Not yet connected"],
    ["Last telemetry collected", formatTime(l?.collected_at || s.last_collected_at)],
  ];
}
