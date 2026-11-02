import { ModulePage } from "../../../../components/module-page";
import { CollectedNote, NoTelemetry, UsageBar, sectionFailed } from "../../../../components/telemetry";
import { formatBytes, latestMetrics } from "../../../../lib/api";

export const dynamic = "force-dynamic";

// Every mounted filesystem reported by the agent (statfs), pseudo/temporary
// filesystems and duplicate bind mounts already excluded by the agent.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  const l = await latestMetrics(serverId);
  if (!l) return <ModulePage serverId={serverId} title="storage"><NoTelemetry /></ModulePage>;
  const m = l.metrics;
  const failed = sectionFailed(l, "disk");
  const disks = [...m.disks].sort((a, b) => a.mount_point.localeCompare(b.mount_point));
  const total = disks.reduce((n, d) => n + d.total_bytes, 0);
  const used = disks.reduce((n, d) => n + d.used_bytes, 0);
  const avail = disks.reduce((n, d) => n + d.available_bytes, 0);
  return (
    <ModulePage serverId={serverId} title="storage">
      {failed && <div className="card" style={{ marginBottom: 14 }}><p className="muted" style={{ margin: 0 }}>Disk usage could not be collected this round: {failed}</p></div>}
      <section className="grid metric-grid">
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Filesystems</div><div className="metric metric-sm">{disks.length}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Total capacity</div><div className="metric metric-sm">{formatBytes(total)}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Used</div><div className="metric metric-sm">{formatBytes(used)}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Available</div><div className="metric metric-sm">{formatBytes(avail)}</div></div>
      </section>
      <h2 className="section-title">Mounted filesystems</h2>
      <div className="card">
        {disks.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No disk-backed filesystems were reported.</p>
        ) : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Mount</th><th>Device</th><th>Type</th><th>Size</th><th>Used</th><th>Available</th><th>Usage</th></tr></thead>
              <tbody>
                {disks.map((d) => (
                  <tr key={d.mount_point}>
                    <td data-label="Mount" className="mono wrap-anywhere">{d.mount_point}</td>
                    <td data-label="Device" className="mono wrap-anywhere">{d.device || "—"}</td>
                    <td data-label="Type">{d.fs_type || "—"}</td>
                    <td data-label="Size">{formatBytes(d.total_bytes)}</td>
                    <td data-label="Used">{formatBytes(d.used_bytes)}</td>
                    <td data-label="Available">{formatBytes(d.available_bytes)}</td>
                    <td data-label="Usage" style={{ minWidth: 110 }}>{d.used_percent.toFixed(1)}%<UsageBar percent={d.used_percent} label={`${d.mount_point} usage`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <CollectedNote metrics={l} />
    </ModulePage>
  );
}
