import { Shell } from "../../../../components/shell";
import { api, Server } from "../../../../lib/api";
import { AgentTokenButton } from "../../../../components/agent-token-button";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function ServerOverview({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  let s: Server | null = null;
  let metrics: any = null;
  let error = "";

  try {
    s = await api<Server>(`/servers/${serverId}`);
    try {
      metrics = await api(`/servers/${serverId}/metrics/latest`);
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
                  <span className="pill">{s.status}</span>
                  <AgentTokenButton serverId={s.id} serverName={s.name} />
                </div>
              </div>

              <section className="grid metric-grid" style={{ marginTop: 24 }}>
                {[
                  ["CPU", metrics ? `${metrics.cpu_percent}%` : "Waiting"],
                  [
                    "Memory",
                    metrics
                      ? `${(metrics.memory_used_bytes / 1024 ** 3).toFixed(1)} / ${(metrics.memory_total_bytes / 1024 ** 3).toFixed(1)} GB`
                      : "Waiting",
                  ],
                  [
                    "Disk",
                    metrics
                      ? `${(metrics.disk_used_bytes / 1024 ** 3).toFixed(1)} / ${(metrics.disk_total_bytes / 1024 ** 3).toFixed(1)} GB`
                      : "Waiting",
                  ],
                  ["Load average", metrics ? metrics.load1 : "Waiting"],
                ].map(([k, v]) => (
                  <div className="card" key={String(k)}>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {k}
                    </div>
                    <div className="metric metric-sm wrap-anywhere">
                      {v}
                    </div>
                  </div>
                ))}
              </section>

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
