"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Shell } from "../../../components/shell";
import { API_URL } from "../../../lib/api";

export default function NewServer() {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("mail");
  const [host, setHost] = useState("");
  const [os, setOS] = useState("Ubuntu");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`${API_URL}/api/v1/servers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, kind, host, os }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Unable to create server");
      router.push(`/servers/${data.id}/settings/server`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <main className="content" style={{ maxWidth: 720 }}>
        <h1 style={{ fontSize: 26 }}>Add server</h1>
        <p className="muted">Register server details before enrolling its agent.</p>
        <form className="card" onSubmit={submit} style={{ display: "grid", gap: 15, marginTop: 20 }}>
          <label>
            Server name
            <input
              className="input"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Mail Server 1"
            />
          </label>
          <label>
            Server type
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="mail">Mail server</option>
              <option value="storage">Storage server</option>
              <option value="api">API server</option>
              <option value="database">Database server</option>
              <option value="application">Application server</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            IP address / hostname
            <input
              className="input"
              required
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="203.0.113.10"
            />
          </label>
          <label>
            Operating system
            <input className="input" value={os} onChange={(e) => setOS(e.target.value)} />
          </label>
          {error && <p style={{ color: "#ff9696" }}>{error}</p>}
          <button className="btn" disabled={busy}>
            {busy ? "Creating…" : "Create server record"}
          </button>
        </form>
      </main>
    </Shell>
  );
}
