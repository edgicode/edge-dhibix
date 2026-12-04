import { ModulePage } from "../../../../../../components/module-page";
import { FileManager } from "../../../../../../components/file-manager";

// File manager. Every action is an audited operation executed by the agent,
// which confines paths to its FILE_ROOTS and blocks credential files.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="files">
      <FileManager serverId={serverId} />
    </ModulePage>
  );
}
