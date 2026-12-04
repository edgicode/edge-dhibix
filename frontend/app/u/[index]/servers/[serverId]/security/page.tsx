import { ModulePage } from "../../../../../../components/module-page";
import { SecurityManager } from "../../../../../../components/admin/security-manager";

// Firewall and local users & groups. Every change is an audited agent operation.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="security">
      <SecurityManager serverId={serverId} />
    </ModulePage>
  );
}
