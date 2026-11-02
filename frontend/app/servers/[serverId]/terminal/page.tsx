import { ModulePage } from "../../../../components/module-page";

// Responsive layout prepared for the future terminal. Interactive sessions stay
// disabled until server-scoped authorization, allowlists and audit logging exist.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="terminal">
      <div className="card terminal-card">
        <div className="terminal-toolbar">
          <span className="muted">Session: not connected</span>
          <div className="terminal-actions">
            {["Ctrl", "Esc", "Tab", "↑", "↓"].map((k) => (
              <button key={k} type="button" className="btn secondary touch" disabled>{k}</button>
            ))}
          </div>
        </div>
        <pre className="terminal-screen" aria-label="Terminal output">{`$ terminal access is not enabled in the secure MVP
$ requires: server-scoped authorization · agent RPC allowlist · SSH host-key verification · audit logging`}</pre>
        <div className="terminal-input-row">
          <input className="input mono" placeholder="Command input disabled" disabled aria-label="Terminal command" />
          <button type="button" className="btn touch" disabled>Send</button>
        </div>
      </div>
    </ModulePage>
  );
}
