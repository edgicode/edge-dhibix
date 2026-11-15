"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, X, Power, RotateCcw, Eraser, Settings, Minus, ShieldAlert, Server as ServerIcon, KeyRound, Copy, Check, ClipboardPaste, TextSelect } from "lucide-react";
import { getTerminalStatus, listTerminalSessions, terminateSession, statusInfo, formatBytes, type TerminalStatus, type TerminalSession } from "../../lib/api";
import { TerminalPane, writeClipboardText, type TerminalPaneHandle, type ConnState, type ReadyInfo, type TextScope } from "./terminal-pane";
import { SSHSettingsDialog, HostKeyDialog } from "./ssh-settings";
import { TERMINAL_THEMES, type TerminalThemeName } from "./themes";

type Tab = { key:number; title:string; state:ConnState; detail?:string; info?:ReadyInfo };

const STATE_PILL: Record<ConnState, { label:string; cls:string }> = {
  connected: { label:"Connected", cls:"pill" },
  connecting: { label:"Connecting", cls:"pill pill-warn" },
  reconnecting: { label:"Reconnecting", cls:"pill pill-warn" },
  disconnected: { label:"Disconnected", cls:"pill pill-bad" },
};

// Control sequences sent by the touch quick-key bar.
const QUICK_KEYS: { label:string; seq?:string; ctrl?:boolean }[] = [
  { label:"Ctrl", ctrl:true }, { label:"Esc", seq:"\x1b" }, { label:"Tab", seq:"\t" },
  { label:"↑", seq:"\x1b[A" }, { label:"↓", seq:"\x1b[B" }, { label:"|", seq:"|" }, { label:"/", seq:"/" }, { label:"~", seq:"~" },
];

const PREFS_KEY = "edgicode.terminal.prefs";

function CopyTextDialog({
  initialScope = "all",
  getText,
  onCopied,
  onClose,
}: {
  initialScope?:TextScope;
  getText:(scope:TextScope) => string;
  onCopied:() => void;
  onClose:() => void;
}) {
  const [scope, setScope] = useState<TextScope>(initialScope);
  const [text, setText] = useState(() => getText(initialScope));
  const [selectedText, setSelectedText] = useState("");
  const [status, setStatus] = useState<null | "all" | "sel">(null);
  const [err, setErr] = useState<string|null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback((nextScope:TextScope) => {
    setScope(nextScope);
    setText(getText(nextScope));
    setSelectedText("");
    setErr(null);
  }, [getText]);

  const syncSelection = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    const s = ta.selectionStart ?? 0;
    const e = ta.selectionEnd ?? 0;
    setSelectedText(e > s ? ta.value.slice(s, e) : "");
  }, []);

  useEffect(() => {
    const onKey = (e:KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onSelChange = () => {
      if (document.activeElement === taRef.current) syncSelection();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("selectionchange", onSelChange);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("selectionchange", onSelChange);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [onClose, syncSelection]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    requestAnimationFrame(() => {
      if (scope === "all") ta.scrollTop = ta.scrollHeight;
      else ta.scrollTop = 0;
    });
  }, [scope, text]);

  const flash = (kind:"all" | "sel") => {
    setStatus(kind);
    setErr(null);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setStatus(null), 1800);
  };

  const selectAllText = () => {
    const ta = taRef.current;
    if (!ta || !text) return;
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    setSelectedText(text);
    setErr(null);
  };

  const copyText = async (value:string, kind:"all" | "sel") => {
    if (!value) return;
    const ok = await writeClipboardText(value);
    if (ok) {
      flash(kind);
      onCopied();
      return;
    }
    if (kind === "all") selectAllText();
    setErr("Clipboard access was blocked by the browser. Long-press the highlighted text and choose Copy.");
  };

  return (
    <div className="fm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card fm-modal term-copy-modal" role="dialog" aria-modal="true" aria-label="Select and copy terminal text">
        <div className="fm-modal-head">
          <h2>Select &amp; Copy Text</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="term-copy-bar">
          <div className="term-seg" role="group" aria-label="Terminal text scope">
            <button type="button" className={`btn ${scope === "all" ? "" : "secondary"}`} onClick={() => reload("all")}>All output</button>
            <button type="button" className={`btn ${scope === "visible" ? "" : "secondary"}`} onClick={() => reload("visible")}>Visible screen</button>
          </div>
          <button type="button" className="btn secondary touch" onClick={() => reload(scope)} title="Refresh output">
            <RotateCcw size={14} /><span>Refresh</span>
          </button>
        </div>

        <p className="muted term-copy-hint">Long-press inside the box to drag selection handles over an SSH key or credential, or use Copy all.</p>

        <textarea
          ref={taRef}
          readOnly
          className="input mono term-copy-area"
          value={text}
          placeholder="No terminal output yet."
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          onSelect={syncSelection}
          onKeyUp={syncSelection}
          onMouseUp={syncSelection}
          onTouchEnd={syncSelection}
        />

        {err && <p className="term-alert warn">{err}</p>}

        <div className="fm-modal-actions">
          <button type="button" className="btn secondary touch" disabled={!text} onClick={selectAllText}>
            <span>Select all</span>
          </button>
          <button type="button" className="btn secondary touch" disabled={!selectedText} onClick={() => void copyText(selectedText, "sel")}>
            {status === "sel" ? <Check size={15} /> : <Copy size={15} />}
            <span>{status === "sel" ? "Copied selection" : "Copy selected"}</span>
          </button>
          <button type="button" className="btn touch" disabled={!text} onClick={() => void copyText(text, "all")}>
            {status === "all" ? <Check size={15} /> : <Copy size={15} />}
            <span>{status === "all" ? "Copied all" : "Copy all"}</span>
          </button>
          <button type="button" className="btn secondary touch" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export function TerminalWorkspace({ serverId }: { serverId:string }) {
  const [status, setStatus] = useState<TerminalStatus|null>(null);
  const [statusErr, setStatusErr] = useState<string|null>(null);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeKey, setActiveKey] = useState<number|null>(null);
  const [fontSize, setFontSize] = useState(14);
  const [theme, setTheme] = useState<TerminalThemeName>("dark");
  const [ctrlArmed, setCtrlArmed] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dialog, setDialog] = useState<null | { kind:"ssh" } | { kind:"hostkey"; reason?:string } | { kind:"copy"; initialScope?:TextScope }>(null);
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const panes = useRef(new Map<number, TerminalPaneHandle>());
  const nextKey = useRef(1);

  const refresh = useCallback(() => {
    getTerminalStatus(serverId).then((s) => { setStatus(s); setStatusErr(null); }).catch((e) => setStatusErr((e as Error).message));
    listTerminalSessions(serverId).then((r) => setSessions(r.sessions)).catch(() => {});
  }, [serverId]);
  useEffect(() => { refresh(); const t = setInterval(refresh, 15000); return () => clearInterval(t); }, [refresh]);

  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
      if (p.fontSize >= 10 && p.fontSize <= 24) setFontSize(p.fontSize);
      if (p.theme in TERMINAL_THEMES) setTheme(p.theme);
    } catch { /* ignore */ }
  }, []);
  useEffect(() => { try { localStorage.setItem(PREFS_KEY, JSON.stringify({ fontSize, theme })); } catch { /* ignore */ } }, [fontSize, theme]);

  const ready = !!status?.ssh.configured && !!status.ssh.host_key_trusted && status.credential_key_configured && status.can_open;

  const openTab = useCallback(() => {
    const key = nextKey.current++;
    setTabs((t) => [...t, { key, title:`Session ${key}`, state:"connecting" }]);
    setActiveKey(key);
  }, []);
  const closeTab = (key:number) => {
    panes.current.get(key)?.disconnect();
    panes.current.delete(key);
    setTabs((t) => {
      const rest = t.filter((x) => x.key !== key);
      if (activeKey === key) setActiveKey(rest.length ? rest[rest.length - 1].key : null);
      return rest;
    });
    setTimeout(refresh, 500);
  };
  const patchTab = (key:number, p:Partial<Tab>) => setTabs((t) => t.map((x) => x.key === key ? { ...x, ...p } : x));

  const active = tabs.find((t) => t.key === activeKey) ?? null;
  const pane = activeKey != null ? panes.current.get(activeKey) : undefined;
  const markCopied = useCallback(() => {
    setCopied(true);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 1800);
  }, []);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  useEffect(() => {
    setHasSelection(activeKey != null ? !!panes.current.get(activeKey)?.hasSelection() : false);
  }, [activeKey]);

  const quickKey = (k:(typeof QUICK_KEYS)[number]) => {
    if (k.ctrl) { setCtrlArmed((v) => !v); pane?.focus(); return; }
    let seq = k.seq!;
    if (ctrlArmed && seq.length === 1) { const c = seq.toUpperCase().charCodeAt(0); if (c >= 64 && c <= 95) seq = String.fromCharCode(c - 64); setCtrlArmed(false); }
    pane?.send(seq);
  };

  // Ctrl armed from the touch bar applies to the next typed letter.
  useEffect(() => {
    if (!ctrlArmed) return;
    const h = (e:KeyboardEvent) => {
      if (e.key.length === 1 && /[a-z@[\\\]^_]/i.test(e.key)) {
        e.preventDefault(); e.stopPropagation();
        pane?.send(String.fromCharCode(e.key.toUpperCase().charCodeAt(0) - 64)); setCtrlArmed(false);
      }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [ctrlArmed, pane]);

  const agent = status ? statusInfo(status.agent.status) : null;
  const agentOffline = !!status && status.agent.status !== "online";
  const target = active?.info ? `${active.info.user}@${active.info.host}:${active.info.port}`
    : status?.ssh.configured ? `${status.ssh.username}@${status.ssh.host}:${status.ssh.port}` : "SSH not configured";

  return (
    <div className="term-workspace">
      <div className="card term-status">
        <div className="term-status-items">
          <span className="term-target mono" title="SSH target"><ServerIcon size={14} /> {target}</span>
          {agent && <span className={`pill pill-${agent.tone === "ok" ? "ok" : agent.tone}`}>Agent: {agent.label}</span>}
          {status && <span className={`pill ${!status.ssh.configured ? "pill-idle" : status.ssh.reachable ? "" : "pill-bad"}`}>
            SSH: {!status.ssh.configured ? "not configured" : status.ssh.reachable ? "reachable" : "unreachable"}
          </span>}
          {status?.ssh.configured && !status.ssh.host_key_trusted && <span className="pill pill-warn">Host key untrusted</span>}
          {agentOffline && status?.ssh.reachable && <span className="pill pill-warn">SSH fallback — agent offline</span>}
        </div>
        <div className="term-status-items">
          {status && <span className="muted">{status.active_sessions}/{status.limits.max_sessions_per_server} active</span>}
          <button type="button" className="btn secondary touch" onClick={() => setDialog({ kind:"ssh" })}><Settings size={15} /> SSH settings</button>
        </div>
      </div>

      {statusErr && <p className="term-alert bad">{statusErr}</p>}
      {status && !status.credential_key_configured && <p className="term-alert bad">The terminal is disabled: SSH_CREDENTIAL_KEY is not configured on the API.</p>}
      {status && status.credential_key_configured && !status.ssh.configured && (
        <div className="card term-empty"><KeyRound size={22} /><div><strong>Set up SSH to use the terminal</strong><p className="muted">Add the host, user and a password or private key for this server.</p></div>
          {status.can_manage && <button type="button" className="btn" onClick={() => setDialog({ kind:"ssh" })}>Configure SSH</button>}</div>
      )}
      {status?.ssh.configured && !status.ssh.host_key_trusted && (
        <div className="card term-empty"><ShieldAlert size={22} /><div><strong>Host key not trusted</strong><p className="muted">Verify and pin the server&apos;s SSH host key before opening a session.</p></div>
          <button type="button" className="btn" onClick={() => setDialog({ kind:"hostkey" })}>Verify host key</button></div>
      )}
      {status && !status.can_open && <p className="term-alert bad">Your role does not permit opening terminal sessions.</p>}

      <div className="card terminal-card">
        <div className="term-tabs" role="tablist">
          {tabs.map((t) => (
            <div key={t.key} role="tab" aria-selected={t.key === activeKey} className={`term-tab${t.key === activeKey ? " active" : ""}`} onClick={() => setActiveKey(t.key)}>
              <span className={`term-dot ${t.state}`} aria-hidden />
              <span>{t.title}</span>
              <button type="button" className="term-tab-x" aria-label={`Close ${t.title}`} onClick={(e) => { e.stopPropagation(); closeTab(t.key); }}><X size={13} /></button>
            </div>
          ))}
          <button type="button" className="term-tab new" onClick={openTab} disabled={!ready || (status ? tabs.length >= status.limits.max_sessions_per_user : false)}>
            <Plus size={14} /> New Session
          </button>
        </div>

        <div className="terminal-toolbar">
          <div className="term-status-items">
            {active ? <span className={STATE_PILL[active.state].cls}>{STATE_PILL[active.state].label}</span> : <span className="muted">No session</span>}
            {active?.detail && <span className="muted term-detail">{active.detail}</span>}
          </div>
          <div className="terminal-actions">
            <button
              type="button"
              className={`btn ${hasSelection || copied ? "" : "secondary"} touch`}
              disabled={!active || (!hasSelection && !copied)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void pane?.copySelection()}
              title="Copy selected text (Ctrl+C / Ctrl+Shift+C)"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
            <button
              type="button"
              className="btn secondary touch"
              disabled={!active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setDialog({ kind:"copy", initialScope:"all" })}
              title="Select and copy terminal output text"
            >
              <TextSelect size={15} />
              <span>Select text</span>
            </button>
            <button
              type="button"
              className="btn secondary touch"
              disabled={!active || active.state !== "connected"}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void pane?.pasteFromClipboard()}
              title="Paste from clipboard (Ctrl+Shift+V)"
            >
              <ClipboardPaste size={15} />
              <span>Paste</span>
            </button>
            <button type="button" className="btn secondary touch" disabled={!active || active.state === "disconnected"} onClick={() => pane?.disconnect()} title="Disconnect"><Power size={15} /></button>
            <button type="button" className="btn secondary touch" disabled={!active || !ready} onClick={() => pane?.reconnect()} title="Reconnect"><RotateCcw size={15} /></button>
            <button type="button" className="btn secondary touch" disabled={!active} onClick={() => pane?.clear()} title="Clear scrollback"><Eraser size={15} /></button>
            <button type="button" className="btn secondary touch" onClick={() => setFontSize((s) => Math.max(10, s - 1))} title="Smaller font" aria-label="Decrease font size"><Minus size={15} /></button>
            <span className="muted term-font">{fontSize}px</span>
            <button type="button" className="btn secondary touch" onClick={() => setFontSize((s) => Math.min(24, s + 1))} title="Larger font" aria-label="Increase font size"><Plus size={15} /></button>
            <select className="input term-theme" value={theme} onChange={(e) => setTheme(e.target.value as TerminalThemeName)} aria-label="Terminal theme">
              {(Object.keys(TERMINAL_THEMES) as TerminalThemeName[]).map((k) => <option key={k} value={k}>{TERMINAL_THEMES[k].label}</option>)}
            </select>
          </div>
        </div>

        <div className="term-screen-wrap" style={{ background: TERMINAL_THEMES[theme].xterm.background }}>
          {tabs.length === 0 && (
            <div className="term-placeholder muted">
              {ready ? <button type="button" className="btn" onClick={openTab}><Plus size={15} /> Open a session</button> : "Configure SSH and trust the host key to open a session."}
            </div>
          )}
          {tabs.map((t) => (
            <TerminalPane
              key={t.key}
              ref={(h) => { if (h) panes.current.set(t.key, h); }}
              serverId={serverId}
              active={t.key === activeKey}
              fontSize={fontSize}
              theme={theme}
              onState={(state, detail) => { patchTab(t.key, { state, detail }); if (state !== "connecting") setTimeout(refresh, 300); }}
              onReady={(info) => patchTab(t.key, { info, detail:undefined })}
              onError={(m) => {
                patchTab(t.key, { detail:m });
                if (/host key/i.test(m)) setDialog({ kind:"hostkey", reason:m });
              }}
              onSelectionChange={(sel) => { if (t.key === activeKey) setHasSelection(sel); }}
              onCopied={markCopied}
              onOpenCopyModal={(initialScope) => setDialog({ kind:"copy", initialScope: initialScope ?? "all" })}
            />
          ))}
        </div>

        <div className="term-quickkeys" aria-label="Quick keys">
          {hasSelection && (
            <>
              <button
                type="button"
                className="btn touch"
                disabled={!active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void pane?.copySelection()}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
              <button
                type="button"
                className="btn secondary touch"
                disabled={!active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pane?.clearSelection()}
              >
                <X size={14} />
                <span>Clear</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="btn secondary touch"
            disabled={!active}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setDialog({ kind:"copy", initialScope:"all" })}
          >
            <TextSelect size={14} />
            <span>Select text</span>
          </button>
          {QUICK_KEYS.map((k) => (
            <button key={k.label} type="button" className={`btn secondary touch${k.ctrl && ctrlArmed ? " armed" : ""}`} disabled={!active || active.state !== "connected"}
              onMouseDown={(e) => e.preventDefault()} onClick={() => quickKey(k)}>{k.label}</button>
          ))}
        </div>
      </div>

      <div className="card">
        <h2 className="term-h2">Recent sessions</h2>
        {sessions.length === 0 ? <p className="muted">No sessions yet.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Started</th><th>User</th><th>From</th><th>Duration</th><th>Traffic</th><th>Status</th><th /></tr></thead>
              <tbody>
                {sessions.map((s) => {
                  const end = s.ended_at ? new Date(s.ended_at).getTime() : Date.now();
                  const secs = Math.max(0, Math.round((end - new Date(s.started_at).getTime()) / 1000));
                  return (
                    <tr key={s.id}>
                      <td data-label="Started">{new Date(s.started_at).toLocaleString()}</td>
                      <td data-label="User">{s.actor}</td>
                      <td data-label="From" className="mono">{s.remote_addr}</td>
                      <td data-label="Duration">{secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`}</td>
                      <td data-label="Traffic">↑{formatBytes(s.bytes_in)} ↓{formatBytes(s.bytes_out)}</td>
                      <td data-label="Status">{s.live ? <span className="pill">Live</span> : <span className="muted">{s.end_reason || "ended"}</span>}</td>
                      <td className="row-action">{s.live && (status?.can_manage || s.actor === status?.actor) &&
                        <button type="button" className="btn secondary" onClick={() => { if (confirm("Terminate this session?")) terminateSession(serverId, s.id).then(refresh).catch((e) => alert((e as Error).message)); }}>Terminate</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dialog?.kind === "ssh" && <SSHSettingsDialog serverId={serverId} canManage={!!status?.can_manage} onClose={() => setDialog(null)} onSaved={refresh} />}
      {dialog?.kind === "hostkey" && <HostKeyDialog serverId={serverId} canManage={!!status?.can_manage} reason={dialog.reason} onClose={() => setDialog(null)}
        onTrusted={() => { setDialog(null); refresh(); if (active && active.state === "disconnected") pane?.reconnect(); }} />}
      {dialog?.kind === "copy" && pane && (
        <CopyTextDialog
          initialScope={dialog.initialScope}
          getText={(scope) => pane.getText(scope)}
          onCopied={markCopied}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
