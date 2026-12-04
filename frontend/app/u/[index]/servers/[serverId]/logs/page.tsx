import { ModulePage } from "../../../../../../components/module-page";
import { LogViewer } from "../../../../../../components/admin/log-viewer";

// System journal and /var/log files, read by the agent with bounded output.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="logs">
      <LogViewer serverId={serverId} />
    </ModulePage>
  );
}
