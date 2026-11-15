"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import { issueTerminalTicket, terminalWsUrl } from "../../lib/api";
import { TERMINAL_THEMES, type TerminalThemeName } from "./themes";

export type ConnState = "connecting" | "connected" | "reconnecting" | "disconnected";
export type ReadyInfo = { session_id:string; user:string; host:string; port:number };

export type TerminalPaneHandle = {
  disconnect():void;
  reconnect():void;
  clear():void;
  send(data:string):void;
  focus():void;
  fit():void;
  copySelection():Promise<boolean>;
  pasteFromClipboard():Promise<boolean>;
  selectAll():void;
  hasSelection():boolean;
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
};

const MAX_AUTO_RETRIES = 3;

async function writeClipboardText(text:string):Promise<boolean> {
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
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "-9999px";
  ta.style.left = "-9999px";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(ta);
  }
  return ok;
}

/**
 * One xterm instance bridged to the API's SSH PTY WebSocket.
 * xterm touches window/canvas, so it is imported dynamically after mount.
 */
export const TerminalPane = forwardRef<TerminalPaneHandle, Props>(function TerminalPane(
  { serverId, active, fontSize, theme, onState, onReady, onError, onSelectionChange, onCopied }, ref,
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
  const cb = useRef({ onState, onReady, onError, onSelectionChange, onCopied });
  cb.current = { onState, onReady, onError, onSelectionChange, onCopied };
  const encoder = useRef(new TextEncoder());
  const [menu, setMenu] = useState<null | { x:number; y:number; hasSel:boolean }>(null);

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
    t.focus();
    if (ok) cb.current.onCopied?.();
    return ok;
  }, []);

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
    pasteFromClipboard,
    selectAll() { termRef.current?.selectAll(); termRef.current?.focus(); },
    hasSelection() { return !!termRef.current?.hasSelection(); },
  }), [disconnect, connect, fit, copySelection, pasteFromClipboard]);

  // Close context menu when clicking outside or pressing Escape.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e:MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e:KeyboardEvent) => { if (e.key === "Escape") { setMenu(null); termRef.current?.focus(); } };
    const onBlur = () => setMenu(null);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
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
        cb.current.onSelectionChange?.(t.hasSelection());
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
    const x = Math.max(8, Math.min(e.clientX - rect.left, Math.max(8, rect.width - 196)));
    const y = Math.max(8, Math.min(e.clientY - rect.top, Math.max(8, rect.height - 176)));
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
            className="term-context-item"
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
            onClick={() => { setMenu(null); void pasteFromClipboard(); }}
          >
            <span>Paste</span>
            <span className="muted">Ctrl+Shift+V</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="term-context-item"
            onClick={() => { setMenu(null); termRef.current?.selectAll(); termRef.current?.focus(); }}
          >
            <span>Select All</span>
          </button>
          <div className="term-context-sep" />
          <button
            type="button"
            role="menuitem"
            className="term-context-item"
            onClick={() => { setMenu(null); termRef.current?.clear(); termRef.current?.focus(); }}
          >
            <span>Clear Scrollback</span>
          </button>
        </div>
      )}
    </div>
  );
});
