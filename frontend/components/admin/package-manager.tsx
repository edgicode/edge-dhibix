"use client";

// Phase 5 package management (APT, DNF, YUM, Zypper…). Every action is an
// allowlisted agent operation; long upgrades are tracked as operation jobs.

import React, { useMemo, useState } from "react";
import { fetchPackageHistory, packageCheckUpdates, packageInstall, packageList, packageRebootRequired, packageRemove, packageUpgrade } from "../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, NoticeBanner, RefreshButton, Tabs, pillFor, useAgentData } from "./admin-ui";

type Tab = "updates" | "installed" | "history";
const names = (s: string) => s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);

export function PackageManager({ serverId }: { serverId: string }) {
  const [tab, setTab] = useState<Tab>("updates");
  const reboot = useAgentData(() => packageRebootRequired(serverId), [serverId]);
  const updates = useAgentData(() => (tab === "updates" ? packageCheckUpdates(serverId) : Promise.resolve(null)), [serverId, tab]);
  const installed = useAgentData(() => (tab === "installed" ? packageList(serverId) : Promise.resolve(null)), [serverId, tab]);
  const history = useAgentData(() => (tab === "history" ? fetchPackageHistory(serverId) : Promise.resolve(null)), [serverId, tab]);
  const [q, setQ] = useState("");
  const [secOnly, setSecOnly] = useState(false);
  const [install, setInstall] = useState("");
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const after = (r: { reboot_required: boolean }, msg: string) => { reboot.reload(); updates.reload(); installed.reload(); history.reload(); return msg + (r.reboot_required ? " A reboot is now required." : ""); };

  const upRows = useMemo(() => (updates.data?.updates ?? []).filter((u) => (!secOnly || u.security) && (!q || u.name.includes(q.toLowerCase()))), [updates.data, q, secOnly]);
  const instRows = useMemo(() => {
    const t = q.toLowerCase();
    return (installed.data?.packages ?? []).filter((p) => !t || p.name.toLowerCase().includes(t) || (p.summary ?? "").toLowerCase().includes(t)).slice(0, 500);
  }, [installed.data, q]);

  const upgrade = (pk: string[]) => setConfirm({
    title: pk.length ? `Upgrade ${pk.length === 1 ? pk[0] : `${pk.length} packages`}?` : "Upgrade all packages?",
    body: <p style={{ margin: 0 }}>{pk.length ? pk.join(", ") : `All ${updates.data?.total ?? ""} available updates will be installed.`} This can take several minutes and may restart services.</p>,
    confirmLabel: "Upgrade", danger: !pk.length,
    run: async () => after(await packageUpgrade(serverId, pk), "Upgrade finished."),
  });
  const remove = (pk: string) => setConfirm({
    title: `Remove ${pk}?`, danger: true, typeToConfirm: pk,
    body: <p style={{ margin: 0 }}>Anything depending on {pk} may stop working. Core system packages are refused by the agent.</p>,
    confirmLabel: "Remove", run: async () => after(await packageRemove(serverId, [pk]), `Removed ${pk}.`),
  });
  const doInstall = (e: React.FormEvent) => {
    e.preventDefault();
    const pk = names(install);
    if (!pk.length) return;
    setConfirm({
      title: `Install ${pk.join(", ")}?`, body: <p style={{ margin: 0 }}>Packages are installed from the server&apos;s configured repositories.</p>,
      confirmLabel: "Install", run: async () => { const r = await packageInstall(serverId, pk); setInstall(""); return after(r, `Installed ${pk.join(", ")}.`); },
    });
  };

  const manager = updates.data?.manager || installed.data?.manager;
  return (
    <div>
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      <ErrorBanner message={updates.error || installed.error} />
      {reboot.data?.reboot_required && (
        <div className="auth-banner error" role="alert" style={{ marginBottom: 14 }}>
          A reboot is required to finish applying updates{reboot.data.packages?.length ? ` (${reboot.data.packages.join(", ")})` : ""}. Use Settings → Reboot.
        </div>
      )}
      <section className="grid metric-grid" style={{ marginBottom: 14 }}>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Package manager</div><div className="metric metric-sm">{manager || "—"}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Updates</div><div className="metric metric-sm">{updates.data?.total ?? "—"}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Security updates</div><div className="metric metric-sm">{updates.data?.security ?? "—"}</div></div>
      </section>

      <form className="card" onSubmit={doInstall} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        <input className="input" style={{ flex: 1, minWidth: 200 }} value={install} onChange={(e) => setInstall(e.target.value)} placeholder="Install packages, e.g. htop fail2ban" aria-label="Packages to install" />
        <button type="submit" className="btn" disabled={!names(install).length}>Install</button>
      </form>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <Tabs tabs={[{ key: "updates", label: "Available updates" }, { key: "installed", label: "Installed" }, { key: "history", label: "Update history" }]} value={tab} onChange={setTab} />
        <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Search packages" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search packages" />
        {tab === "updates" && <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={secOnly} onChange={(e) => setSecOnly(e.target.checked)} /> Security only</label>}
        <RefreshButton loading={tab === "updates" ? updates.loading : tab === "history" ? history.loading : installed.loading} onClick={tab === "updates" ? updates.reload : tab === "history" ? history.reload : installed.reload} label={tab === "updates" ? "Check again" : "Refresh"} />
        {tab === "updates" && !!updates.data?.total && <button type="button" className="btn" onClick={() => upgrade([])}>Upgrade all</button>}
      </div>

      <div className="card">
        {tab === "history" ? (
          history.loading && !history.data ? <p className="muted" style={{ margin: 0 }}>Loading history…</p>
          : !(history.data ?? []).length ? <p className="muted" style={{ margin: 0 }}>No package changes recorded yet.</p> : (
            <div className="table-wrap"><table className="table table-stack">
              <thead><tr><th>When</th><th>Action</th><th>Packages</th><th>By</th><th>Status</th><th>Detail</th></tr></thead>
              <tbody>{(history.data ?? []).map((o) => {
                const pk = ((o.params as { packages?: string[] } | null)?.packages ?? []);
                return (
                  <tr key={o.id}>
                    <td data-label="When">{new Date(o.created_at).toLocaleString()}</td>
                    <td data-label="Action">{o.type.replace("package.", "")}</td>
                    <td data-label="Packages" className="mono wrap-anywhere">{pk.length ? pk.join(", ") : "all"}</td>
                    <td data-label="By">{o.requested_by}</td>
                    <td data-label="Status"><span className={pillFor(o.status === "succeeded" ? "ok" : o.status === "failed" || o.status === "timed_out" ? "bad" : "idle")}>{o.status}</span></td>
                    <td data-label="Detail" className="wrap-anywhere" style={{ fontSize: 12 }}>{o.error || o.message || "—"}</td>
                  </tr>);
              })}</tbody>
            </table></div>
          )
        ) : tab === "updates" ? (
          updates.loading && !updates.data ? <p className="muted" style={{ margin: 0 }}>Checking for updates… this can take a minute.</p>
          : upRows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No updates match.</p> : (
            <div className="table-wrap"><table className="table table-stack">
              <thead><tr><th>Package</th><th>Current</th><th>Available</th><th>Repository</th><th>Type</th><th /></tr></thead>
              <tbody>{upRows.map((u) => (
                <tr key={u.name}>
                  <td data-label="Package" className="mono">{u.name}</td><td data-label="Current" className="mono">{u.current || "—"}</td>
                  <td data-label="Available" className="mono">{u.available}</td><td data-label="Repository">{u.repository || "—"}</td>
                  <td data-label="Type">{u.security ? <span className={pillFor("bad")}>security</span> : <span className={pillFor("idle")}>regular</span>}</td>
                  <td className="row-action"><button type="button" className="btn secondary" onClick={() => upgrade([u.name])}>Upgrade</button></td>
                </tr>))}
              </tbody>
            </table></div>
          )
        ) : (
          installed.loading && !installed.data ? <p className="muted" style={{ margin: 0 }}>Loading installed packages…</p>
          : instRows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No packages match.</p> : (
            <>
              <p className="muted" style={{ margin: "0 0 8px", fontSize: 12 }}>Showing {instRows.length} of {installed.data?.total} installed packages.</p>
              <div className="table-wrap"><table className="table table-stack">
                <thead><tr><th>Package</th><th>Version</th><th>Arch</th><th>Summary</th><th /></tr></thead>
                <tbody>{instRows.map((p) => (
                  <tr key={p.name + p.arch}>
                    <td data-label="Package" className="mono">{p.name}</td><td data-label="Version" className="mono">{p.version}</td>
                    <td data-label="Arch">{p.arch || "—"}</td><td data-label="Summary" className="wrap-anywhere">{p.summary || "—"}</td>
                    <td className="row-action"><button type="button" className="btn secondary" onClick={() => remove(p.name)}>Remove</button></td>
                  </tr>))}
                </tbody>
              </table></div>
            </>
          )
        )}
      </div>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
    </div>
  );
}
