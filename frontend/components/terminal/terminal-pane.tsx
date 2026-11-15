"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Check, Copy, TextSelect, X } from "lucide-react";
import type { Terminal } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import { issueTerminalTicket, terminalWsUrl } from "../../lib/api";
import { TERMINAL_THEMES, type TerminalThemeName } from "./themes";

export type ConnState = "connecting" | "connected" | "reconnecting" | "disconnected";
export type ReadyInfo = { session_id:string; user:string; host:string; port:number };
export type TextScope = "visible" | "all";

export type TerminalPaneHandle = {
  disconnect():void;
  reconnect():void;
  clear():void;
  send(data:string):void;
  focus():void;
  fit():void;
  copySelection():Promise<boolean>;
  copyVisible():Promise<boolean>;
  pasteFromClipboard():Promise<boolean>;
  selectAll():void;
  clearSelection():void;
  hasSelection():boolean;
  getText(scope?:TextScope):string;
};

type Props = {
  serverId:string;
  active:boolean;
  fontSize:number;
  theme:TerminalThemeName;
  onState(state:ConnState, detail?:string):void;
  onReady(info:ReadyInfo):void;
  /** Called with the backend error message (e.g. host key not trusted). */
  onError(message:string):void;
  onSelectionChange?(hasSelection:boolean):void;
  onCopied?():void;
  onOpenCopyModal?(initialScope?:TextScope):void;
};

const MAX_AUTO_RETRIES = 3;

function isCoarsePointer():boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
}

function readTerminalText(t:Terminal, scope:TextScope):string {
  const buf = t.buffer.active;
  const start = scope === "visible" ? buf.viewportY : 0;
  const end = scope === "visible" ? Math.min(buf.length, buf.viewportY + t.rows) : buf.length;
  const lines:string[] = [];
  for (let i = start; i < end; i++) {
    const line = buf.getLine(i);
    if (!line) continue;
    const next = i + 1 < end ? buf.getLine(i + 1) : undefined;
    const text = line.translateToString(!next?.isWrapped);
    if (i > start && line.isWrapped && lines.length > 0) {
      lines[lines.length - 1] += text;
    } else {
      lines.push(text);
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

export async function writeClipboardText(text:string):Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below when Clipboard API is restricted.
    }
  }
  if (typeof document === "undefined") return false;
  const prevActive = document.activeElement as HTMLElement | null;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "0";
  ta.style.left = "0";
  ta.style.width = "2em";
  ta.style.height = "2em";
  ta.style.padding = "0";
  ta.style.border = "0";
  ta.style.outline = "0";
  ta.style.boxShadow = "none";
  ta.style.background = "transparent";
  ta.style.opacity = "0";
  ta.style.fontSize = "16px";
  document.body.appendChild(ta);
  ta.focus({ preventScroll: true });
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(ta);
    if (prevActive && typeof prevActive.focus === "function" && prevActive !== document.body) {
      try { prevActive.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
  }
  return ok;
}

/**
 * One xterm instance bridged to the API's SSH PTY WebSocket.
 * xterm touches window/canvas, so it is imported dynamically after mount.
 */
export const TerminalPane = forwardRef<TerminalPaneHandle, Props>(function TerminalPane(
  { serverId, active, fontSize, theme, onState, onReady, onError, onSelectionChange, onCopied, onOpenCopyModal }, ref,
) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const manualClose = useRef(false);
  const retries = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selCopyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cb = useRef({ onState, onReady, onError, onSelectionChange, onCopied, onOpenCopyModal });
  cb.current = { onState, onReady, onError, onSelectionChange, onCopied, onOpenCopyModal };
  const encoder = useRef(new TextEncoder());
  const [menu, setMenu] = useState<null | { x:number; y:number; hasSel:boolean }>(null);
  const [hasSel, setHasSel] = useState(false);
  const [selCopied, setSelCopied] = useState(false);

  const flashSelCopied = useCallback(() => {
    setSelCopied(true);
    if (selCopyTimer.current) clearTimeout(selCopyTimer.current);
    selCopyTimer.current = setTimeout(() => setSelCopied(false), 1800);
  }, []);

  useEffect(() => () => {
    if (selCopyTimer.current) clearTimeout(selCopyTimer.current);
  }, []);

  const syncSelection = useCallback(() => {
    const sel = !!termRef.current?.hasSelection();
    setHasSel(sel);
    cb.current.onSelectionChange?.(sel);
    setMenu((m) => (m ? { ...m, hasSel: sel } : null));
    return sel;
  }, []);

  const sendResize = useCallback(() => {
    const t = termRef.current, ws = wsRef.current;
    if (t && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type:"resize", cols:t.cols, rows:t.rows }));
  }, []);

  const fit = useCallback(() => {
    try { fitRef.current?.fit(); } catch { /* not visible yet */ }
    sendResize();
  }, [sendResize]);

  const copySelection = useCallback(async () => {
    const t = termRef.current;
    if (!t) return false;
    const text = t.getSelection();
    if (!text) return false;
    const ok = await writeClipboardText(text);
    if (!isCoarsePointer()) t.focus();
    if (ok) {
      flashSelCopied();
      cb.current.onCopied?.();
    } else {
      cb.current.onOpenCopyModal?.("all");
    }
    return ok;
  }, [flashSelCopied]);

  const copyVisible = useCallback(async () => {
    const t = termRef.current;
    if (!t) return false;
    const text = readTerminalText(t, "visible");
    if (!text) return false;
    const ok = await writeClipboardText(text);
    if (!isCoarsePointer()) t.focus();
    if (ok) {
      cb.current.onCopied?.();
    } else {
      cb.current.onOpenCopyModal?.("visible");
    }
    return ok;
  }, []);

  const selectAll = useCallback(() => {
    const t = termRef.current;
    if (!t) return;
    t.selectAll();
    syncSelection();
  }, [syncSelection]);

  const clearSelection = useCallback(() => {
    const t = termRef.current;
    if (!t) return;
    t.clearSelection();
    syncSelection();
  }, [syncSelection]);

  const pasteFromClipboard = useCallback(async () => {
    const t = termRef.current;
    if (!t || typeof navigator === "undefined" || !navigator.clipboard?.readText) return false;
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        t.paste(text);
        t.focus();
        return true;
      }
      t.focus();
      return false;
    } catch {
      t.focus();
      return false;
    }
  }, []);

  const connect = useCallback(async (isRetry:boolean) => {
    const t = termRef.current;
    if (!t) return;
    manualClose.current = false;
    cb.current.onState(isRetry ? "reconnecting" : "connecting");
    let ticket;
    try {
      ticket = await issueTerminalTicket(serverId);
    } catch (e) {
      const msg = (e as Error).message;
      t.writeln(`\r\n\x1b[31m✖ ${msg}\x1b[0m`);
      cb.current.onError(msg);
      cb.current.onState("disconnected", msg);
      return;
    }
    const ws = new WebSocket(terminalWsUrl(ticket.path, ticket.ticket, t.cols, t.rows));
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;
    let gotReady = false;
    let fatal = false;
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") { t.write(new Uint8Array(ev.data as ArrayBuffer)); return; }
      let m: { type:string; message?:string; reason?:string } & Partial<ReadyInfo>;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === "ready") {
        gotReady = true; retries.current = 0;
        cb.current.onReady(m as unknown as ReadyInfo);
        cb.current.onState("connected");
        fit();
      } else if (m.type === "error" && m.message) {
        if (!gotReady) fatal = true;
        t.writeln(`\r\n\x1b[31m✖ ${m.message}\x1b[0m`);
        cb.current.onError(m.message);
      } else if (m.type === "exit") {
        t.writeln(`\r\n\x1b[33m— session ended: ${m.reason ?? "closed"} —\x1b[0m`);
        if (m.reason && /idle|maximum|terminated|exited|limit/.test(m.reason)) fatal = true;
      }
    };
    ws.onclose = () => {
      if (wsRef.current !== ws) return;
      wsRef.current = null;
      if (manualClose.current || fatal || !gotReady || retries.current >= MAX_AUTO_RETRIES) {
        cb.current.onState("disconnected");
        return;
      }
      retries.current++;
      cb.current.onState("reconnecting");
      retryTimer.current = setTimeout(() => void connect(true), 1000 * 2 ** (retries.current - 1));
    };
  }, [serverId, fit]);

  const disconnect = useCallback(() => {
    manualClose.current = true;
    if (retryTimer.current) clearTimeout(retryTimer.current);
    wsRef.current?.close(1000, "closed by user");
    if (!wsRef.current) cb.current.onState("disconnected");
  }, []);

  useImperativeHandle(ref, () => ({
    disconnect,
    reconnect() { disconnect(); wsRef.current = null; retries.current = 0; void connect(false); },
    clear() { termRef.current?.clear(); },
    send(data) { const ws = wsRef.current; if (ws?.readyState === WebSocket.OPEN) ws.send(encoder.current.encode(data)); termRef.current?.focus(); },
    focus() { termRef.current?.focus(); },
    fit,
    copySelection,
    copyVisible,
    pasteFromClipboard,
    selectAll,
    clearSelection,
    hasSelection() { return !!termRef.current?.hasSelection(); },
    getText(scope:TextScope = "all") { return termRef.current ? readTerminalText(termRef.current, scope) : ""; },
  }), [disconnect, connect, fit, copySelection, copyVisible, pasteFromClipboard, selectAll, clearSelection]);

  // Close context menu when tapping/clicking outside or pressing Escape.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e:PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e:KeyboardEvent) => { if (e.key === "Escape") { setMenu(null); if (!isCoarsePointer()) termRef.current?.focus(); } };
    const onBlur = () => setMenu(null);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [menu]);

  // Mount xterm once (client only).
  useEffect(() => {
    let disposed = false;
    let ro: ResizeObserver | null = null;
    (async () => {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import("@xterm/xterm"), import("@xterm/addon-fit"), import("@xterm/addon-web-links"),
      ]);
      if (disposed || !hostRef.current) return;
      const t = new Terminal({
        cursorBlink: true, fontSize, scrollback: 5000, convertEol: false,
        fontFamily: "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace",
        theme: TERMINAL_THEMES[theme].xterm, allowProposedApi: false,
        macOptionClickForcesSelection: true, rightClickSelectsWord: false,
      });
      const f = new FitAddon();
      t.loadAddon(f);
      t.loadAddon(new WebLinksAddon());
      t.open(hostRef.current);
      termRef.current = t; fitRef.current = f;
      try { f.fit(); } catch { /* hidden */ }

      t.attachCustomKeyEventHandler((e) => {
        if (e.type !== "keydown") return true;
        const key = e.key.toLowerCase();

        // Ctrl+Shift+C always copies selection (never sends SIGINT).
        if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && key === "c") {
          e.preventDefault();
          void copySelection();
          return false;
        }
        // Ctrl+C copies when text is selected; otherwise sends SIGINT (^C).
        if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && key === "c" && t.hasSelection()) {
          e.preventDefault();
          void copySelection();
          return false;
        }
        // Cmd+C copies when text is selected.
        if (e.metaKey && !e.ctrlKey && !e.altKey && key === "c" && t.hasSelection()) {
          e.preventDefault();
          void copySelection();
          return false;
        }
        // Ctrl+Insert copies when text is selected.
        if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.key === "Insert" && t.hasSelection()) {
          e.preventDefault();
          void copySelection();
          return false;
        }
        // Ctrl+Shift+V pastes via Clipboard API.
        if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && key === "v") {
          e.preventDefault();
          void pasteFromClipboard();
          return false;
        }
        // Ctrl+V / Cmd+V / Shift+Insert let browser native paste event handle pasting.
        if ((e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && key === "v")
          || (e.metaKey && !e.ctrlKey && !e.altKey && key === "v")
          || (!e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.key === "Insert")) {
          return false;
        }
        return true;
      });

      t.onSelectionChange(() => {
        syncSelection();
      });
      t.onData((d) => { const ws = wsRef.current; if (ws?.readyState === WebSocket.OPEN) ws.send(encoder.current.encode(d)); });
      t.onBinary((d) => {
        const ws = wsRef.current; if (ws?.readyState !== WebSocket.OPEN) return;
        const b = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) b[i] = d.charCodeAt(i) & 0xff; ws.send(b);
      });
      t.onResize(() => sendResize());
      ro = new ResizeObserver(() => { try { f.fit(); } catch { /* hidden */ } });
      ro.observe(hostRef.current);
      void connect(false);
    })();
    return () => {
      disposed = true;
      ro?.disconnect();
      manualClose.current = true;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      wsRef.current?.close(1000, "tab closed");
      wsRef.current = null;
      termRef.current?.dispose();
      termRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (termRef.current) { termRef.current.options.fontSize = fontSize; fit(); } }, [fontSize, fit]);
  useEffect(() => { if (termRef.current) termRef.current.options.theme = TERMINAL_THEMES[theme].xterm; }, [theme]);
  useEffect(() => { if (active) requestAnimationFrame(() => { fit(); termRef.current?.focus(); }); }, [active, fit]);

  const handleContextMenu = (e:React.MouseEvent<HTMLDivElement>) => {
    if (e.shiftKey || !wrapRef.current) return;
    e.preventDefault();
    const rect = wrapRef.current.getBoundingClientRect();
    const x = Math.max(8, Math.min(e.clientX - rect.left, Math.max(8, rect.width - 224)));
    const y = Math.max(8, Math.min(e.clientY - rect.top, Math.max(8, rect.height - 260)));
    setMenu({ x, y, hasSel: !!termRef.current?.hasSelection() });
  };

  return (
    <div
      ref={wrapRef}
      className="xterm-pane-wrap"
      style={{ display: active ? "block" : "none", background: TERMINAL_THEMES[theme].xterm.background }}
      onContextMenu={handleContextMenu}
    >
      <div
        ref={hostRef}
        className="xterm-host"
        aria-label="Terminal"
      />
      {hasSel && !menu && (
        <div className="term-sel-bar" role="region" aria-label="Selection actions">
          <button
            type="button"
            className="btn touch"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void copySelection()}
          >
            {selCopied ? <Check size={14} /> : <Copy size={14} />}
            <span>{selCopied ? "Copied" : "Copy"}</span>
          </button>
          <button
            type="button"
            className="btn secondary touch"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => cb.current.onOpenCopyModal?.("all")}
          >
            <TextSelect size={14} />
            <span>Select text</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Clear selection"
            title="Clear selection"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clearSelection}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {menu && (
        <div
          ref={menuRef}
          className="term-context-menu"
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            role="menuitem"
            className={`term-context-item${menu.hasSel ? " primary" : ""}`}
            disabled={!menu.hasSel}
            onClick={() => { setMenu(null); void copySelection(); }}
          >
            <span>Copy</span>
            <span className="muted">Ctrl+C</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="term-context-item"
            onClick={() => { setMenu(null); void copyVisible(); }}
          >
            <span>Copy Visible Screen</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="term-context-item"
            onClick={() => { setMenu(null); cb.current.onOpenCopyModal?.("all"); }}
          >
            <span>Select &amp; Copy Text…</span>
          </button>
          <div className="term-context-sep" />
          <button
            type="button"
            role="menuitem"
            className="term-context-item"
            onClick={() => { setMenu(null); void pasteFromClipboard(); }}
          >
            <span>Paste</span>
            <span className="muted">Ctrl+Shift+V</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="term-context-item"
            onClick={() => selectAll()}
          >
            <span>Select All</span>
          </button>
          {menu.hasSel && (
            <button
              type="button"
              role="menuitem"
              className="term-context-item"
              onClick={() => { setMenu(null); clearSelection(); }}
            >
              <span>Clear Selection</span>
            </button>
          )}
          <div className="term-context-sep" />
          <button
            type="button"
            role="menuitem"
            className="term-context-item"
            onClick={() => { setMenu(null); termRef.current?.clear(); if (!isCoarsePointer()) termRef.current?.focus(); }}
          >
            <span>Clear Scrollback</span>
          </button>
        </div>
      )}
    </div>
  );
});
