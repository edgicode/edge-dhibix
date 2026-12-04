import { ModulePage } from "../../../../../../components/module-page";
import { PackageManager } from "../../../../../../components/admin/package-manager";

// Installed packages, available and security updates, install/remove/upgrade.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="packages">
      <PackageManager serverId={serverId} />
    </ModulePage>
  );
}
