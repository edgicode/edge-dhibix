"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Key, RefreshCw, Server as ServerIcon, ShieldAlert, Cpu, ArrowRight } from "lucide-react";
import { AgentTokenButton } from "../agent-token-button";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, NoticeBanner, errMsg, useAgentData } from "./admin-ui";
import { api, Server, disconnectAgent, restartAgent } from "../../lib/api";

export function AgentManager({ serverId }: { serverId: string }) {
  const server = useAgentData(() => api<Server>(`/servers/${serverId}`), [serverId]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);

  const serverName = server.data?.name || "Server";

  return (
    <div>
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      <ErrorBanner message={error || server.error} />

      {/* Agent Authentication & Enrollment */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
          <div>
            <h2 style={{ fontSize: 18, margin: "0 0 6px", display: "flex", alignItems: "center", gap: 8 }}>
              <Key size={18} color="#6ea8fe" />
              Agent Enrollment &amp; Authentication
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: 13, maxWidth: 580 }}>
              Generate a one-time enrollment token to authenticate or re-enroll the Edgicode agent on this server.
              The token is securely salted and hashed in the database and shown only once.
            </p>
          </div>
          <AgentTokenButton serverId={serverId} serverName={serverName} />
        </div>

        <div
          style={{
            marginTop: 18,
            padding: "14px 16px",
            background: "#080e18",
            borderRadius: 8,
            border: "1px solid #263449",
            fontSize: 12,
          }}
        >
          <div style={{ fontWeight: 600, color: "#91a0b5", marginBottom: 6 }}>HOW TO USE ON HETZNER &amp; LINUX HOSTS:</div>
          <p className="muted" style={{ margin: "0 0 8px" }}>
            1. Click <strong>Generate Agent token</strong> above to create a new credentials token.
          </p>
          <p className="muted" style={{ margin: "0 0 8px" }}>
            2. Add <code>AGENT_TOKEN</code> and <code>SERVER_ID</code> ({serverId}) to your Hetzner configuration or <code>/etc/edgicode-agent/agent.env</code> on the server.
          </p>
          <p className="muted" style={{ margin: 0 }}>
            3. Restart the agent service (<code>systemctl restart edgicode-agent</code>) or trigger your GitHub Actions deployment.
          </p>
        </div>
      </div>

      {/* Agent Process Controls */}
      <div className="card" style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 16, margin: "0 0 4px", display: "flex", alignItems: "center", gap: 8 }}>
          <Cpu size={16} color="#6ea8fe" />
          Agent Service Controls
        </h2>
        <p className="muted" style={{ margin: "0 0 12px", fontSize: 13 }}>
          Restart the remote agent process without interrupting host workloads, or revoke credentials.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn secondary"
            onClick={() =>
              setConfirm({
                title: "Restart agent?",
                body: <p style={{ margin: 0 }}>Monitoring pauses briefly while the agent restarts.</p>,
                confirmLabel: "Restart agent",
                run: async () => {
                  await restartAgent(serverId);
                  return "Agent restart requested.";
                },
              })
            }
          >
            Restart agent
          </button>

          <button
            type="button"
            className="btn danger"
            onClick={() =>
              setConfirm({
                title: "Disconnect agent?",
                danger: true,
                body: (
                  <p style={{ margin: 0 }}>
                    The agent&apos;s credential is revoked immediately. The server and its history stay in Edgicode; generate a new agent token to reconnect.
                  </p>
                ),
                confirmLabel: "Disconnect",
                run: async () => {
                  await disconnectAgent(serverId);
                  return "Agent disconnected.";
                },
              })
            }
          >
            Disconnect agent…
          </button>
        </div>
      </div>

      {/* Linked Server Configuration */}
      <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h2 style={{ fontSize: 15, margin: "0 0 4px", display: "flex", alignItems: "center", gap: 8 }}>
            <ServerIcon size={16} color="#6ea8fe" />
            Server Properties &amp; Policies
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Configure hostname, environment, maintenance windows, alert thresholds, and system power actions in Server settings.
          </p>
        </div>
        <Link
          href={`/servers/${encodeURIComponent(serverId)}/settings/server`}
          className="btn secondary"
          style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}
        >
          <span>Server settings</span>
          <ArrowRight size={14} />
        </Link>
      </div>

      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
    </div>
  );
}
