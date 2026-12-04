"use client";

// Phase 9: global infrastructure settings, fleet groups and server environments.

import React, { useState } from "react";
import { ErrorBanner, NoticeBanner, RefreshButton, errMsg, useAgentData } from "../../../../components/admin/admin-ui";
import { Shell } from "../../../../components/shell";
import { ConfirmDialog, ConfirmSpec } from "../../../../components/admin/admin-ui";
import { ENVIRONMENTS, FleetGroup, Server, fleet, globalSettings, api } from "../../../../lib/api";

const groupColor = (c: string) => ({ display: "inline-block", width: 12, height: 12, borderRadius: 3, background: c || "#3b82f6", marginRight: 8, verticalAlign: -1 } as React.CSSProperties);

export default function SettingsPage() {
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);

  const general = useAgentData<Record<string, unknown>>(() => globalSettings.get("general"), []);
  const security = useAgentData<Record<string, unknown>>(() => globalSettings.get("security"), []);
  const groups = useAgentData<{ groups: FleetGroup[] }>(() => fleet.groups(), []);
  const servers = useAgentData<(Server & { group_id?: string; environment: string })[]>(async () => {
    const [list, placements] = await Promise.all([api<Server[]>("/servers"), fleet.placements().then((r) => r.placements)]);
    return list.map((s) => {
      const p = placements.find((x) => x.server_id === s.id);
      return { ...s, group_id: p?.group_id, environment: p?.environment ?? "production" } as Server & { group_id?: string; environment: string };
    });
  }, []);

  const settingError = general.error ?? security.error ?? groups.error ?? servers.error;

  const assign = async (serverId: string, groupId: string | null, environment: string) => {
    try {
      await fleet.assign(serverId, groupId, environment);
      setNotice("Placement saved.");
      servers.reload();
    } catch (e) {
      setNotice(null);
      alert(errMsg(e));
    }
  };

  return (
    <Shell>
      <main className="content">
        <div className="page-header">
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>Settings</h1>
            <p className="muted" style={{ margin: 0 }}>Fleet-wide defaults, server groups and environments.</p>
          </div>
          <div className="page-header-actions">
            <RefreshButton
              loading={general.loading || security.loading || groups.loading || servers.loading}
              onClick={() => { general.reload(); security.reload(); groups.reload(); servers.reload(); }}
            />
          </div>
        </div>

        <ErrorBanner message={settingError} />
        {notice && <NoticeBanner message={notice} onClose={() => setNotice(null)} />}

        <section className="card" style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>General</h2>
          <SettingEditor
            settingsKey="general"
            data={general}
            fields={[
              { key: "heartbeat_timeout_sec", label: "Heartbeat timeout (seconds)", min: 10, max: 3600 },
              { key: "telemetry_retention_days", label: "Telemetry retention (days)", min: 1, max: 3650 },
            ]}
            onSaved={() => setNotice("General settings saved.")}
          />
        </section>

        <section className="card" style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Security</h2>
          <SettingEditor
            settingsKey="security"
            data={security}
            fields={[
              { key: "session_timeout_minutes", label: "Session timeout (minutes)", min: 5, max: 43200 },
              { key: "require_passkey", label: "Require passkey sign-in", toggle: true },
            ]}
            onSaved={() => setNotice("Security settings saved.")}
          />
        </section>

        {EXTRA_SECTIONS.map((sec) => <ExtraSection key={sec.key} s={sec} onSaved={setNotice} />)}

        <section className="card" style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Server groups</h2>
          <GroupManager
            groups={groups.data?.groups ?? []}
            onChanged={() => { groups.reload(); servers.reload(); }}
            setConfirm={setConfirm}
            setNotice={setNotice}
          />
        </section>

        <section className="card" style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Server placement</h2>
          <p className="muted" style={{ fontSize: 13 }}>Assign each server to a group and an environment. Alert rules and backups can target groups.</p>
          {(servers.data ?? []).length === 0 ? (
            <p className="muted">{servers.loading ? "Loading servers…" : "No servers registered yet."}</p>
          ) : (
            <div className="table-wrap">
              <table className="table table-stack">
                <thead><tr><th>Server</th><th>Group</th><th>Environment</th></tr></thead>
                <tbody>
                  {(servers.data ?? []).map((srv) => {
                    const ext = srv as Server & { group_id?: string; environment: string };
                    return (
                      <tr key={srv.id}>
                        <td data-label="Server" className="wrap-anywhere"><strong>{srv.name}</strong><br /><span className="muted mono" style={{ fontSize: 11 }}>{srv.host}</span></td>
                        <td data-label="Group">
                          <select className="input" style={{ maxWidth: 200 }} value={ext.group_id ?? ""} onChange={(e) => assign(srv.id, e.target.value || null, ext.environment)} aria-label={`Group for ${srv.name}`}>
                            <option value="">— none —</option>
                            {(groups.data?.groups ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                          </select>
                        </td>
                        <td data-label="Environment">
                          <select className="input" style={{ maxWidth: 180 }} value={ext.environment} onChange={(e) => assign(srv.id, ext.group_id ?? null, e.target.value)} aria-label={`Environment for ${srv.name}`}>
                            {ENVIRONMENTS.map((env) => <option key={env} value={env}>{env}</option>)}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={() => setConfirm(null)} />
      </main>
    </Shell>
  );
}

type SettingField = { key: string; label: string; min?: number; max?: number; toggle?: boolean; options?: string[]; text?: boolean };

const EXTRA_SECTIONS: { key: string; title: string; fields: SettingField[] }[] = [
  { key: "infrastructure", title: "Infrastructure", fields: [{ key: "organization", label: "Organization name", text: true }, { key: "default_environment", label: "Default environment", options: ["production", "staging", "development", "testing"] }, { key: "default_role", label: "Default server role", options: ["general", "web", "api", "application", "database", "storage", "mail", "worker"] }] },
  { key: "agent_management", title: "Agent management", fields: [{ key: "auto_update", label: "Automatic agent updates", toggle: true }, { key: "update_channel", label: "Update channel", options: ["stable", "beta"] }, { key: "telemetry_interval_seconds", label: "Telemetry interval (seconds)", min: 5, max: 3600 }] },
  { key: "monitoring_defaults", title: "Monitoring defaults", fields: [{ key: "cpu_alert_percent", label: "CPU alert %", min: 1, max: 100 }, { key: "memory_alert_percent", label: "Memory alert %", min: 1, max: 100 }, { key: "disk_alert_percent", label: "Disk alert %", min: 1, max: 100 }, { key: "raw_retention_days", label: "Raw metric retention (days)", min: 1, max: 90 }] },
  { key: "alert_policies", title: "Alert policies", fields: [{ key: "escalation_enabled", label: "Escalate unacknowledged alerts", toggle: true }, { key: "escalate_after_minutes", label: "Escalate after (minutes)", min: 1, max: 1440 }, { key: "max_escalation_level", label: "Maximum escalation level", min: 1, max: 10 }, { key: "renotify_on_escalation", label: "Re-notify channels on escalation", toggle: true }] },
  { key: "backup_defaults", title: "Backup defaults", fields: [{ key: "retention_days", label: "Retention (days)", min: 1, max: 3650 }, { key: "verify_after_backup", label: "Verify after backup", toggle: true }, { key: "compression", label: "Compression", options: ["zstd", "gzip", "none"] }] },
  { key: "backup_storage", title: "Backup storage", fields: [{ key: "default_destination", label: "Default destination name", text: true }, { key: "encrypt_at_rest", label: "Encrypt at rest", toggle: true }] },
  { key: "maintenance_defaults", title: "Maintenance defaults", fields: [{ key: "window_minutes", label: "Default window (minutes)", min: 5, max: 1440 }, { key: "suppress_alerts", label: "Suppress alerts during maintenance", toggle: true }, { key: "require_approval", label: "Require approval", toggle: true }] },
  { key: "ssh", title: "SSH", fields: [{ key: "default_port", label: "Default port", min: 1, max: 65535 }, { key: "default_user", label: "Default user", text: true }, { key: "session_timeout_minutes", label: "Session timeout (minutes)", min: 1, max: 1440 }, { key: "max_sessions", label: "Max sessions per server", min: 1, max: 50 }] },
  { key: "operation_policies", title: "Operation policies", fields: [{ key: "require_confirmation", label: "Require confirmation for risky operations", toggle: true }, { key: "default_timeout_seconds", label: "Default timeout (seconds)", min: 10, max: 86400 }, { key: "max_concurrent_per_server", label: "Max concurrent per server", min: 1, max: 20 }] },
  { key: "audit", title: "Audit", fields: [{ key: "retention_days", label: "Retention (days)", min: 30, max: 3650 }, { key: "export_enabled", label: "Allow activity export", toggle: true }] },
];

function ExtraSection({ s, onSaved }: { s: { key: string; title: string; fields: SettingField[] }; onSaved: (m: string) => void }) {
  const data = useAgentData<Record<string, unknown>>(() => globalSettings.get(s.key), []);
  return (
    <section className="card" style={{ marginTop: 20 }}>
      <h2 style={{ fontSize: 16, marginTop: 0 }}>{s.title}</h2>
      {data.error && <ErrorBanner message={data.error} />}
      <SettingEditor settingsKey={s.key} data={data} fields={s.fields} onSaved={() => onSaved(`${s.title} settings saved.`)} />
    </section>
  );
}

function SettingEditor({ settingsKey, data, fields, onSaved }: { settingsKey: string; data: { data: Record<string, unknown> | null; loading: boolean; reload: () => void }; fields: SettingField[]; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = values ?? data.data ?? {};

  if (data.loading && !data.data) return <p className="muted">Loading settings…</p>;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(current)) {
        if (k === "require_passkey" || typeof v === "boolean" || typeof v === "number" || typeof v === "string") out[k] = v;
      }
      await globalSettings.put(settingsKey, out);
      setValues(null);
      onSaved();
      data.reload();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: 12, maxWidth: 480 }}>
      {error && <ErrorBanner message={error} />}
      {fields.map((f) => (
        <label key={f.key} style={{ display: "grid", gap: 4 }}>
          <span className="muted" style={{ fontSize: 12 }}>{f.label}</span>
          {f.options ? (
            <select className="input" value={String(current[f.key] ?? "")} onChange={(e) => setValues({ ...current, [f.key]: e.target.value })}>
              {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : f.text ? (
            <input className="input" value={String(current[f.key] ?? "")} onChange={(e) => setValues({ ...current, [f.key]: e.target.value })} />
          ) : f.toggle ? (
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={Boolean(current[f.key])}
                onChange={(e) => setValues({ ...current, [f.key]: e.target.checked })}
              /> Enabled
            </span>
          ) : (
            <input
              className="input"
              type="number"
              min={f.min}
              max={f.max}
              value={Number(current[f.key] ?? 0)}
              onChange={(e) => setValues({ ...current, [f.key]: Number(e.target.value) })}
            />
          )}
        </label>
      ))}
      <div>
        <button type="button" className="btn touch" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

function GroupManager({ groups, onChanged, setConfirm, setNotice }: {
  groups: FleetGroup[];
  onChanged: () => void;
  setConfirm: (spec: ConfirmSpec | null) => void;
  setNotice: (msg: string | null) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("#3b82f6");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await fleet.createGroup(name, description, color);
      setName(""); setDescription("");
      setNotice(`Group "${name}" created.`);
      onChanged();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {error && <ErrorBanner message={error} />}
      {groups.length === 0 ? (
        <p className="muted">No groups yet — create the first one below.</p>
      ) : (
        <div className="table-wrap">
          <table className="table table-stack">
            <thead><tr><th>Group</th><th>Description</th><th>Servers</th><th></th></tr></thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.id}>
                  <td data-label="Group"><span style={groupColor(g.color)} /><strong>{g.name}</strong></td>
                  <td data-label="Description" className="wrap-anywhere muted">{g.description || "—"}</td>
                  <td data-label="Servers">{g.server_count}</td>
                  <td className="row-action">
                    <button type="button" className="btn secondary touch" onClick={() => setConfirm({
                      title: "Delete group", body: <>Delete group <strong>{g.name}</strong>? Its {g.server_count} server{g.server_count === 1 ? "" : "s"} become ungrouped.</>, confirmLabel: "Delete", danger: true,
                      run: async () => { await fleet.deleteGroup(g.id); setNotice(`Group "${g.name}" deleted.`); onChanged(); },
                    })}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginTop: 14 }}>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Name</span>
          <input className="input" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} placeholder="Edge fleet" />
        </label>
        <label style={{ display: "grid", gap: 4, minWidth: 200 }}><span className="muted" style={{ fontSize: 12 }}>Description</span>
          <input className="input" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
        </label>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Colour</span>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 46, height: 38, border: "none", background: "none", cursor: "pointer" }} aria-label="Group colour" />
        </label>
        <button type="button" className="btn touch" onClick={create} disabled={busy || !name}>{busy ? "Creating…" : "Create group"}</button>
      </div>
    </div>
  );
}
