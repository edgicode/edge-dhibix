"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Key, Cpu, Download } from "lucide-react";
import { AgentTokenButton } from "../agent-token-button";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, NoticeBanner, useAgentData } from "./admin-ui";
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
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <div>
            <h2 style={{ fontSize: 18, margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <Key size={18} color="#6ea8fe" />
              Agent Enrollment &amp; Authentication
            </h2>
          </div>
          <AgentTokenButton serverId={serverId} serverName={serverName} />
        </div>
      </div>

      {/* Agent Version & Updates */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <div>
            <h2 style={{ fontSize: 16, margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <Download size={16} color="#6ea8fe" />
              Agent Version
            </h2>
            <div className="muted mono" style={{ fontSize: 13, marginTop: 4 }}>{server.data?.agent_version || "unknown"}</div>
          </div>
          <Link href={`/servers/${encodeURIComponent(serverId)}/settings/agent/updates`} className="btn secondary">
            Releases &amp; updates
          </Link>
        </div>
      </div>

      {/* Agent Process Controls */}
      <div className="card" style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 16, margin: "0 0 12px", display: "flex", alignItems: "center", gap: 8 }}>
          <Cpu size={16} color="#6ea8fe" />
          Agent Service Controls
        </h2>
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

      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
    </div>
  );
}
