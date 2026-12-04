import { ModulePage } from "../../../../../../components/module-page";
import { ProcessManager } from "../../../../../../components/admin/process-manager";

// Process list and signals. Every action is an allowlisted, audited agent operation.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="processes">
      <ProcessManager serverId={serverId} />
    </ModulePage>
  );
}
