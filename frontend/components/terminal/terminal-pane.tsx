"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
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
};

const MAX_AUTO_RETRIES = 3;

/**
 * One xterm instance bridged to the API's SSH PTY WebSocket.
 * xterm touches window/canvas, so it is imported dynamically after mount.
 */
export const TerminalPane = forwardRef<TerminalPaneHandle, Props>(function TerminalPane(
  { serverId, active, fontSize, theme, onState, onReady, onError }, ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const manualClose = useRef(false);
  const retries = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cb = useRef({ onState, onReady, onError });
  cb.current = { onState, onReady, onError };
  const encoder = useRef(new TextEncoder());

  const sendResize = useCallback(() => {
    const t = termRef.current, ws = wsRef.current;
    if (t && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type:"resize", cols:t.cols, rows:t.rows }));
  }, []);

  const fit = useCallback(() => {
    try { fitRef.current?.fit(); } catch { /* not visible yet */ }
    sendResize();
  }, [sendResize]);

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
  }), [disconnect, connect, fit]);

  // Mount xterm once (client only).
  useEffect(() => {
    let disposed = false;
    let ro: ResizeObserver | null = null;
    (async () => {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import("@xterm/xterm"), import("@xterm/addon-fit"), import("@xterm/addon-web-links"),
      ]);
      await import("@xterm/xterm/css/xterm.css");
      if (disposed || !hostRef.current) return;
      const t = new Terminal({
        cursorBlink: true, fontSize, scrollback: 5000, convertEol: false,
        fontFamily: "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace",
        theme: TERMINAL_THEMES[theme].xterm, allowProposedApi: false,
      });
      const f = new FitAddon();
      t.loadAddon(f);
      t.loadAddon(new WebLinksAddon());
      t.open(hostRef.current);
      termRef.current = t; fitRef.current = f;
      try { f.fit(); } catch { /* hidden */ }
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

  return (
    <div
      ref={hostRef}
      className="xterm-host"
      style={{ display: active ? "block" : "none", background: TERMINAL_THEMES[theme].xterm.background }}
      aria-label="Terminal"
    />
  );
});
