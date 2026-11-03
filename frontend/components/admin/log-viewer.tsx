"use client";

import React, { useState } from "react";
import { LogPriority, LogQuery, formatBytes, logQuery, logSources } from "../../lib/api";
import { ErrorBanner, LogView, errMsg, useAgentData } from "./admin-ui";

const PRIORITIES: LogPriority[] = ["emerg", "alert", "crit", "err", "warning", "notice", "info", "debug"];

export function LogViewer({ serverId }: { serverId: string }) {
  const sources = useAgentData(() => logSources(serverId), [serverId]);
  const [source, setSource] = useState<"journal" | "file">("journal");
  const [unit, setUnit] = useState("");
  const [path, setPath] = useState("");
  const [lines, setLines] = useState(200);
  const [grep, setGrep] = useState("");
  const [priority, setPriority] = useState<LogPriority | "">("");
  const [since, setSince] = useState(0);
  const [out, setOut] = useState<{ lines: string[]; truncated: boolean; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const journal = sources.data?.journal ?? false;
  const effSource = journal ? source : "file";

  const run = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (effSource === "file" && !path) { setError("Choose a log file."); return; }
    setBusy(true); setError(null);
    const q: LogQuery = effSource === "journal"
      ? { source: "journal", unit: unit.trim() || undefined, lines, grep: grep.trim() || undefined, priority: priority || undefined, since_hours: since || undefined }
      : { source: "file", path, lines, grep: grep.trim() || undefined };
    try {
      const r = await logQuery(serverId, q);
      setOut({ lines: r.lines, truncated: r.truncated, label: effSource === "journal" ? (unit.trim() || "journal") : path.split("/").pop() || "log" });
    } catch (err) { setError(errMsg(err)); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <ErrorBanner message={sources.error} />
      <form className="card fm-form" onSubmit={run} style={{ marginBottom: 14 }}>
        <div className="admin-toolbar" style={{ margin: 0 }}>
          <select className="input" value={effSource} onChange={(e) => setSource(e.target.value as "journal" | "file")} aria-label="Log source">
            {journal && <option value="journal">System journal</option>}
            <option value="file">Log file (/var/log)</option>
          </select>
          {effSource === "journal" ? <>
            <input className="input mono" placeholder="Unit (optional), e.g. nginx.service" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unit" />
            <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as LogPriority | "")} aria-label="Minimum priority">
              <option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p} and above</option>)}
            </select>
            <select className="input" value={since} onChange={(e) => setSince(Number(e.target.value))} aria-label="Time window">
              <option value={0}>Any time</option><option value={1}>Last hour</option><option value={6}>Last 6 hours</option><option value={24}>Last 24 hours</option><option value={168}>Last 7 days</option>
            </select>
          </> : (
            <select className="input" style={{ flex: "1 1 260px" }} value={path} onChange={(e) => setPath(e.target.value)} aria-label="Log file">
              <option value="">{sources.loading ? "Loading files…" : "Choose a file"}</option>
              {(sources.data?.files ?? []).map((f) => <option key={f.path} value={f.path}>{f.path} ({formatBytes(f.size)})</option>)}
            </select>
          )}
        </div>
        <div className="admin-toolbar" style={{ margin: 0 }}>
          <input className="input" placeholder="Filter text (optional)" maxLength={200} value={grep} onChange={(e) => setGrep(e.target.value)} aria-label="Filter text" />
          <select className="input" value={lines} onChange={(e) => setLines(Number(e.target.value))} aria-label="Lines">
            {[100, 200, 500, 1000, 2000].map((n) => <option key={n} value={n}>Last {n} lines</option>)}
          </select>
          <button type="submit" className="btn touch" disabled={busy}>{busy ? "Loading…" : "Show logs"}</button>
        </div>
        {sources.data && !journal && <p className="muted" style={{ fontSize: 12 }}>journalctl is not available on this server; only /var/log files can be read.</p>}
      </form>
      <ErrorBanner message={error} />
      {out && <div className="card">
        <LogView lines={out.lines} filename={`${out.label}.log`} emptyText="No matching log lines." />
        {out.truncated && <p className="fm-hint" style={{ marginTop: 8 }}>Output was truncated to fit the agent result limit. Narrow the filter or reduce lines.</p>}
      </div>}
    </div>
  );
}
