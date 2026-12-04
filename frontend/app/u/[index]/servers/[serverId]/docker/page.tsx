import { ModulePage } from "../../../../../../components/module-page";
import { DockerManager } from "../../../../../../components/admin/docker-manager";

// Docker Engine administration through the agent's local socket; the API never touches Docker.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="docker">
      <DockerManager serverId={serverId} />
    </ModulePage>
  );
}
