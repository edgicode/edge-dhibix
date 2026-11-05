import { ModulePage } from "../../../../components/module-page";
import { api, Server } from "../../../../lib/api";
import Link from "next/link";
import { Server as ServerIcon, Key, Activity, Bell, AlertTriangle } from "lucide-react";

// Server settings navigation hub: links to Server configuration and Agent token management.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  let server: Server | null = null;
  try {
    server = await api<Server>(`/servers/${serverId}`);
  } catch {}

  return (
    <ModulePage serverId={serverId} title="Settings">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16, marginTop: 16, marginBottom: 20 }}>
        {/* Server Card */}
        <Link
          href={`/servers/${encodeURIComponent(serverId)}/settings/server`}
          className="card touch"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            textDecoration: "none",
            color: "inherit",
            border: "1px solid #263449",
            borderRadius: 8,
            padding: "20px 22px",
            background: "#0c1524",
            transition: "all 0.15s ease",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                background: "#16263d",
                border: "1px solid #28446b",
                width: 42,
                height: 42,
                borderRadius: 8,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <ServerIcon size={22} color="#6ea8fe" />
            </div>
            <h2 style={{ fontSize: 18, margin: 0 }}>Server</h2>
          </div>
        </Link>

        {/* Agent Card */}
        <Link
          href={`/servers/${encodeURIComponent(serverId)}/settings/agent`}
          className="card touch"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            textDecoration: "none",
            color: "inherit",
            border: "1px solid #263449",
            borderRadius: 8,
            padding: "20px 22px",
            background: "#0c1524",
            transition: "all 0.15s ease",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                background: "#16263d",
                border: "1px solid #28446b",
                width: 42,
                height: 42,
                borderRadius: 8,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Key size={22} color="#6ea8fe" />
            </div>
            <h2 style={{ fontSize: 18, margin: 0 }}>Agent</h2>
          </div>
        </Link>

        <Link
          href={`/servers/${encodeURIComponent(serverId)}/settings/notifications`}
          className="card touch"
          style={{ display: "flex", alignItems: "center", textDecoration: "none", color: "inherit", border: "1px solid #263449", borderRadius: 8, padding: "20px 22px", background: "#0c1524", transition: "all 0.15s ease" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ background: "#16263d", border: "1px solid #28446b", width: 42, height: 42, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Bell size={22} color="#f59e0b" />
            </div>
            <div>
              <h2 style={{ fontSize: 18, margin: 0 }}>Notifications &amp; Webhooks</h2>
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Configure alert webhooks, Telegram, Slack, and email notifications for this server</div>
            </div>
          </div>
        </Link>

        <Link
          href={`/servers/${encodeURIComponent(serverId)}/settings/alerts`}
          className="card touch"
          style={{ display: "flex", alignItems: "center", textDecoration: "none", color: "inherit", border: "1px solid #263449", borderRadius: 8, padding: "20px 22px", background: "#0c1524", transition: "all 0.15s ease" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ background: "#16263d", border: "1px solid #28446b", width: 42, height: 42, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <AlertTriangle size={22} color="#ef4444" />
            </div>
            <div>
              <h2 style={{ fontSize: 18, margin: 0 }}>Alert Thresholds</h2>
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Custom CPU, memory, disk limits, watchdog services and alert muting</div>
            </div>
          </div>
        </Link>
      </div>

      {server && (
        <div className="card">
          <h2 style={{ fontSize: 16, margin: "0 0 12px", display: "flex", alignItems: "center", gap: 8 }}>
            <Activity size={16} color="#6ea8fe" />
            Server Summary
          </h2>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Name</div>
              <div style={{ fontWeight: 600, marginTop: 2 }}>{server.name}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Server ID</div>
              <div className="mono" style={{ fontSize: 12, marginTop: 2, color: "#6ea8fe" }}>{server.id}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Host Address</div>
              <div className="mono" style={{ fontSize: 12, marginTop: 2 }}>{server.host}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Operating System</div>
              <div style={{ marginTop: 2 }}>{server.os || "Linux"}</div>
            </div>
          </div>
        </div>
      )}
    </ModulePage>
  );
}
