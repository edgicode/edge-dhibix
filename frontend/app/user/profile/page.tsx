"use client";

import Link from "next/link";
import { Shell } from "../../../components/shell";
import { useAuth } from "../../../components/auth-guard";
import {
  User as UserIcon,
  Shield,
  KeyRound,
  LogOut,
  Settings,
  CheckCircle,
  Server,
  Terminal,
} from "lucide-react";

export default function UserProfilePage() {
  const { user, logout } = useAuth();

  const initials = user
    ? `${user.given_name?.[0] || ""}${user.surname?.[0] || ""}`.toUpperCase() || user.username.slice(0, 2).toUpperCase()
    : "AD";

  const fullName = user ? `${user.given_name || ""} ${user.surname || ""}`.trim() || user.username : "Administrator";

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              Administrator Profile
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Operator credentials, privilege scopes, and active system identity.
            </p>
          </div>
          <div className="page-header-actions">
            <Link className="btn secondary" href="/user/settings">
              <Settings size={14} style={{ marginRight: 6 }} /> User Settings
            </Link>
            <Link className="btn" href="/auth/change-password">
              <KeyRound size={14} style={{ marginRight: 6 }} /> Change Password
            </Link>
          </div>
        </div>

        {/* Profile Card Hero */}
        <section className="card" style={{ marginTop: 20 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 20,
              flexWrap: "wrap",
            }}
          >
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: "50%",
                background: "#1e3963",
                color: "#9eccff",
                fontSize: 24,
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: "2px solid #3d68a8",
                flexShrink: 0,
              }}
            >
              {initials}
            </div>

            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontSize: 20, color: "#fff" }}>{fullName}</h2>
                <span
                  className="pill"
                  style={{
                    background: user?.role === "super_admin" ? "#241838" : "#122a3c",
                    color: user?.role === "super_admin" ? "#d0b0ff" : "#79c0ff",
                    border: `1px solid ${user?.role === "super_admin" ? "#4f3478" : "#214a6e"}`,
                    fontSize: 11,
                  }}
                >
                  {user?.role === "super_admin" ? "Super Admin" : "Admin"}
                </span>
              </div>
              <div style={{ color: "var(--muted)", fontSize: 13, marginTop: 4 }}>
                @{user?.username} • <span style={{ color: "var(--text)" }}>{user?.email}</span>
              </div>
            </div>

            <div>
              <button
                type="button"
                className="btn secondary"
                onClick={() => logout()}
                style={{ color: "#ff6e7f", borderColor: "#551f26" }}
              >
                <LogOut size={14} style={{ marginRight: 6 }} /> Sign Out
              </button>
            </div>
          </div>
        </section>

        {/* Identity & Scope Details */}
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 20, marginTop: 20 }}>
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <UserIcon size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Identity & Details</h2>
            </div>

            <dl className="kv">
              <dt>User ID</dt>
              <dd className="mono wrap-anywhere" style={{ fontSize: 12 }}>
                {user?.id || "usr_root_edgicode"}
              </dd>

              <dt>Given Name</dt>
              <dd>{user?.given_name || "—"}</dd>

              <dt>Surname</dt>
              <dd>{user?.surname || "—"}</dd>

              <dt>Username</dt>
              <dd className="mono">@{user?.username}</dd>

              <dt>Work Email</dt>
              <dd className="wrap-anywhere">{user?.email}</dd>

              <dt>Status</dt>
              <dd style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <CheckCircle size={14} style={{ color: "#72e4b0" }} />
                <span style={{ color: "#72e4b0" }}>Active & Authorized</span>
              </dd>
            </dl>
          </section>

          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Shield size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Permissions & Authority</h2>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <Server size={16} style={{ color: "var(--accent)", marginTop: 2 }} />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Infrastructure Management</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Full authority to enroll agents, inspect telemetry, configure networks, and trigger backups.
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <Terminal size={16} style={{ color: "var(--accent)", marginTop: 2 }} />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Interactive Shell & PTY Broker</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Authorized for audited break-glass SSH sessions and terminal interactions.
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <KeyRound size={16} style={{ color: "var(--accent)", marginTop: 2 }} />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Enrollment Token Generation</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Authorized to mint and revoke ephemeral enrollment tokens for server agents.
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>
    </Shell>
  );
}
