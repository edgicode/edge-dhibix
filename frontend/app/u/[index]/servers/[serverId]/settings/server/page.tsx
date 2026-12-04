import { ModulePage } from "../../../../../../../components/module-page";
import { SettingsManager } from "../../../../../../../components/admin/settings-manager";

// Server settings: profile, monitoring, power lifecycle, and restrictions.
export default async function ServerSettingsPage({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="Server Settings">
      <SettingsManager serverId={serverId} />
    </ModulePage>
  );
}
