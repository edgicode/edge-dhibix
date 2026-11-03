"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Shell } from "../../components/shell";
import { api } from "../../lib/api";
import { Users as UsersIcon, ShieldAlert, ShieldCheck, KeyRound, RefreshCw, AlertCircle } from "lucide-react";

interface SystemUser {
  id: string;
  username: string;
  email: string;
  given_name: string;
  surname: string;
  role: string;
  must_change_password: boolean;
  created_at: string;
}

export default function UsersPage() {
  const [users, setUsers] = useState<SystemUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadUsers = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<SystemUser[]>("/users");
      setUsers(data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              Administrator Roster
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Manage authenticated administrators and system credentials.
            </p>
          </div>
          <div className="page-header-actions">
            <button
              type="button"
              className="btn secondary touch"
              onClick={loadUsers}
              disabled={loading}
              title="Refresh roster"
            >
              <RefreshCw size={14} className={loading ? "spin" : ""} /> Refresh
            </button>
            <Link className="btn" href="/auth/update-password">
              <KeyRound size={14} style={{ marginRight: 6 }} /> Update password
            </Link>
          </div>
        </div>

        {error && (
          <div className="auth-banner error" style={{ marginTop: 20 }}>
            <AlertCircle size={16} />
            <span>Could not fetch administrator roster: {error}</span>
          </div>
        )}

        <section className="card" style={{ marginTop: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
            <UsersIcon size={18} className="muted" />
            <h2 style={{ fontSize: 16, margin: 0 }}>System Administrators</h2>
          </div>

          <div className="table-wrap">
            <table className="table table-stack">
              <thead>
                <tr>
                  <th>Administrator</th>
                  <th>Username</th>
                  <th>Work Email</th>
                  <th>Role</th>
                  <th>Password Status</th>
                  <th>Provisioned</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td data-label="Administrator">
                      <strong>
                        {u.given_name} {u.surname}
                      </strong>
                      <div className="muted wrap-anywhere" style={{ fontSize: 11 }}>
                        {u.id}
                      </div>
                    </td>
                    <td data-label="Username">
                      <span className="mono">@{u.username}</span>
                    </td>
                    <td data-label="Work Email" className="wrap-anywhere">
                      {u.email}
                    </td>
                    <td data-label="Role">
                      <span
                        className="pill"
                        style={{
                          background: u.role === "super_admin" || u.username?.toLowerCase() === "mood810" ? "#241838" : "#122a3c",
                          color: u.role === "super_admin" || u.username?.toLowerCase() === "mood810" ? "#d0b0ff" : "#79c0ff",
                          border: `1px solid ${u.role === "super_admin" || u.username?.toLowerCase() === "mood810" ? "#4f3478" : "#214a6e"}`,
                        }}
                      >
                        {u.role === "super_admin" || u.username?.toLowerCase() === "mood810" ? "Super Admin" : u.role}
                      </span>
                    </td>
                    <td data-label="Password Status">
                      {u.must_change_password ? (
                        <span
                          className="pill"
                          style={{ background: "#3b2210", color: "#f8a855", border: "1px solid #6b3e18" }}
                          title="Account must change password upon next sign-in"
                        >
                          <ShieldAlert size={12} style={{ display: "inline", marginRight: 4 }} />
                          Temporary password
                        </span>
                      ) : (
                        <span
                          className="pill"
                          style={{ background: "#102f23", color: "#6fe0aa", border: "1px solid #1c523d" }}
                        >
                          <ShieldCheck size={12} style={{ display: "inline", marginRight: 4 }} />
                          Active permanent
                        </span>
                      )}
                    </td>
                    <td data-label="Provisioned" className="muted" style={{ fontSize: 12 }}>
                      {new Date(u.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
                {users.length === 0 && !loading && !error && (
                  <tr>
                    <td colSpan={6} className="muted" style={{ textAlign: "center", padding: 24 }}>
                      No administrators recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </Shell>
  );
}
