import Link from "next/link";
import { Shell } from "./shell";

export function ModulePage({ serverId, title, children }: { serverId: string; title: string; children?: React.ReactNode }) {
  return (
    <Shell>
      <main className="content">
        <Link href={`/servers/${serverId}/overview`} className="muted back-link">← Server overview</Link>
        <h1 className="page-title" style={{ textTransform: "capitalize" }}>{title}</h1>
        {children ?? (
          <div className="card">
            <p>This module is scaffolded but not enabled in the initial secure MVP.</p>
            <p className="muted">Implement with server-scoped authorization, agent RPC allowlists, SSH host-key verification and audit logging before enabling operations.</p>
          </div>
        )}
      </main>
    </Shell>
  );
}
