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
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginTop: 18,
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <h1 style={{ fontSize: 27, margin: "0 0 6px" }}>{s.name}</h1>
                  <p className="muted" style={{ margin: 0 }}>
                    {s.host} · {s.kind} · {s.os}
                  </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="pill">{s.status}</span>
                  <AgentTokenButton serverId={s.id} serverName={s.name} />
                </div>
              </div>

              <section className="grid" style={{ marginTop: 24 }}>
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
                    <div className="metric" style={{ fontSize: 20 }}>
                      {v}
                    </div>
                  </div>
                ))}
              </section>

              <div
                className="grid"
                style={{ gridTemplateColumns: "repeat(3,minmax(0,1fr))", marginTop: 20 }}
              >
                {tabs.map((t) => (
                  <Link
                    className="card"
                    href={`/servers/${serverId}/${t}`}
                    key={t}
                    style={{ textTransform: "capitalize" }}
                  >
                    {t} <span className="muted">→</span>
                  </Link>
                ))}
              </div>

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
