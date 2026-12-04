import { ModulePage } from "../../../../../../components/module-page";
import { TerminalWorkspace } from "../../../../../../components/terminal/terminal-workspace";

// Interactive SSH terminal. The browser never holds SSH credentials: it asks
// the API for a single-use ticket and the API brokers the SSH PTY over a
// WebSocket, with host-key pinning, session limits and audit logging.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="terminal">
      <TerminalWorkspace serverId={serverId} />
    </ModulePage>
  );
}
