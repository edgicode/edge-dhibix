"use client";

import React, { use } from "react";
import { Shell } from "../../../../components/shell";
import { LatestMetrics, formatBytes, formatBitsPerSec } from "../../../../lib/api";
import { useLiveMetrics } from "../../../../lib/use-live-metrics";
import { FreshnessBanner, LiveNote } from "../../../../components/live-indicator";
import { StatusPill } from "../../../../components/telemetry";
import Link from "next/link";
import { RefreshCw, AlertCircle, Activity } from "lucide-react";

export default function ServerOverview({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const live = useLiveMetrics(serverId);
  const { server: s, metrics, loading, error } = live;

  return (
    <Shell>
      <main className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 8, flexWrap: "wrap" }}>
          <Link href="/dashboard" className="muted">
            ← All servers
          </Link>
          <div style={{ display: "flex", gap: 8 }}>
            <Link href={`/servers/${serverId}/monitoring`} className="btn secondary touch">
              <Activity size={13} style={{ marginRight: 5 }} />
              Charts
            </Link>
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

              <FreshnessBanner live={live} />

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

              <p className="muted" style={{ fontSize: 12, marginTop: 24 }}>
                Last agent contact:{" "}
                {s.last_seen ? new Date(s.last_seen).toLocaleString() : "Not yet connected"}
              </p>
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
