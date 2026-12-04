import { ModulePage } from "../../../../../../components/module-page";
import { ServiceManager } from "../../../../../../components/admin/service-manager";

// systemd services. Every action is an allowlisted, audited agent operation.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="services">
      <ServiceManager serverId={serverId} />
    </ModulePage>
  );
}
