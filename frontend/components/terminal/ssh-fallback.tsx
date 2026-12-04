"use client";

import { TabLink } from "../tab-link";
import { useEffect, useState } from "react";
import { ShieldAlert, SquareTerminal } from "lucide-react";
import { getTerminalStatus, statusInfo, type TerminalStatus } from "../../lib/api";

const POLL_MS = 30_000;

/**
 * Agent and SSH reachability are reported separately: a disconnected agent
 * does not mean the server is down when SSH still answers. When the agent is
 * offline but SSH is reachable with a pinned host key, offer the terminal as
 * an emergency administration path.
 */
export function SSHFallbackCard({ serverId }: { serverId:string }) {
  const [status, setStatus] = useState<TerminalStatus|null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => getTerminalStatus(serverId).then((s) => { if (alive) setStatus(s); }).catch(() => { /* status is advisory here */ });
    load();
    const t = setInterval(load, POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [serverId]);

  if (!status) return null;
  const agent = statusInfo(status.agent.status);
  const agentOffline = status.agent.status !== "online";
  const ssh = status.ssh;
  const sshLabel = !ssh.configured ? "not configured" : ssh.reachable ? "reachable" : "unreachable";
  const fallback = agentOffline && ssh.configured && ssh.reachable;

  return (
    <>
      <div className="term-status-items" style={{ marginTop: 12 }} aria-label="Connection status">
        <span className={`pill pill-${agent.tone === "ok" ? "ok" : agent.tone}`}>Agent: {agent.label}</span>
        <span className={`pill ${!ssh.configured ? "pill-idle" : ssh.reachable ? "" : "pill-bad"}`}>SSH: {sshLabel}</span>
        {ssh.configured && !ssh.host_key_trusted && <span className="pill pill-warn">Host key untrusted</span>}
      </div>
      {fallback && (
        <div className="card ssh-fallback" role="status">
          <ShieldAlert size={22} />
          <div>
            <strong>Agent offline — SSH still reachable</strong>
            <p className="muted">
              {ssh.host_key_trusted
                ? "The server is not down. Use the SSH terminal for emergency administration."
                : "The server answers on SSH. Verify and pin its host key to open an emergency session."}
            </p>
          </div>
          {status.can_open && (
            <TabLink href={`/servers/${serverId}/terminal`} className="btn touch">
              <SquareTerminal size={15} /> Open SSH terminal
            </TabLink>
          )}
        </div>
      )}
    </>
  );
}
