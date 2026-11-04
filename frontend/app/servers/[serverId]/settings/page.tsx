import { ModulePage } from "../../../../components/module-page";
import { SettingsManager } from "../../../../components/admin/settings-manager";

// Server settings, agent controls and verified reboot/shutdown.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="settings">
      <SettingsManager serverId={serverId} />
    </ModulePage>
  );
}
