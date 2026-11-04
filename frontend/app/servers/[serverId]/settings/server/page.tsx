import { ModulePage } from "../../../../../components/module-page";
import { SettingsNav } from "../../../../../components/admin/settings-nav";
import { SettingsManager } from "../../../../../components/admin/settings-manager";

// Server settings: profile, monitoring, power lifecycle, and restrictions.
export default async function ServerSettingsPage({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="Server Settings">
      <SettingsNav serverId={serverId} activeTab="server" />
      <SettingsManager serverId={serverId} />
    </ModulePage>
  );
}
