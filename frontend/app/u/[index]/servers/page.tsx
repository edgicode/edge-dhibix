"use client";

// Phase 9: server inventory with search, filters and bulk placement.

import React, { useEffect, useMemo, useState } from "react";
import { TabLink } from "../../../../components/tab-link";
import { Plus, RefreshCw } from "lucide-react";
import { Shell } from "../../../../components/shell";
import { ErrorBanner, NoticeBanner, errMsg } from "../../../../components/admin/admin-ui";
import { BulkAction, ENVIRONMENTS, FleetGroup, SERVER_ROLES, Server, api, fleet, statusInfo } from "../../../../lib/api";

type Row = Server & { group_id?: string; environment: string; role: string; tags: string[] };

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
  const [fRole, setFRole] = useState("");
  const [bulkAction, setBulkAction] = useState<BulkAction>("set_role");
  const [bulkValue, setBulkValue] = useState("");

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const [list, pl, gs] = await Promise.all([api<Server[]>("/servers"), fleet.placements(), fleet.groups()]);
      setGroups(gs.groups);
      setRows((list || []).map((s) => {
        const p = pl.placements.find((x) => x.server_id === s.id);
        return { ...s, group_id: p?.group_id, environment: p?.environment ?? "production", role: p?.role ?? "general", tags: p?.tags ?? [] };
      }));
    } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const visible = useMemo(() => rows.filter((s) => {
    const t = q.trim().toLowerCase();
    return (!t || [s.name, s.host, s.hostname, s.os, s.kind, ...s.tags].some((v) => (v || "").toLowerCase().includes(t))) &&
      (!fGroup || s.group_id === fGroup) && (!fEnv || s.environment === fEnv) && (!fStatus || s.status === fStatus) && (!fRole || s.role === fRole);
  }), [rows, q, fGroup, fEnv, fStatus, fRole]);

  const toggle = (id: string) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allOn = visible.length > 0 && visible.every((s) => sel.has(s.id));
  const groupName = (id?: string) => groups.find((g) => g.id === id)?.name ?? "—";

  const applyBulk = async () => {
    setBusy(true); setError(null);
    const ids = [...sel];
    try {
      let ok = 0, failed = 0;
      if (bulkEnv) { const r = await fleet.bulk(ids, "set_environment", bulkEnv); ok = r.succeeded; failed += r.failed; }
      if (bulkGroup) { const r = await fleet.bulk(ids, "set_group", bulkGroup === "none" ? null : bulkGroup); ok = r.succeeded; failed += r.failed; }
      setNotice(`Updated ${ok} server${ok === 1 ? "" : "s"}${failed ? `, ${failed} failed` : ""}.`);
      setSel(new Set()); setBulkGroup(""); setBulkEnv("");
      load();
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  const applyAction = async () => {
    setBusy(true); setError(null);
    try {
      const value = bulkAction === "set_tags" ? bulkValue.split(",").map((t) => t.trim()).filter(Boolean) : bulkValue.trim();
      const r = await fleet.bulk([...sel], bulkAction, value);
      const firstErr = r.results.find((x) => !x.ok)?.error;
      setNotice(`Updated ${r.succeeded} server${r.succeeded === 1 ? "" : "s"}${r.failed ? `, ${r.failed} failed (${firstErr})` : ""}.`);
      setBulkValue(""); load();
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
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
            <TabLink className="btn" href="/servers/new"><Plus size={15} style={{ marginRight: 6 }} /> Add server</TabLink>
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
            <select className="input" style={{ maxWidth: 170 }} value={fRole} onChange={(e) => setFRole(e.target.value)} aria-label="Filter by role">
              <option value="">All roles</option>
              {SERVER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          {sel.size > 0 && (
            <div className="card" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
              <strong style={{ fontSize: 13 }}>Role &amp; tags</strong>
              <select className="input" style={{ maxWidth: 170 }} value={bulkAction} onChange={(e) => { setBulkAction(e.target.value as BulkAction); setBulkValue(""); }} aria-label="Bulk action">
                <option value="set_role">Set role</option>
                <option value="add_tag">Add tag</option>
                <option value="remove_tag">Remove tag</option>
                <option value="set_tags">Replace tags</option>
              </select>
              {bulkAction === "set_role" ? (
                <select className="input" style={{ maxWidth: 170 }} value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} aria-label="Role">
                  <option value="">Choose role…</option>
                  {SERVER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              ) : (
                <input className="input" style={{ maxWidth: 220 }} placeholder={bulkAction === "set_tags" ? "tag1, tag2" : "tag"} value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} aria-label="Tag value" />
              )}
              <button type="button" className="btn touch" disabled={busy || (bulkAction !== "set_tags" && !bulkValue.trim())} onClick={applyAction}>{busy ? "Applying…" : "Apply"}</button>
            </div>
          )}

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
              <TabLink className="btn secondary touch" href="/maintenance">Schedule maintenance</TabLink>
              <button type="button" className="btn secondary touch" onClick={() => setSel(new Set())}>Clear</button>
            </div>
          )}

          {loading && rows.length === 0 ? <p className="muted">Loading servers…</p> : (
            <div className="table-wrap">
              <table className="table table-stack">
                <thead><tr>
                  <th><input type="checkbox" checked={allOn} aria-label="Select all" onChange={() => setSel(allOn ? new Set() : new Set(visible.map((s) => s.id)))} /></th>
                  <th>Server</th><th>ID</th><th>Type</th><th>Host</th><th>OS</th><th>Status</th><th>Role</th><th>Group</th><th>Tags</th><th>Environment</th><th>Agent</th><th></th>
                </tr></thead>
                <tbody>
                  {visible.map((s) => (
                    <tr key={s.id}>
                      <td><input type="checkbox" checked={sel.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Select ${s.name}`} /></td>
                      <td data-label="Server" className="wrap-anywhere"><strong>{s.name}</strong></td>
                      <td data-label="ID"><span className="mono wrap-anywhere" style={{ fontSize: 12 }}>{s.id}</span></td>
                      <td data-label="Type">{s.kind}</td>
                      <td data-label="Host" className="mono wrap-anywhere" style={{ fontSize: 12 }}>{s.host}</td>
                      <td data-label="OS">{s.os || "—"}</td>
                      <td data-label="Status">
                        <span
                          style={{
                            color: s.status === "online" ? "#78e0b0" : s.status === "stale" ? "#f4c27b" : s.status === "offline" || s.status === "disconnected" ? "#f59aa3" : "#c0c0c0",
                            fontWeight: 500,
                            fontSize: 13,
                          }}
                        >
                          {statusInfo(s.status).label}
                        </span>
                        {s.in_maintenance && <span className="pill pill-warn" style={{ marginLeft: 6 }}>Maintenance</span>}
                      </td>
                      <td data-label="Role">{s.role}</td>
                      <td data-label="Group">{groupName(s.group_id)}</td>
                      <td data-label="Tags">{s.tags.length ? s.tags.map((t) => <span key={t} className="pill pill-idle" style={{ marginRight: 4 }}>{t}</span>) : "—"}</td>
                      <td data-label="Environment">{s.environment}</td>
                      <td data-label="Agent">{s.agent_version || "—"}</td>
                      <td className="row-action"><TabLink className="btn secondary touch" href={`/servers/${s.id}/overview`}>Open</TabLink></td>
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
