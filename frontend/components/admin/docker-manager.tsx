"use client";

import React, { useMemo, useState } from "react";
import {
  ContainerAction, DockerContainer, DockerImage, dockerAction, dockerContainers, dockerEvents, dockerImagePull, dockerImageRemove,
  dockerImages, dockerInfo, dockerInspect, dockerLogs, dockerNetworks, dockerStats, dockerVolumes, formatBytes,
} from "../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, LogView, Modal, NoticeBanner, RefreshButton, Tabs, errMsg, pillFor, useAgentData } from "./admin-ui";

type Tab = "containers" | "images" | "volumes" | "networks" | "events";
const TABS: { key: Tab; label: string }[] = [
  { key: "containers", label: "Containers" }, { key: "images", label: "Images" },
  { key: "volumes", label: "Volumes" }, { key: "networks", label: "Networks" }, { key: "events", label: "Events" },
];

const stateTone = (s: string) => (s === "running" ? "ok" : s === "paused" || s === "restarting" ? "warn" : s === "dead" ? "bad" : "idle");
const str = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : String(v));
const fmtDate = (s?: string) => (s ? new Date(s).toLocaleString() : "—");

export function DockerManager({ serverId }: { serverId: string }) {
  const info = useAgentData(() => dockerInfo(serverId), [serverId]);
  const [tab, setTab] = useState<Tab>("containers");
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);

  if (!info.data && info.loading) return <div className="card"><p className="muted" style={{ margin: 0 }}>Checking Docker…</p></div>;
  if (info.error && !info.data) return <><ErrorBanner message={info.error} /><RefreshButton loading={info.loading} onClick={info.reload} label="Retry" /></>;
  if (info.data && !info.data.available) {
    return (
      <div className="card">
        <p style={{ marginTop: 0 }}><strong>Docker is not available on this server.</strong></p>
        <p className="muted" style={{ fontSize: 13 }}>{info.data.error || "The Docker Engine socket could not be reached. Docker may not be installed or the daemon is stopped."}</p>
        <RefreshButton loading={info.loading} onClick={info.reload} label="Check again" />
      </div>
    );
  }
  const i = info.data?.info ?? {};
  const v = info.data?.version ?? {};

  return (
    <div>
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      <section className="grid metric-grid" style={{ marginBottom: 14 }}>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Engine</div><div className="metric metric-sm">{str(v.Version)}</div><div className="muted" style={{ fontSize: 12, marginTop: 4 }}>API {str(v.ApiVersion)}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Containers</div><div className="metric metric-sm">{str(i.Containers)}</div><div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{str(i.ContainersRunning)} running · {str(i.ContainersPaused)} paused · {str(i.ContainersStopped)} stopped</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Images</div><div className="metric metric-sm">{str(i.Images)}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Storage driver</div><div className="metric metric-sm">{str(i.Driver)}</div><div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{str(i.OperatingSystem)}</div></div>
      </section>
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === "containers" && <Containers serverId={serverId} setConfirm={setConfirm} />}
      {tab === "images" && <Images serverId={serverId} setConfirm={setConfirm} setNotice={setNotice} />}
      {tab === "volumes" && <Volumes serverId={serverId} />}
      {tab === "networks" && <Networks serverId={serverId} />}
      {tab === "events" && <Events serverId={serverId} />}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
    </div>
  );
}

type SetConfirm = (s: ConfirmSpec | null) => void;

function Containers({ serverId, setConfirm }: { serverId: string; setConfirm: SetConfirm }) {
  const [all, setAll] = useState(true);
  const { data, loading, error, reload } = useAgentData(() => dockerContainers(serverId, all), [serverId, all], 15_000);
  const [q, setQ] = useState("");
  const [detail, setDetail] = useState<DockerContainer | null>(null);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.containers ?? []).filter((c) => !t || c.name.toLowerCase().includes(t) || c.image.toLowerCase().includes(t) || (c.compose_project ?? "").toLowerCase().includes(t) || c.id.startsWith(t));
  }, [data, q]);

  const act = (c: DockerContainer, action: ContainerAction) => {
    setConfirm({
      title: `${action[0].toUpperCase() + action.slice(1)} ${c.name}?`,
      body: <p style={{ margin: 0 }}>{
        action === "stop" ? "The container will be stopped. Services it provides become unavailable."
        : action === "restart" ? "The container will be briefly unavailable while it restarts."
        : action === "pause" ? "All processes in the container will be frozen until unpaused."
        : action === "unpause" ? "The container's processes will resume."
        : "The container will be started."}</p>,
      confirmLabel: action[0].toUpperCase() + action.slice(1),
      danger: action === "stop" || action === "restart",
      typeToConfirm: action === "stop" ? c.name : undefined,
      run: async () => { const r = await dockerAction(serverId, c.id, action); reload(); return `${r.action} ${c.name}: now ${r.state}`; },
    });
  };

  return (
    <div>
      <ErrorBanner message={error} />
      <div className="admin-toolbar">
        <input className="input" placeholder="Search by name, image or project" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search containers" />
        <label className="fm-check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Include stopped</label>
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <div className="card">
        {!data && loading ? <p className="muted" style={{ margin: 0 }}>Loading containers…</p> : rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No containers.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Container</th><th>Image</th><th>State</th><th>Ports</th><th>Actions</th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.full_id}>
                    <td data-label="Container">
                      <button type="button" className="admin-sort" onClick={() => setDetail(c)}><strong className="mono wrap-anywhere">{c.name}</strong></button>
                      {c.compose_project && <span className="pill pill-idle" style={{ marginLeft: 6 }}>{c.compose_project}</span>}
                      <div className="muted mono" style={{ fontSize: 11 }}>{c.id}</div>
                    </td>
                    <td data-label="Image" className="mono wrap-anywhere" style={{ fontSize: 12 }}>{c.image}</td>
                    <td data-label="State"><span className={pillFor(stateTone(c.state))}>{c.state}</span><div className="muted" style={{ fontSize: 11 }}>{c.status}</div></td>
                    <td data-label="Ports" className="mono" style={{ fontSize: 11 }}>{c.ports?.length ? c.ports.map((p) => <div key={p}>{p}</div>) : "—"}</td>
                    <td data-label="Actions">
                      <div className="admin-actions">
                        {c.state === "running" && <>
                          <button type="button" className="btn secondary" onClick={() => act(c, "restart")}>Restart</button>
                          <button type="button" className="btn secondary" onClick={() => act(c, "pause")}>Pause</button>
                          <button type="button" className="btn secondary" onClick={() => act(c, "stop")}>Stop</button>
                        </>}
                        {c.state === "paused" && <button type="button" className="btn secondary" onClick={() => act(c, "unpause")}>Unpause</button>}
                        {(c.state === "exited" || c.state === "created" || c.state === "dead") && <button type="button" className="btn secondary" onClick={() => act(c, "start")}>Start</button>}
                        <button type="button" className="btn secondary" onClick={() => setDetail(c)}>Details</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {detail && <ContainerDetail serverId={serverId} c={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

function ContainerDetail({ serverId, c, onClose }: { serverId: string; c: DockerContainer; onClose: () => void }) {
  const [tab, setTab] = useState<"stats" | "logs" | "inspect">(c.state === "running" ? "stats" : "logs");
  const [lines, setLines] = useState(200);
  const stats = useAgentData(() => (tab === "stats" ? dockerStats(serverId, c.id) : Promise.resolve(null)), [serverId, c.id, tab], tab === "stats" ? 10_000 : 0);
  const logs = useAgentData(() => (tab === "logs" ? dockerLogs(serverId, c.id, lines) : Promise.resolve(null)), [serverId, c.id, tab, lines]);
  const insp = useAgentData(() => (tab === "inspect" ? dockerInspect(serverId, c.id) : Promise.resolve(null)), [serverId, c.id, tab]);
  const cur = tab === "stats" ? stats : tab === "logs" ? logs : insp;
  const s = stats.data;
  return (
    <Modal title={c.name} onClose={onClose} wide>
      <div className="range-tabs admin-tabs">
        {(["stats", "logs", "inspect"] as const).map((t) => <button key={t} type="button" className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t === "stats" ? "Resources" : t === "logs" ? "Logs" : "Inspect"}</button>)}
        {tab === "logs" && <select className="input" style={{ width: "auto" }} value={lines} onChange={(e) => setLines(Number(e.target.value))} aria-label="Lines">
          {[100, 200, 500, 1000, 2000].map((n) => <option key={n} value={n}>{n} lines</option>)}
        </select>}
        <RefreshButton loading={cur.loading} onClick={cur.reload} />
      </div>
      {cur.error && <p className="danger-text" style={{ fontSize: 13 }}>{cur.error}</p>}
      {cur.loading && !cur.data && <p className="muted">Loading…</p>}
      {tab === "stats" && s && (
        <dl className="admin-kv">
          <dt>CPU</dt><dd>{s.cpu_percent.toFixed(1)}%</dd>
          <dt>Memory</dt><dd>{formatBytes(s.memory_bytes)} of {formatBytes(s.memory_limit_bytes)} ({s.memory_percent.toFixed(1)}%)</dd>
          <dt>Network</dt><dd>{formatBytes(s.net_rx_bytes)} received · {formatBytes(s.net_tx_bytes)} sent</dd>
          <dt>Block I/O</dt><dd>{formatBytes(s.block_read_bytes)} read · {formatBytes(s.block_write_bytes)} written</dd>
          <dt>Processes</dt><dd>{s.pids}</dd>
        </dl>
      )}
      {tab === "logs" && logs.data && <>
        <LogView lines={logs.data.lines} filename={`${c.name}.log`} emptyText="No container output." />
        {logs.data.truncated && <p className="fm-hint">Output truncated to fit the agent result limit.</p>}
      </>}
      {tab === "inspect" && insp.data && <>
        <pre className="admin-log mono">{JSON.stringify(insp.data.container, null, 2)}</pre>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>Environment variable values are redacted by the agent.</p>
      </>}
    </Modal>
  );
}

function Images({ serverId, setConfirm, setNotice }: { serverId: string; setConfirm: SetConfirm; setNotice: (m: string) => void }) {
  const { data, loading, error, reload } = useAgentData(() => dockerImages(serverId), [serverId]);
  const [pull, setPull] = useState(false);
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [pullErr, setPullErr] = useState<string | null>(null);

  const doPull = async (e: React.FormEvent) => {
    e.preventDefault();
    const image = ref.trim();
    if (!image) return;
    setBusy(true); setPullErr(null);
    try { const r = await dockerImagePull(serverId, image); setNotice(`Pulled ${r.image}: ${r.status}`); setPull(false); setRef(""); reload(); }
    catch (err) { setPullErr(errMsg(err)); }
    finally { setBusy(false); }
  };
  const remove = (img: DockerImage) => {
    const label = img.tags?.[0] || img.id;
    const inUse = img.containers > 0;
    setConfirm({
      title: `Remove image ${label}?`,
      body: <>
        <p style={{ margin: 0 }}>{formatBytes(img.size)} will be freed if no other image shares its layers.</p>
        {inUse && <p className="danger-text" style={{ margin: "8px 0 0" }}>{img.containers} container(s) use this image. Removal is forced and may break them.</p>}
      </>,
      confirmLabel: "Remove", danger: true, typeToConfirm: inUse ? label : undefined,
      run: async () => { const r = await dockerImageRemove(serverId, img.id, inUse); reload(); return `Removed ${label} (${r.removed} layer(s) deleted)`; },
    });
  };

  return (
    <div>
      <ErrorBanner message={error} />
      <div className="admin-toolbar">
        <span className="muted" style={{ fontSize: 12, marginRight: "auto" }}>{data ? `${data.images.length} images · ${formatBytes(data.images.reduce((a, b) => a + b.size, 0))}` : ""}</span>
        <button type="button" className="btn touch" onClick={() => setPull(true)}>Pull image</button>
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <div className="card">
        {!data && loading ? <p className="muted" style={{ margin: 0 }}>Loading images…</p> : !data?.images.length ? <p className="muted" style={{ margin: 0 }}>No images.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Image</th><th>ID</th><th>Size</th><th>Created</th><th>Used by</th><th></th></tr></thead>
              <tbody>
                {data.images.map((img) => (
                  <tr key={img.full_id}>
                    <td data-label="Image" className="mono wrap-anywhere" style={{ fontSize: 12 }}>{img.tags?.length ? img.tags.map((t) => <div key={t}>{t}</div>) : <span className="muted">&lt;untagged&gt;</span>}</td>
                    <td data-label="ID" className="mono" style={{ fontSize: 11 }}>{img.id}</td>
                    <td data-label="Size">{formatBytes(img.size)}</td>
                    <td data-label="Created">{fmtDate(img.created)}</td>
                    <td data-label="Used by">{img.containers > 0 ? `${img.containers} container(s)` : "—"}</td>
                    <td><button type="button" className="btn secondary" style={{ padding: "6px 10px", fontSize: 12 }} onClick={() => remove(img)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {pull && (
        <Modal title="Pull image" onClose={() => !busy && setPull(false)} actions={<>
          <button type="button" className="btn secondary" onClick={() => setPull(false)} disabled={busy}>Cancel</button>
          <button type="submit" form="docker-pull" className="btn" disabled={busy || !ref.trim()}>{busy ? "Pulling…" : "Pull"}</button>
        </>}>
          <form id="docker-pull" className="fm-form" onSubmit={doPull}>
            <label className="fm-field">Image reference
              <input className="input mono" placeholder="nginx:1.27-alpine" value={ref} maxLength={255} onChange={(e) => setRef(e.target.value)} autoFocus />
            </label>
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>Pulls from the image's registry using the server's Docker credentials. Large images can take several minutes.</p>
            {pullErr && <p className="danger-text" style={{ fontSize: 13 }}>{pullErr}</p>}
          </form>
        </Modal>
      )}
    </div>
  );
}

function Volumes({ serverId }: { serverId: string }) {
  const { data, loading, error, reload } = useAgentData(() => dockerVolumes(serverId), [serverId]);
  return (
    <div>
      <ErrorBanner message={error} />
      <div className="admin-toolbar"><span style={{ marginRight: "auto" }} /><RefreshButton loading={loading} onClick={reload} /></div>
      <div className="card">
        {!data && loading ? <p className="muted" style={{ margin: 0 }}>Loading volumes…</p> : !data?.volumes.length ? <p className="muted" style={{ margin: 0 }}>No volumes.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Name</th><th>Driver</th><th>Scope</th><th>Mountpoint</th><th>Created</th></tr></thead>
              <tbody>{data.volumes.map((vol) => (
                <tr key={vol.name}>
                  <td data-label="Name" className="mono wrap-anywhere" style={{ fontSize: 12 }}>{vol.name}</td>
                  <td data-label="Driver">{vol.driver}</td>
                  <td data-label="Scope">{vol.scope}</td>
                  <td data-label="Mountpoint" className="mono wrap-anywhere" style={{ fontSize: 11 }}>{vol.mountpoint}</td>
                  <td data-label="Created">{fmtDate(vol.created)}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Networks({ serverId }: { serverId: string }) {
  const { data, loading, error, reload } = useAgentData(() => dockerNetworks(serverId), [serverId]);
  return (
    <div>
      <ErrorBanner message={error} />
      <div className="admin-toolbar"><span style={{ marginRight: "auto" }} /><RefreshButton loading={loading} onClick={reload} /></div>
      <div className="card">
        {!data && loading ? <p className="muted" style={{ margin: 0 }}>Loading networks…</p> : !data?.networks.length ? <p className="muted" style={{ margin: 0 }}>No networks.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Name</th><th>Driver</th><th>Scope</th><th>Subnets</th><th>Containers</th></tr></thead>
              <tbody>{data.networks.map((n) => (
                <tr key={n.id}>
                  <td data-label="Name"><strong className="mono wrap-anywhere">{n.name}</strong>{n.internal && <span className="pill pill-idle" style={{ marginLeft: 6 }}>internal</span>}<div className="muted mono" style={{ fontSize: 11 }}>{n.id}</div></td>
                  <td data-label="Driver">{n.driver}</td>
                  <td data-label="Scope">{n.scope}</td>
                  <td data-label="Subnets" className="mono" style={{ fontSize: 11 }}>{n.subnets?.length ? n.subnets.map((s) => <div key={s}>{s}</div>) : "—"}</td>
                  <td data-label="Containers">{n.containers}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Events({ serverId }: { serverId: string }) {
  const [since, setSince] = useState(60);
  const { data, loading, error, reload } = useAgentData(() => dockerEvents(serverId, since), [serverId, since]);
  const events = [...(data?.events ?? [])].reverse();
  const subject = (e: Record<string, unknown>) => str(e.name ?? e.actor ?? e.id);
  return (
    <div>
      <ErrorBanner message={error} />
      <div className="admin-toolbar">
        <select className="input" value={since} onChange={(e) => setSince(Number(e.target.value))} aria-label="Time window">
          <option value={15}>Last 15 minutes</option><option value={60}>Last hour</option><option value={360}>Last 6 hours</option><option value={1440}>Last 24 hours</option>
        </select>
        <span style={{ marginRight: "auto" }} />
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <div className="card">
        {!data && loading ? <p className="muted" style={{ margin: 0 }}>Loading events…</p> : events.length === 0 ? <p className="muted" style={{ margin: 0 }}>No Docker events in this window.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Time</th><th>Type</th><th>Action</th><th>Subject</th></tr></thead>
              <tbody>{events.map((e, idx) => (
                <tr key={`${e.time}-${idx}`}>
                  <td data-label="Time">{fmtDate(e.time)}</td>
                  <td data-label="Type">{e.type}</td>
                  <td data-label="Action"><strong>{e.action}</strong></td>
                  <td data-label="Subject" className="mono wrap-anywhere" style={{ fontSize: 12 }}>{subject(e)}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
        {data?.truncated && <p className="fm-hint" style={{ marginTop: 8 }}>Only the most recent events are shown. Narrow the time window to see fewer.</p>}
      </div>
    </div>
  );
}
