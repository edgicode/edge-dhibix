import { ModulePage } from "../../../../components/module-page";
import { AgentTokenButton } from "../../../../components/agent-token-button";
import { api, Server } from "../../../../lib/api";
import { Key, Server as ServerIcon } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  let s: Server | null = null;
  try {
    s = await api<Server>(`/servers/${serverId}`);
  } catch {}

  const serverName = s?.name || "Server";

  return (
    <ModulePage serverId={serverId} title="Settings">
      <div style={{ display: "grid", gap: 20 }}>
        {/* Agent Authentication & Enrollment */}
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
            <div>
              <h2 style={{ fontSize: 18, margin: "0 0 6px", display: "flex", alignItems: "center", gap: 8 }}>
                <Key size={18} color="#6ea8fe" />
                Agent Enrollment & Authentication
              </h2>
              <p className="muted" style={{ margin: 0, fontSize: 13, maxWidth: 540 }}>
                Generate a one-time enrollment token to authenticate or re-enroll the Edgicode agent on this server.
                The token is securely salted and hashed in the database and shown only once.
              </p>
            </div>
            <AgentTokenButton serverId={serverId} serverName={serverName} />
          </div>

          <div
            style={{
              marginTop: 18,
              padding: "12px 16px",
              background: "#080e18",
              borderRadius: 8,
              border: "1px solid #263449",
              fontSize: 12,
            }}
          >
            <div style={{ fontWeight: 600, color: "#91a0b5", marginBottom: 6 }}>HOW TO USE ON HETZNER:</div>
            <p className="muted" style={{ margin: "0 0 8px" }}>
              1. Click <strong>Agent token</strong> above to generate a new credentials token.
            </p>
            <p className="muted" style={{ margin: "0 0 8px" }}>
              2. Add <code>AGENT_TOKEN</code> and <code>SERVER_ID</code> ({serverId}) to your GitHub repository secrets (or <code>/etc/edgicode-agent/agent.env</code> on the server).
            </p>
            <p className="muted" style={{ margin: 0 }}>
              3. Run the automated deployment workflow in GitHub Actions to install or update the agent.
            </p>
          </div>
        </div>

        {/* Server Metadata */}
        {s && (
          <div className="card">
            <h2 style={{ fontSize: 18, margin: "0 0 14px", display: "flex", alignItems: "center", gap: 8 }}>
              <ServerIcon size={18} color="#6ea8fe" />
              Server Information
            </h2>
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>Server Name</div>
                <div style={{ fontWeight: 600, marginTop: 2 }}>{s.name}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>Server ID (UUID)</div>
                <div className="mono" style={{ fontSize: 12, marginTop: 2, color: "#6ea8fe" }}>{s.id}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>Host / IP</div>
                <div className="mono" style={{ fontSize: 12, marginTop: 2 }}>{s.host}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>Type / Kind</div>
                <div style={{ textTransform: "capitalize", marginTop: 2 }}>{s.kind}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>Operating System</div>
                <div style={{ marginTop: 2 }}>{s.os || "Linux"}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>Registered Date</div>
                <div style={{ marginTop: 2 }}>{new Date(s.created_at).toLocaleDateString()}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </ModulePage>
  );
}
