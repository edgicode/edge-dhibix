import { Shell } from "../../../../components/shell";
import { api, Server, LatestMetrics, formatBytes, formatBitsPerSec } from "../../../../lib/api";
import { StatusPill } from "../../../../components/telemetry";
import { AgentTokenButton } from "../../../../components/agent-token-button";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function ServerOverview({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  let s: Server | null = null;
  let metrics: LatestMetrics | null = null;
  let error = "";

  try {
    s = await api<Server>(`/servers/${serverId}`);
    try {
      metrics = await api<LatestMetrics>(`/servers/${serverId}/metrics/latest`);
    } catch {}
  } catch (e) {
    error = e instanceof Error ? e.message : "Unable to load server";
  }

  const tabs = [
    "health",
    "storage",
    "networking",
    "files",
    "terminal",
    "processes",
    "services",
    "docker",
    "logs",
    "security",
    "monitoring",
    "backups",
    "settings",
  ];

  return (
    <Shell>
      <main className="content">
        <Link href="/dashboard" className="muted">
          ← All servers
        </Link>
        {error ? (
          <p>{error}</p>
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
                  <AgentTokenButton serverId={s.id} serverName={s.name} />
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

              <nav className="grid nav-grid" style={{ marginTop: 20 }} aria-label="Server management">
                {tabs.map((t) => (
                  <Link
                    className="card nav-card"
                    href={`/servers/${serverId}/${t}`}
                    key={t}
                    style={{ textTransform: "capitalize" }}
                  >
                    <span>{t}</span> <span className="muted">→</span>
                  </Link>
                ))}
              </nav>

              <p className="muted" style={{ fontSize: 12, marginTop: 20 }}>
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
