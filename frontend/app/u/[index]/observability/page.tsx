"use client";

// Phase 9: external observability integrations and Prometheus service discovery.

import React, { useState } from "react";
import { CheckCircle2, Copy, Plus, Zap } from "lucide-react";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, Modal, NoticeBanner, RefreshButton, errMsg, pillFor, useAgentData } from "../../../../components/admin/admin-ui";
import { Shell } from "../../../../components/shell";
import { INTEGRATION_TYPES, ObservabilityIntegration, observability, PromTargetGroup } from "../../../../lib/api";

const healthPill = (h: string) =>
  pillFor(h === "healthy" ? "ok" : h === "degraded" ? "warn" : h === "down" ? "bad" : "idle");

type EditState = { integration: ObservabilityIntegration; id?: string };

export default function ObservabilityPage() {
  const { data, loading, error, reload } = useAgentData<{ integrations: ObservabilityIntegration[]; targets: PromTargetGroup[] }>(
    async () => {
      const [integrations, targets] = await Promise.all([
        observability.integrations().then((r) => r.integrations),
        observability.prometheusTargets().catch(() => [] as PromTargetGroup[]),
      ]);
      return { integrations, targets };
    },
    []
  );
  const [edit, setEdit] = useState<EditState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [testing, setTesting] = useState<string | null>(null);

  const integrations = data?.integrations ?? [];
  const targets = data?.targets ?? [];
  const healthy = integrations.filter((i) => i.health_status === "healthy").length;
  const degraded = integrations.filter((i) => i.health_status === "degraded").length;
  const down = integrations.filter((i) => i.health_status === "down").length;

  const test = async (id: string) => {
    setTesting(id);
    try {
      const r = await observability.testIntegration(id);
      setNotice(`${r.health_status.toUpperCase()} — HTTP ${r.status_code}, ${r.latency_ms} ms: ${r.message}`);
      reload();
    } catch (e) {
      setNotice(null);
      alert(errMsg(e));
    } finally {
      setTesting(null);
    }
  };

  const remove = (i: ObservabilityIntegration): ConfirmSpec => ({
    title: "Delete integration",
    body: <>Delete <strong>{i.name}</strong>? Alert health updates will stop for it.</>,
    confirmLabel: "Delete",
    danger: true,
    run: async () => {
      await observability.deleteIntegration(i.id!);
      setNotice(`Integration "${i.name}" deleted.`);
      reload();
    },
  });

  return (
    <Shell>
    <main className="content">
      <div className="page-header">
        <div className="page-header-text">
          <h1 className="page-title" style={{ margin: "0 0 6px" }}>Observability</h1>
          <p className="muted" style={{ margin: 0 }}>Connect Prometheus, Grafana, Loki, Alertmanager and OpenTelemetry endpoints.</p>
        </div>
        <div className="page-header-actions">
          <RefreshButton loading={loading} onClick={reload} />
          <button type="button" className="btn touch" onClick={() => setEdit({ integration: { name: "", type: "prometheus", url: "", api_token: "", has_token: false, config_json: {}, enabled: true, health_status: "unknown" } })}>
            <Plus size={15} style={{ marginRight: 6 }} /> Add integration
          </button>
        </div>
      </div>

      <ErrorBanner message={error} />
      {notice && <NoticeBanner message={notice} onClose={() => setNotice(null)} />}

      <section className="grid metric-grid" style={{ marginTop: 20 }}>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Integrations</div><div className="metric metric-sm">{integrations.length}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Healthy</div><div className="metric metric-sm">{healthy}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Degraded</div><div className="metric metric-sm">{degraded}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Down</div><div className="metric metric-sm">{down}</div></div>
      </section>

      <section className="card" style={{ marginTop: 20 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Integrations</h2>
        {integrations.length === 0 && !loading ? (
          <p className="muted">No integrations configured yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead>
                <tr><th>Name</th><th>Type</th><th>URL</th><th>Health</th><th>Last checked</th><th></th></tr>
              </thead>
              <tbody>
                {integrations.map((i) => (
                  <tr key={i.id}>
                    <td data-label="Name"><strong>{i.name}</strong>{!i.enabled && <span className="pill pill-idle" style={{ marginLeft: 8 }}>Disabled</span>}</td>
                    <td data-label="Type">{INTEGRATION_TYPES.find((t) => t.value === i.type)?.label ?? i.type}</td>
                    <td data-label="URL" className="wrap-anywhere mono" style={{ fontSize: 12 }}>{i.url}</td>
                    <td data-label="Health"><span className={healthPill(i.health_status)}>{i.health_status}</span></td>
                    <td data-label="Last checked" className="muted">{i.last_checked_at ? new Date(i.last_checked_at).toLocaleString() : "—"}</td>
                    <td className="row-action">
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                        <button type="button" className="btn secondary touch" disabled={testing === i.id} onClick={() => test(i.id!)}>
                          <Zap size={13} style={{ marginRight: 4 }} /> {testing === i.id ? "Testing…" : "Test"}
                        </button>
                        <button type="button" className="btn secondary touch" onClick={() => setEdit({ integration: i, id: i.id })}>Edit</button>
                        <button type="button" className="btn secondary touch" onClick={() => setConfirm(remove(i))}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" style={{ marginTop: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <h2 style={{ fontSize: 16, margin: 0 }}>Prometheus service discovery</h2>
          <CopyTargetsButton json={JSON.stringify(targets, null, 2)} />
        </div>
        <p className="muted" style={{ fontSize: 13 }}>Point Prometheus at <span className="mono">/api/v1/observability/prometheus/targets</span> (HTTP SD) to scrape every agent&apos;s metrics port.</p>
        <pre className="mono wrap-anywhere" style={{ fontSize: 12, background: "#0f0f0f", padding: 12, borderRadius: 8, overflow: "auto", maxHeight: 320 }}>{JSON.stringify(targets, null, 2)}</pre>
      </section>

      {edit && <IntegrationEditor state={edit} onClose={() => setEdit(null)} onSaved={(msg) => { setEdit(null); setNotice(msg); reload(); }} />}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={() => setConfirm(null)} />
    </main>
    </Shell>
  );
}

function CopyTargetsButton({ json }: { json: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn secondary touch"
      onClick={async () => {
        try { await navigator.clipboard.writeText(json); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard unavailable */ }
      }}
    >
      {copied ? <CheckCircle2 size={13} style={{ marginRight: 4 }} /> : <Copy size={13} style={{ marginRight: 4 }} />} {copied ? "Copied" : "Copy JSON"}
    </button>
  );
}

function IntegrationEditor({ state, onClose, onSaved }: { state: EditState; onClose: () => void; onSaved: (msg: string) => void }) {
  const { integration, id } = state;
  const [form, setForm] = useState<ObservabilityIntegration>(integration);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<ObservabilityIntegration>) => setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await observability.saveIntegration(form, id);
      onSaved(id ? `Integration "${form.name}" updated.` : `Integration "${form.name}" added.`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={id ? "Edit integration" : "Add integration"} onClose={onClose}
      actions={
        <>
          <button type="button" className="btn secondary touch" onClick={onClose}>Cancel</button>
          <button type="button" className="btn touch" onClick={save} disabled={busy || !form.name || !form.url}>{busy ? "Saving…" : "Save"}</button>
        </>
      }>
      {error && <ErrorBanner message={error} />}
      <div style={{ display: "grid", gap: 12 }}>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Name</span>
          <input className="input" value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="Production Grafana" />
        </label>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Type</span>
          <select className="input" value={String(form.type)} onChange={(e) => set({ type: e.target.value })}>
            {INTEGRATION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>Base URL</span>
          <input className="input" value={form.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://prometheus.example.com" />
        </label>
        <label style={{ display: "grid", gap: 4 }}><span className="muted" style={{ fontSize: 12 }}>API token {form.has_token ? "(stored — leave blank to keep)" : "(optional)"}</span>
          <input className="input" type="password" value={form.api_token ?? ""} onChange={(e) => set({ api_token: e.target.value })} placeholder={form.has_token ? "********" : ""} autoComplete="new-password" />
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Enabled
        </label>
      </div>
    </Modal>
  );
}
