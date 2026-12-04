"use client";

// Phase 9: alerts, alert rules and notification channels.

import React, { useState } from "react";
import { AlertTriangle, Bell, Plus, Zap } from "lucide-react";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, Modal, NoticeBanner, RefreshButton, Tabs, errMsg, pillFor, useAgentData } from "../../../../components/admin/admin-ui";
import { Shell } from "../../../../components/shell";
import {
  ALERT_METRICS, Alert, AlertRule, AlertSummary, CHANNEL_TYPES, NotificationChannel,
  alerts, notifications,
} from "../../../../lib/api";

const sevPill = (s: string) => pillFor(s === "critical" ? "bad" : s === "warning" ? "warn" : s === "info" ? "idle" : "idle");
const statusPill = (s: string) => pillFor(s === "active" ? "bad" : s === "acknowledged" ? "warn" : "ok");

const fmtValue = (a: Alert) => (a.value === undefined || a.threshold === undefined ? "" : `${Math.round(a.value * 10) / 10} / ${a.threshold}`);
const fmtAgo = (iso?: string) => (iso ? `${Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))}s ago` : "—");

export default function AlertsPage() {
  const [tab, setTab] = useState<"alerts" | "rules" | "channels">("alerts");
  const [status, setStatus] = useState("active");
  const [severity, setSeverity] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);

  const { data, loading, error, reload } = useAgentData<{ alerts: Alert[] }>(
    async () => alerts.list({ status, severity, limit: 200 }),
    [status, severity]
  );
  const summary = useAgentData<AlertSummary>(() => alerts.summary(), []);
  const rules = useAgentData<{ rules: AlertRule[] }>(() => alerts.rules(), [tab]);
  const channels = useAgentData<{ channels: NotificationChannel[] }>(() => notifications.channels(), [tab]);

  const [ruleEdit, setRuleEdit] = useState<{ rule: AlertRule; id?: string } | null>(null);
  const [channelEdit, setChannelEdit] = useState<{ channel: NotificationChannel; id?: string } | null>(null);
  const [testing, setTesting] = useState<string | null>(null);

  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      setNotice(msg);
      reload();
      summary.reload();
    } catch (e) {
      setNotice(null);
      alert(errMsg(e));
    }
  };

  const testChannel = async (id: string) => {
    setTesting(id);
    try {
      const r = await notifications.testChannel(id);
      setNotice(r.ok ? `Test notification delivered (HTTP ${r.status_code}).` : `Delivery failed: ${r.error ?? "unknown error"}`);
    } catch (e) {
      setNotice(null);
      alert(errMsg(e));
    } finally {
      setTesting(null);
    }
  };

  const list = data?.alerts ?? [];
  const s = summary.data;
  const ruleList = tab === "rules" ? rules.data?.rules ?? [] : [];
  const channelList = tab === "channels" ? channels.data?.channels ?? [] : [];

  return (
    <Shell>
      <main className="content">
        <div className="page-header">
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>Alerts</h1>
            <p className="muted" style={{ margin: 0 }}>Threshold rules evaluated every 30 seconds against live telemetry.</p>
          </div>
          <div className="page-header-actions">
            {tab === "alerts" && <RefreshButton loading={loading} onClick={reload} />}
            {tab === "rules" && <RefreshButton loading={rules.loading} onClick={rules.reload} />}
            {tab === "channels" && <RefreshButton loading={channels.loading} onClick={channels.reload} />}
            {tab === "rules" && (
              <button type="button" className="btn touch" onClick={() => setRuleEdit({ rule: { name: "", metric: "cpu", operator: "gt", threshold: 90, duration_seconds: 60, severity: "warning", enabled: true } })}>
                <Plus size={15} style={{ marginRight: 6 }} /> New rule
              </button>
            )}
            {tab === "channels" && (
              <button type="button" className="btn touch" onClick={() => setChannelEdit({ channel: { name: "", type: "slack", config_json: {}, enabled: true } })}>
                <Plus size={15} style={{ marginRight: 6 }} /> New channel
              </button>
            )}
          </div>
        </div>

        <section className="grid metric-grid" style={{ marginTop: 20 }}>
          <div className="card"><div className="muted" style={{ fontSize: 12 }}>Active</div><div className="metric metric-sm">{s ? s.active : "—"}</div></div>
          <div className="card"><div className="muted" style={{ fontSize: 12 }}>Critical</div><div className="metric metric-sm">{s ? s.critical : "—"}</div></div>
          <div className="card"><div className="muted" style={{ fontSize: 12 }}>Warning</div><div className="metric metric-sm">{s ? s.warning : "—"}</div></div>
          <div className="card"><div className="muted" style={{ fontSize: 12 }}>Acknowledged</div><div className="metric metric-sm">{s ? s.acknowledged : "—"}</div></div>
          <div className="card"><div className="muted" style={{ fontSize: 12 }}>Resolved today</div><div className="metric metric-sm">{s ? s.resolved_today : "—"}</div></div>
        </section>

        <div style={{ marginTop: 18 }}>
          <Tabs tabs={[{ key: "alerts", label: "Alerts" }, { key: "rules", label: "Rules" }, { key: "channels", label: "Channels" }]} value={tab} onChange={setTab} />
        </div>

        <ErrorBanner message={tab === "rules" ? rules.error : tab === "channels" ? channels.error : error} />
        {notice && <NoticeBanner message={notice} onClose={() => setNotice(null)} />}

        {tab === "alerts" && (
          <section className="card" style={{ marginTop: 14 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
              <select className="input" style={{ maxWidth: 160 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
                <option value="">All statuses</option><option value="active">Active</option><option value="acknowledged">Acknowledged</option><option value="resolved">Resolved</option>
              </select>
              <select className="input" style={{ maxWidth: 160 }} value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Filter by severity">
                <option value="">All severities</option><option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Info</option>
              </select>
            </div>
            {list.length === 0 && !loading ? (
              <p className="muted"><AlertTriangle size={14} style={{ marginRight: 6, verticalAlign: -2 }} />No alerts match this filter.</p>
            ) : (
              <div className="table-wrap">
                <table className="table table-stack">
                  <thead><tr><th>Severity</th><th>Alert</th><th>Server</th><th>Value / threshold</th><th>Status</th><th>Raised</th><th></th></tr></thead>
                  <tbody>
                    {list.map((a) => (
                      <tr key={a.id}>
                        <td data-label="Severity"><span className={sevPill(a.severity)}>{a.severity}</span></td>
                        <td data-label="Alert" className="wrap-anywhere"><strong>{a.title}</strong><br /><span className="muted" style={{ fontSize: 12 }}>{a.message}</span></td>
                        <td data-label="Server" className="wrap-anywhere">{a.server_name ? <>{a.server_name}<br /><span className="muted mono" style={{ fontSize: 11 }}>{a.server_host}</span></> : "—"}</td>
                        <td data-label="Value" className="mono">{fmtValue(a) || "—"}</td>
                        <td data-label="Status"><span className={statusPill(a.status)}>{a.status}</span>{(a.escalation_level ?? 0) > 0 && <span className="pill pill-bad" style={{ marginLeft: 4 }}>Escalated ×{a.escalation_level}</span>}<br /><span className="muted" style={{ fontSize: 11 }}>{a.assigned_to ? `Owner: ${a.assigned_to}` : "Unassigned"}</span></td>
                        <td data-label="Raised" className="muted">{fmtAgo(a.created_at)}</td>
                        <td className="row-action">
                          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                            {a.status !== "acknowledged" && a.status !== "resolved" && (
                              <button type="button" className="btn secondary touch" onClick={() => act(() => alerts.ack(a.id!), "Alert acknowledged.")}>Ack</button>
                            )}
                            {a.status !== "resolved" && (
                              <button type="button" className="btn secondary touch" onClick={() => { const who = window.prompt("Assign to (leave empty to unassign)", a.assigned_to || ""); if (who !== null) act(() => alerts.assign(a.id!, who.trim()), who.trim() ? `Assigned to ${who.trim()}.` : "Alert unassigned."); }}>Assign</button>
                            )}
                            {a.status !== "resolved" && (
                              <button type="button" className="btn secondary touch" onClick={() => act(() => alerts.resolve(a.id!), "Alert resolved.")}>Resolve</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {tab === "rules" && (
          <section className="card" style={{ marginTop: 14 }}>
            {ruleList.length === 0 && !rules.loading ? (
              <p className="muted">No rules defined yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="table table-stack">
                  <thead><tr><th>Rule</th><th>Metric</th><th>Trigger</th><th>Severity</th><th>Enabled</th><th></th></tr></thead>
                  <tbody>
                    {ruleList.map((r) => (
                      <tr key={r.id}>
                        <td data-label="Rule"><strong>{r.name}</strong></td>
                        <td data-label="Metric">{ALERT_METRICS.find((m) => m.value === r.metric)?.label ?? r.metric}</td>
                        <td data-label="Trigger" className="mono">{r.operator} {r.threshold}{r.duration_seconds > 0 ? ` for ${r.duration_seconds}s` : ""}</td>
                        <td data-label="Severity"><span className={sevPill(r.severity)}>{r.severity}</span></td>
                        <td data-label="Enabled">
                          <input type="checkbox" checked={r.enabled} aria-label={`Toggle ${r.name}`} onChange={(e) => act(() => alerts.saveRule({ ...r, enabled: e.target.checked }, r.id), e.target.checked ? "Rule enabled." : "Rule disabled.")} />
                        </td>
                        <td className="row-action">
                          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                            <button type="button" className="btn secondary touch" onClick={() => setRuleEdit({ rule: r, id: r.id })}>Edit</button>
                            <button type="button" className="btn secondary touch" onClick={() => setConfirm({
                              title: "Delete rule", body: <>Delete rule <strong>{r.name}</strong>? Existing alerts are kept.</>, confirmLabel: "Delete", danger: true,
                              run: async () => { await alerts.deleteRule(r.id!); setNotice(`Rule "${r.name}" deleted.`); rules.reload(); },
                            })}>Delete</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {tab === "channels" && (
          <section className="card" style={{ marginTop: 14 }}>
            {channelList.length === 0 && !channels.loading ? (
              <p className="muted"><Bell size={14} style={{ marginRight: 6, verticalAlign: -2 }} />No notification channels configured yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="table table-stack">
                  <thead><tr><th>Name</th><th>Type</th><th>Enabled</th><th></th></tr></thead>
                  <tbody>
                    {channelList.map((c) => (
                      <tr key={c.id}>
                        <td data-label="Name"><strong>{c.name}</strong></td>
                        <td data-label="Type">{CHANNEL_TYPES.find((t) => t.value === c.type)?.label ?? c.type}</td>
                        <td data-label="Enabled">{c.enabled ? <span className="pill">Yes</span> : <span className="pill pill-idle">No</span>}</td>
                        <td className="row-action">
                          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                            <button type="button" className="btn secondary touch" disabled={testing === c.id} onClick={() => testChannel(c.id!)}>
                              <Zap size={13} style={{ marginRight: 4 }} /> {testing === c.id ? "Testing…" : "Test"}
                            </button>
                            <button type="button" className="btn secondary touch" onClick={() => setChannelEdit({ channel: c, id: c.id })}>Edit</button>
                            <button type="button" className="btn secondary touch" onClick={() => setConfirm({
                              title: "Delete channel", body: <>Delete channel <strong>{c.name}</strong>?</>, confirmLabel: "Delete", danger: true,
                              run: async () => { await notifications.deleteChannel(c.id!); setNotice(`Channel "${c.name}" deleted.`); channels.reload(); },
                            })}>Delete</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {ruleEdit && <RuleEditor state={ruleEdit} onClose={() => setRuleEdit(null)} onSaved={(msg) => { setRuleEdit(null); setNotice(msg); rules.reload(); summary.reload(); }} />}
        {channelEdit && <ChannelEditor state={channelEdit} onClose={() => setChannelEdit(null)} onSaved={(msg) => { setChannelEdit(null); setNotice(msg); channels.reload(); }} />}
        <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={() => setConfirm(null)} />
      </main>
    </Shell>
  );
}

function RuleEditor({ state, onClose, onSaved }: { state: { rule: AlertRule; id?: string }; onClose: () => void; onSaved: (msg: string) => void }) {
  const [form, setForm] = useState<AlertRule>(state.rule);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<AlertRule>) => setForm((f) => ({ ...f, ...patch }));
  const pctMetric = form.metric === "cpu" || form.metric === "memory" || form.metric === "disk";

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await alerts.saveRule(form, state.id);
      onSaved(state.id ? `Rule "${form.name}" updated.` : `Rule "${form.name}" created.`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={state.id ? "Edit rule" : "New rule"} onClose={onClose}
      actions={
        <>
          <button type="button" className="btn secondary touch" onClick={onClose}>Cancel</button>
          <button type="button" className="btn touch" onClick={save} disabled={busy || !form.name}>{busy ? "Saving…" : "Save"}</button>
        </>
      }>
      {error && <ErrorBanner message={error} />}
      <div style={{ display: "grid", gap: 12 }}>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Name</span>
          <input className="input" value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="High CPU usage" />
        </label>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Metric</span>
          <select className="input" value={String(form.metric)} onChange={(e) => set({ metric: e.target.value, threshold: ["cpu", "memory", "disk"].includes(e.target.value) ? 90 : e.target.value === "agent_offline" ? 180 : 1 })}>
            {ALERT_METRICS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Operator</span>
            <select className="input" value={String(form.operator)} onChange={(e) => set({ operator: e.target.value })}>
              <option value="gt">&gt; greater than</option><option value="lt">&lt; less than</option><option value="eq">= equals</option>
            </select>
          </label>
          <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>{pctMetric ? "Threshold (%)" : "Threshold"}</span>
            <input className="input" type="number" value={form.threshold} onChange={(e) => set({ threshold: Number(e.target.value) })} />
          </label>
        </div>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Sustained for (seconds, 0 = immediately)</span>
          <input className="input" type="number" min={0} max={86400} value={form.duration_seconds} onChange={(e) => set({ duration_seconds: Number(e.target.value) })} />
        </label>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Severity</span>
          <select className="input" value={String(form.severity)} onChange={(e) => set({ severity: e.target.value })}>
            <option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Info</option>
          </select>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Enabled
        </label>
      </div>
    </Modal>
  );
}

const CHANNEL_FIELDS: Record<string, { key: string; label: string; secret?: boolean; placeholder?: string }[]> = {
  slack: [{ key: "webhook_url", label: "Webhook URL", placeholder: "https://hooks.slack.com/services/…" }],
  discord: [{ key: "webhook_url", label: "Webhook URL", placeholder: "https://discord.com/api/webhooks/…" }],
  webhook: [{ key: "webhook_url", label: "Webhook URL" }, { key: "secret", label: "Signing secret (optional)", secret: true }],
  telegram: [{ key: "bot_token", label: "Bot token", secret: true }, { key: "chat_id", label: "Chat ID" }],
  email: [{ key: "to", label: "To address" }, { key: "smtp_host", label: "SMTP host" }, { key: "smtp_user", label: "SMTP user (optional)" }, { key: "smtp_password", label: "SMTP password (optional)", secret: true }],
};

function ChannelEditor({ state, onClose, onSaved }: { state: { channel: NotificationChannel; id?: string }; onClose: () => void; onSaved: (msg: string) => void }) {
  const [form, setForm] = useState<NotificationChannel>(state.channel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<NotificationChannel>) => setForm((f) => ({ ...f, ...patch }));
  const setCfg = (key: string, v: string) => setForm((f) => ({ ...f, config_json: { ...f.config_json, [key]: v } }));
  const fields = CHANNEL_FIELDS[String(form.type)] ?? [];

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await notifications.saveChannel(form, state.id);
      onSaved(state.id ? `Channel "${form.name}" updated.` : `Channel "${form.name}" created.`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={state.id ? "Edit channel" : "New channel"} onClose={onClose}
      actions={
        <>
          <button type="button" className="btn secondary touch" onClick={onClose}>Cancel</button>
          <button type="button" className="btn touch" onClick={save} disabled={busy || !form.name}>{busy ? "Saving…" : "Save"}</button>
        </>
      }>
      {error && <ErrorBanner message={error} />}
      <div style={{ display: "grid", gap: 12 }}>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Name</span>
          <input className="input" value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="Ops Slack" />
        </label>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Type</span>
          <select className="input" value={String(form.type)} onChange={(e) => set({ type: e.target.value, config_json: {} })} disabled={!!state.id}>
            {CHANNEL_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        {fields.map((f) => (
          <label key={f.key} style={{ display: "grid", gap: 4 }}>
            <span className="muted" style={{ fontSize: 12 }}>{f.label}{f.secret && String(form.config_json[f.key] ?? "") === "********" ? " (stored — leave as is to keep)" : ""}</span>
            <input className="input" type={f.secret ? "password" : "text"} value={String(form.config_json[f.key] ?? "")} onChange={(e) => setCfg(f.key, e.target.value)} placeholder={f.placeholder} autoComplete="new-password" />
          </label>
        ))}
        <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Enabled
        </label>
      </div>
    </Modal>
  );
}
