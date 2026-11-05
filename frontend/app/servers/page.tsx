"use client";

// Phase 9: server inventory with search, filters and bulk placement.

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, RefreshCw } from "lucide-react";
import { Shell } from "../../components/shell";
import { ErrorBanner, NoticeBanner, errMsg } from "../../components/admin/admin-ui";
import { ENVIRONMENTS, FleetGroup, Server, api, fleet, statusInfo } from "../../lib/api";

type Row = Server & { group_id?: string; environment: string };

export default function ServersPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [groups, setGroups] = useState<FleetGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [fGroup, setFGroup] = useState("");
  const [fEnv, setFEnv] = useState("");
  const [fStatus, setFStatus] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkGroup, setBulkGroup] = useState("");
  const [bulkEnv, setBulkEnv] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [list, pl, gs] = await Promise.all([api<Server[]>("/servers"), fleet.placements(), fleet.groups()]);
      setGroups(gs.groups);
      setRows((list || []).map((s) => {
        const p = pl.placements.find((x) => x.server_id === s.id);
        return { ...s, group_id: p?.group_id, environment: p?.environment ?? "production" };
      }));
    } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const visible = useMemo(() => rows.filter((s) => {
    const t = q.trim().toLowerCase();
    return (!t || [s.name, s.host, s.hostname, s.os, s.kind].some((v) => (v || "").toLowerCase().includes(t))) &&
      (!fGroup || s.group_id === fGroup) && (!fEnv || s.environment === fEnv) && (!fStatus || s.status === fStatus);
  }), [rows, q, fGroup, fEnv, fStatus]);

  const toggle = (id: string) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allOn = visible.length > 0 && visible.every((s) => sel.has(s.id));
  const groupName = (id?: string) => groups.find((g) => g.id === id)?.name ?? "—";

  const applyBulk = async () => {
    setBusy(true); setError(null);
    let ok = 0;
    try {
      for (const s of rows.filter((r) => sel.has(r.id))) {
        const g = bulkGroup === "" ? s.group_id ?? null : bulkGroup === "none" ? null : bulkGroup;
        await fleet.assign(s.id, g, bulkEnv || s.environment);
        ok++;
      }
      setNotice(`Updated ${ok} server${ok === 1 ? "" : "s"}.`);
      setSel(new Set()); setBulkGroup(""); setBulkEnv("");
      load();
    } catch (e) { setError(`Updated ${ok}, then failed: ${errMsg(e)}`); } finally { setBusy(false); }
  };

  return (
    <Shell>
      <main className="content">
        <div className="page-header">
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>Servers</h1>
            <p className="muted" style={{ margin: 0 }}>Inventory of every registered server, from any provider.</p>
          </div>
          <div className="page-header-actions" style={{ display: "flex", gap: 10 }}>
            <button type="button" className="btn secondary touch" onClick={load} disabled={loading}>
              <RefreshCw size={14} className={loading ? "spin" : ""} style={{ marginRight: 6 }} /> Refresh
            </button>
            <Link className="btn" href="/servers/new"><Plus size={15} style={{ marginRight: 6 }} /> Add server</Link>
          </div>
        </div>

        <ErrorBanner message={error} />
        {notice && <NoticeBanner message={notice} onClose={() => setNotice(null)} />}

        <section className="card" style={{ marginTop: 20 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <input className="input" style={{ maxWidth: 240 }} placeholder="Search name, host, OS…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search servers" />
            <select className="input" style={{ maxWidth: 170 }} value={fGroup} onChange={(e) => setFGroup(e.target.value)} aria-label="Filter by group">
              <option value="">All groups</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <select className="input" style={{ maxWidth: 170 }} value={fEnv} onChange={(e) => setFEnv(e.target.value)} aria-label="Filter by environment">
              <option value="">All environments</option>
              {ENVIRONMENTS.map((env) => <option key={env} value={env}>{env}</option>)}
            </select>
            <select className="input" style={{ maxWidth: 170 }} value={fStatus} onChange={(e) => setFStatus(e.target.value)} aria-label="Filter by status">
              <option value="">All statuses</option>
              {["online", "stale", "offline", "disconnected", "pending"].map((st) => <option key={st} value={st}>{statusInfo(st).label}</option>)}
            </select>
          </div>

          {sel.size > 0 && (
            <div className="card" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
              <strong style={{ fontSize: 13 }}>{sel.size} selected</strong>
              <select className="input" style={{ maxWidth: 180 }} value={bulkGroup} onChange={(e) => setBulkGroup(e.target.value)} aria-label="Bulk group">
                <option value="">Keep group</option>
                <option value="none">Remove from group</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
              <select className="input" style={{ maxWidth: 180 }} value={bulkEnv} onChange={(e) => setBulkEnv(e.target.value)} aria-label="Bulk environment">
                <option value="">Keep environment</option>
                {ENVIRONMENTS.map((env) => <option key={env} value={env}>{env}</option>)}
              </select>
              <button type="button" className="btn touch" disabled={busy || (!bulkGroup && !bulkEnv)} onClick={applyBulk}>{busy ? "Applying…" : "Apply"}</button>
              <Link className="btn secondary touch" href="/maintenance">Schedule maintenance</Link>
              <button type="button" className="btn secondary touch" onClick={() => setSel(new Set())}>Clear</button>
            </div>
          )}

          {loading && rows.length === 0 ? <p className="muted">Loading servers…</p> : (
            <div className="table-wrap">
              <table className="table table-stack">
                <thead><tr>
                  <th><input type="checkbox" checked={allOn} aria-label="Select all" onChange={() => setSel(allOn ? new Set() : new Set(visible.map((s) => s.id)))} /></th>
                  <th>Server</th><th>Type</th><th>Group</th><th>Environment</th><th>OS</th><th>Agent</th><th>Status</th><th></th>
                </tr></thead>
                <tbody>
                  {visible.map((s) => (
                    <tr key={s.id}>
                      <td><input type="checkbox" checked={sel.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Select ${s.name}`} /></td>
                      <td data-label="Server" className="wrap-anywhere"><strong>{s.name}</strong><br /><span className="muted mono" style={{ fontSize: 11 }}>{s.host}</span></td>
                      <td data-label="Type">{s.kind}</td>
                      <td data-label="Group">{groupName(s.group_id)}</td>
                      <td data-label="Environment">{s.environment}</td>
                      <td data-label="OS">{s.os || "—"}</td>
                      <td data-label="Agent">{s.agent_version || "—"}</td>
                      <td data-label="Status">{statusInfo(s.status).label}{s.in_maintenance && <span className="pill pill-warn" style={{ marginLeft: 6 }}>Maintenance</span>}</td>
                      <td className="row-action"><Link className="btn secondary touch" href={`/servers/${s.id}/overview`}>Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visible.length === 0 && <p className="muted">{rows.length === 0 ? "No servers registered yet." : "No servers match these filters."}</p>}
            </div>
          )}
        </section>
      </main>
    </Shell>
  );
}
