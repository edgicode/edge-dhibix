import { ModulePage } from "../../../../components/module-page";
import { SettingsNav } from "../../../../components/admin/settings-nav";
import { api, Server } from "../../../../lib/api";
import Link from "next/link";
import { Server as ServerIcon, Key, ArrowRight, Shield, Cpu, Activity } from "lucide-react";

// Server settings navigation hub: links to Server configuration and Agent token management.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  let server: Server | null = null;
  try {
    server = await api<Server>(`/servers/${serverId}`);
  } catch {}

  const serverName = server?.name || "Server";

  return (
    <ModulePage serverId={serverId} title="Settings">
      <SettingsNav serverId={serverId} activeTab="overview" />

      <div style={{ marginBottom: 20 }}>
        <p className="muted" style={{ margin: "4px 0 0", fontSize: 14 }}>
          Choose a settings category to configure server preferences, maintenance, or manage the agent token and authentication.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16, marginBottom: 20 }}>
        {/* Server Card */}
        <Link
          href={`/servers/${encodeURIComponent(serverId)}/settings/server`}
          className="card touch"
          style={{
            display: "flex",
            flexDirection: "column",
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
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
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
              <div>
                <h2 style={{ fontSize: 18, margin: 0 }}>Server</h2>
                <span className="muted" style={{ fontSize: 12 }}>Profile, restrictions &amp; power</span>
              </div>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              Manage general properties, environment tags, server profile, filesystem roots, command restrictions, maintenance windows, and verified reboot or shutdown actions.
            </p>
          </div>
          <div
            style={{
              marginTop: 20,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              color: "#6ea8fe",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <span>Open Server settings</span>
            <ArrowRight size={14} />
          </div>
        </Link>

        {/* Agent Card */}
        <Link
          href={`/servers/${encodeURIComponent(serverId)}/settings/agent`}
          className="card touch"
          style={{
            display: "flex",
            flexDirection: "column",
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
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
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
              <div>
                <h2 style={{ fontSize: 18, margin: 0 }}>Agent</h2>
                <span className="muted" style={{ fontSize: 12 }}>Enrollment, credentials &amp; token</span>
              </div>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              Generate one-time agent authentication tokens, copy Hetzner agent.env configuration snippets, rotate credentials, and restart the background agent process.
            </p>
          </div>
          <div
            style={{
              marginTop: 20,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              color: "#6ea8fe",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <span>Open Agent &amp; Token</span>
            <ArrowRight size={14} />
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
