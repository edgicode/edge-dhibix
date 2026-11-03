"use client";

// Shared building blocks for the Phase 4 admin workspaces (processes,
// services, Docker, logs, networking). Reuses the file manager's modal styles.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, RefreshCw, X } from "lucide-react";

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Request failed");

/** Runs an async loader with loading/error state and optional auto-refresh. */
export function useAgentData<T>(load: () => Promise<T>, deps: unknown[], autoMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try { setData(await load()); setError(null); }
    catch (e) { setError(errMsg(e)); }
    finally { setLoading(false); inFlight.current = false; }
  }, deps);
  useEffect(() => { run(); }, [run]);
  useEffect(() => {
    if (!autoMs) return;
    const t = setInterval(run, autoMs);
    return () => clearInterval(t);
  }, [autoMs, run]);
  return { data, loading, error, reload: run, setData };
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="auth-banner error" style={{ marginBottom: 14 }} role="alert">
      <AlertCircle size={16} /><span className="wrap-anywhere">{message}</span>
    </div>
  );
}

export function NoticeBanner({ message, onClose }: { message: string | null; onClose: () => void }) {
  if (!message) return null;
  return (
    <div className="card" style={{ marginBottom: 14, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }} role="status">
      <span className="wrap-anywhere" style={{ fontSize: 13 }}>{message}</span>
      <button type="button" className="icon-btn" onClick={onClose} aria-label="Dismiss"><X size={16} /></button>
    </div>
  );
}

export function RefreshButton({ loading, onClick, label = "Refresh" }: { loading: boolean; onClick: () => void; label?: string }) {
  return (
    <button type="button" className="btn secondary touch" onClick={onClick} disabled={loading}>
      <RefreshCw size={13} className={loading ? "spin" : ""} /> {label}
    </button>
  );
}

export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div className="range-tabs admin-tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={value === t.key} className={value === t.key ? "active" : ""} onClick={() => onChange(t.key)}>{t.label}</button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, wide, children, actions }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode; actions?: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fm-overlay" onClick={onClose}>
      <div className={`card fm-modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="fm-modal-head"><h2>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
        {actions && <div className="fm-modal-actions">{actions}</div>}
      </div>
    </div>
  );
}

export type ConfirmSpec = { title: string; body: React.ReactNode; confirmLabel: string; danger?: boolean; typeToConfirm?: string; run: () => Promise<string | void> };

/** Confirmation dialog for destructive operations. Optional type-to-confirm. */
export function ConfirmDialog({ spec, onClose, onDone }: { spec: ConfirmSpec | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setTyped(""); setError(null); setBusy(false); }, [spec]);
  if (!spec) return null;
  const blocked = !!spec.typeToConfirm && typed.trim() !== spec.typeToConfirm;
  const go = async () => {
    setBusy(true); setError(null);
    try { const m = await spec.run(); onDone(m || "Done"); onClose(); }
    catch (e) { setError(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title={spec.title} onClose={busy ? () => {} : onClose} actions={<>
      <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className={`btn ${spec.danger ? "danger" : ""}`} onClick={go} disabled={busy || blocked}>{busy ? "Working…" : spec.confirmLabel}</button>
    </>}>
      <div className="fm-form">
        <div style={{ fontSize: 13, lineHeight: 1.5 }}>{spec.body}</div>
        {spec.typeToConfirm && (
          <label className="fm-field">Type <strong className="mono">{spec.typeToConfirm}</strong> to confirm
            <input className="input mono" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
          </label>
        )}
        {error && <p className="danger-text" style={{ fontSize: 13 }}>{error}</p>}
      </div>
    </Modal>
  );
}

/** Scrollable monospace log/text output with copy and download. */
export function LogView({ lines, filename, emptyText = "No output." }: { lines: string[]; filename?: string; emptyText?: string }) {
  const text = lines.join("\n");
  const copy = () => navigator.clipboard?.writeText(text).catch(() => {});
  const download = () => {
    const url = URL.createObjectURL(new Blob([text + "\n"], { type: "text/plain" }));
    const a = document.createElement("a"); a.href = url; a.download = filename || "log.txt"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginBottom: 6 }}>
        <span className="muted" style={{ fontSize: 12, marginRight: "auto", alignSelf: "center" }}>{lines.length.toLocaleString()} lines</span>
        <button type="button" className="btn secondary" onClick={copy} disabled={!lines.length}>Copy</button>
        <button type="button" className="btn secondary" onClick={download} disabled={!lines.length}>Download</button>
      </div>
      <pre className="admin-log mono">{lines.length ? text : emptyText}</pre>
    </div>
  );
}

export const pillFor = (tone: "ok" | "warn" | "bad" | "idle") => (tone === "ok" ? "pill" : `pill pill-${tone}`);

export function fmtRuntime(sec: number) {
  if (!sec || sec < 0) return "—";
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m`;
  return `${Math.floor(sec)}s`;
}

export function SortHeader<K extends string>({ k, label, sort, setSort }: { k: K; label: string; sort: { key: K; desc: boolean }; setSort: (s: { key: K; desc: boolean }) => void }) {
  const active = sort.key === k;
  return (
    <th aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button type="button" className="admin-sort" onClick={() => setSort({ key: k, desc: active ? !sort.desc : true })}>
        {label}{active ? (sort.desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
}
