"use client";

import React, { use, useEffect, useState } from "react";
import { Shell } from "../../../../components/shell";
import { api, Server, LatestMetrics, formatBytes, formatBitsPerSec } from "../../../../lib/api";
import { StatusPill } from "../../../../components/telemetry";
import Link from "next/link";
import { RefreshCw, AlertCircle } from "lucide-react";

export default function ServerOverview({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const [s, setServer] = useState<Server | null>(null);
  const [metrics, setMetrics] = useState<LatestMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadServer = async () => {
    setLoading(true);
    setError("");
    try {
      const serverData = await api<Server>(`/servers/${serverId}`);
      setServer(serverData);
      try {
        const m = await api<LatestMetrics>(`/servers/${serverId}/metrics/latest`);
        setMetrics(m);
      } catch {}
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load server");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServer();
  }, [serverId]);

  return (
    <Shell>
      <main className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <Link href="/dashboard" className="muted">
            ← All servers
          </Link>
          <button
            type="button"
            className="btn secondary touch"
            onClick={loadServer}
            disabled={loading}
            title="Refresh server metrics"
          >
            <RefreshCw size={13} className={loading ? "spin" : ""} style={{ marginRight: 5 }} />
            Refresh
          </button>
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
                  <StatusPill status={s.status} />
                </div>
              </div>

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

              {metrics?.collected_at && (
                <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
                  Collected {new Date(metrics.collected_at).toLocaleString()}
                  {metrics.stale ? " · data is stale" : ""}
                </p>
              )}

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
