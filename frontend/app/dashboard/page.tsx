"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Shell } from "../../components/shell";
import { api, Server, statusInfo } from "../../lib/api";
import { RefreshCw, Plus, AlertCircle } from "lucide-react";

export default function Dashboard() {
  const [servers, setServers] = useState<Server[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadServers = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<Server[]>("/servers");
      setServers(data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "API unavailable");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServers();
  }, []);

  const online = servers.filter((s) => s.status === "online").length;

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              Infrastructure overview
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Monitor and manage your registered servers.
            </p>
          </div>
          <div className="page-header-actions" style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button
              type="button"
              className="btn secondary touch"
              onClick={loadServers}
              disabled={loading}
              title="Refresh server inventory"
            >
              <RefreshCw size={14} className={loading ? "spin" : ""} style={{ marginRight: 6 }} />
              Refresh
            </button>
            <Link className="btn" href="/servers/new">
              <Plus size={15} style={{ marginRight: 6 }} /> Add server
            </Link>
          </div>
        </div>

        <section className="grid" style={{ marginTop: 24 }}>
          {[
            ["Total servers", servers.length],
            ["Online", online],
            ["Offline / pending", servers.length - online],
            ["Agent coverage", `${servers.filter((s) => s.last_seen).length}/${servers.length}`],
          ].map(([k, v]) => (
            <div className="card" key={String(k)}>
              <div className="muted" style={{ fontSize: 12 }}>
                {k}
              </div>
              <div className="metric">{loading && servers.length === 0 ? "..." : v}</div>
            </div>
          ))}
        </section>

        <section className="card" style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Your servers</h2>
          {error ? (
            <div style={{ padding: "12px 0" }}>
              <div
                className="auth-banner error"
                style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}
              >
                <AlertCircle size={16} />
                <span>Could not load server inventory: {error}. Check the API URL and database.</span>
              </div>
              <button
                type="button"
                className="btn secondary touch"
                onClick={loadServers}
                disabled={loading}
              >
                <RefreshCw size={14} style={{ marginRight: 6 }} /> Try Again
              </button>
            </div>
          ) : loading && servers.length === 0 ? (
            <p className="muted">Loading server inventory...</p>
          ) : (
            <div className="table-wrap">
              <table className="table table-stack">
                <thead>
                  <tr>
                    <th>Server</th>
                    <th>ID</th>
                    <th>Type</th>
                    <th>Host</th>
                    <th>OS</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {servers.map((s) => (
                    <tr key={s.id}>
                      <td data-label="Server">
                        <strong className="wrap-anywhere">{s.name}</strong>
                      </td>
                      <td data-label="ID">
                        <span className="mono wrap-anywhere" style={{ fontSize: 12 }}>
                          {s.id}
                        </span>
                      </td>
                      <td data-label="Type">{s.kind}</td>
                      <td data-label="Host" className="wrap-anywhere">
                        {s.host}
                      </td>
                      <td data-label="OS">{s.os || "—"}</td>
                      <td data-label="Status">
                        <span
                          style={{
                            color: s.status === "online" ? "#78e0b0" : s.status === "stale" ? "#f4c27b" : s.status === "offline" || s.status === "disconnected" ? "#f59aa3" : "#a9b4c2",
                            fontWeight: 500,
                            fontSize: 13,
                          }}
                        >
                          {statusInfo(s.status).label}
                        </span>
                        {s.in_maintenance && <span className="pill pill-warn" style={{ marginLeft: 8 }}>In maintenance</span>}
                      </td>
                      <td className="row-action">
                        <Link className="btn secondary touch" href={`/servers/${s.id}/overview`}>
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {servers.length === 0 && <p className="muted">No servers registered yet.</p>}
            </div>
          )}
        </section>
      </main>
    </Shell>
  );
}
