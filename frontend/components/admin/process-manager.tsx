"use client";

import React, { useMemo, useState } from "react";
import { ProcessInfo, ProcessSignal, formatBytes, processList, processSignal } from "../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, Modal, NoticeBanner, RefreshButton, SortHeader, fmtRuntime, useAgentData } from "./admin-ui";

type Key = "pid" | "name" | "user" | "cpu_percent" | "mem_percent" | "runtime_seconds";
const PAGE = 100;

export function ProcessManager({ serverId }: { serverId: string }) {
  const [auto, setAuto] = useState(true);
  const { data, loading, error, reload } = useAgentData(() => processList(serverId), [serverId], auto ? 10_000 : 0);
  const [q, setQ] = useState("");
  const [user, setUser] = useState("");
  const [sort, setSort] = useState<{ key: Key; desc: boolean }>({ key: "cpu_percent", desc: true });
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<ProcessInfo | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const users = useMemo(() => [...new Set((data?.processes ?? []).map((p) => p.user))].sort(), [data]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = (data?.processes ?? []).filter((p) =>
      (!user || p.user === user) && (!t || String(p.pid) === t || p.name.toLowerCase().includes(t) || p.command.toLowerCase().includes(t)));
    const dir = sort.desc ? -1 : 1;
    return list.sort((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }, [data, q, user, sort]);
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));

  const signal = (p: ProcessInfo, sig: ProcessSignal) => {
    const force = sig === "KILL";
    setConfirm({
      title: force ? `Force kill ${p.name}?` : sig === "TERM" ? `Stop ${p.name}?` : `Send ${sig} to ${p.name}?`,
      body: <>
        <p style={{ margin: 0 }}>PID <strong className="mono">{p.pid}</strong> owned by <strong>{p.user}</strong>.</p>
        <p className="muted" style={{ margin: "8px 0 0" }}>{force
          ? "SIGKILL ends the process immediately without letting it clean up. Unsaved data may be lost."
          : sig === "TERM" ? "SIGTERM asks the process to shut down gracefully." : `SIGNAL ${sig} will be delivered to the process.`}</p>
      </>,
      confirmLabel: force ? "Force kill" : sig === "TERM" ? "Terminate" : `Send ${sig}`,
      danger: sig === "KILL" || sig === "TERM",
      typeToConfirm: force ? String(p.pid) : undefined,
      run: async () => {
        const r = await processSignal(serverId, p.pid, sig);
        setDetail(null); reload();
        return `Sent ${r.signal} to ${r.name || p.name} (${r.pid})${r.exited ? " — process exited" : ""}`;
      },
    });
  };

  return (
    <div>
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      <ErrorBanner message={error} />
      <div className="admin-toolbar">
        <input className="input" placeholder="Search by name, command or PID" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} aria-label="Search processes" />
        <select className="input" value={user} onChange={(e) => { setUser(e.target.value); setPage(0); }} aria-label="Filter by user">
          <option value="">All users</option>{users.map((u) => <option key={u}>{u}</option>)}
        </select>
        <label className="fm-check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-refresh</label>
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      {data && <p className="muted" style={{ fontSize: 12, margin: "0 0 10px" }}>
        {rows.length} of {data.total} processes · collected {new Date(data.collected_at).toLocaleTimeString()}{data.truncated ? " · list truncated by the agent" : ""}
      </p>}
      <div className="card">
        {!data && loading ? <p className="muted" style={{ margin: 0 }}>Loading processes…</p> : shown.length === 0 ? <p className="muted" style={{ margin: 0 }}>No processes match.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr>
                <SortHeader k="pid" label="PID" sort={sort} setSort={setSort} />
                <SortHeader k="name" label="Name" sort={sort} setSort={setSort} />
                <SortHeader k="user" label="User" sort={sort} setSort={setSort} />
                <SortHeader k="cpu_percent" label="CPU" sort={sort} setSort={setSort} />
                <SortHeader k="mem_percent" label="Memory" sort={sort} setSort={setSort} />
                <SortHeader k="runtime_seconds" label="Runtime" sort={sort} setSort={setSort} />
                <th>Command</th><th></th>
              </tr></thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.pid} className="admin-row-click" onClick={() => setDetail(p)}>
                    <td data-label="PID" className="mono">{p.pid}</td>
                    <td data-label="Name"><strong className="wrap-anywhere">{p.name}</strong>{p.self && <span className="pill pill-idle" style={{ marginLeft: 6 }}>agent</span>}</td>
                    <td data-label="User">{p.user}</td>
                    <td data-label="CPU">{p.cpu_percent.toFixed(1)}%</td>
                    <td data-label="Memory">{p.mem_percent.toFixed(1)}%<div className="muted" style={{ fontSize: 11 }}>{formatBytes(p.rss_bytes)}</div></td>
                    <td data-label="Runtime">{fmtRuntime(p.runtime_seconds)}</td>
                    <td data-label="Command" className="mono wrap-anywhere" style={{ fontSize: 11, maxWidth: 380 }}>{p.command || `[${p.name}]`}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {!p.self && p.pid !== 1 && <button type="button" className="btn secondary" style={{ padding: "6px 10px", fontSize: 12 }} onClick={() => signal(p, "TERM")}>End</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && <div className="fm-pager" style={{ marginTop: 10 }}>
          <span className="muted">Page {page + 1} of {pages}</span>
          <button type="button" className="btn secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <button type="button" className="btn secondary" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </div>

      {detail && (
        <Modal title={`${detail.name} (PID ${detail.pid})`} onClose={() => setDetail(null)} wide actions={detail.self || detail.pid === 1 ? undefined : <>
          <button type="button" className="btn secondary" onClick={() => signal(detail, "HUP")}>Send HUP</button>
          <button type="button" className="btn secondary" onClick={() => signal(detail, "INT")}>Send INT</button>
          <button type="button" className="btn danger" onClick={() => signal(detail, "TERM")}>Terminate</button>
          <button type="button" className="btn danger" onClick={() => signal(detail, "KILL")}>Force kill</button>
        </>}>
          <dl className="admin-kv">
            <dt>PID / Parent</dt><dd className="mono">{detail.pid} / {detail.ppid}</dd>
            <dt>State</dt><dd>{detail.state}</dd>
            <dt>User</dt><dd>{detail.user} (uid {detail.uid})</dd>
            <dt>CPU</dt><dd>{detail.cpu_percent.toFixed(1)}%</dd>
            <dt>Memory</dt><dd>{formatBytes(detail.rss_bytes)} ({detail.mem_percent.toFixed(1)}%)</dd>
            <dt>Threads</dt><dd>{detail.threads}</dd>
            <dt>Started</dt><dd>{detail.started_at ? new Date(detail.started_at).toLocaleString() : "—"}</dd>
            <dt>Runtime</dt><dd>{fmtRuntime(detail.runtime_seconds)}</dd>
            <dt>Command</dt><dd className="mono" style={{ fontSize: 12 }}>{detail.command || "—"}</dd>
          </dl>
          <p className="muted" style={{ fontSize: 12, margin: 0 }}>Sensitive arguments (passwords, tokens, keys) are redacted by the agent.
            {(detail.self || detail.pid === 1) && " This process is protected and cannot be signalled."}</p>
        </Modal>
      )}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
    </div>
  );
}
