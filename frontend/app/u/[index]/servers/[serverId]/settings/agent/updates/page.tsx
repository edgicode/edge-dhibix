import { ModulePage } from "../../../../../../../../components/module-page";
import { AgentUpdates } from "../../../../../../../../components/admin/agent-updates";

// Agent updates: current agent version, published releases and self-update.
export default async function AgentUpdatesPage({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="Agent Updates">
      <AgentUpdates serverId={serverId} />
    </ModulePage>
  );
}
