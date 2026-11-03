"use client";

import React, { use, useEffect, useState } from "react";
import { ModulePage } from "../../../../components/module-page";
import { AgentTokenButton } from "../../../../components/agent-token-button";
import { api, Server } from "../../../../lib/api";

export default function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const [s, setServer] = useState<Server | null>(null);

  useEffect(() => {
    api<Server>(`/servers/${serverId}`)
      .then((data) => setServer(data))
      .catch(() => {});
  }, [serverId]);

  const serverName = s?.name || "Server";

  return (
    <ModulePage serverId={serverId} title="Settings">
      <div
        className="card"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 16,
        }}
      >
        <div>
          <h2 style={{ fontSize: 18, margin: 0 }}>Agent token</h2>
        </div>
        <AgentTokenButton serverId={serverId} serverName={serverName} />
      </div>
    </ModulePage>
  );
}
