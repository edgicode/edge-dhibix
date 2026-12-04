import { ModulePage } from "../../../../../../../components/module-page";
import { AgentManager } from "../../../../../../../components/admin/agent-manager";

// Agent settings: enrollment tokens, credentials rotation, and agent service controls.
export default async function AgentSettingsPage({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="Agent Settings">
      <AgentManager serverId={serverId} />
    </ModulePage>
  );
}
