"use client";

import { Shell } from "../../../../../components/shell";
import { useAuth } from "../../../../../components/auth-guard";
import { ACCOUNTS_URL_PUBLIC } from "../../../../../lib/tab-path";
import { CheckCircle, ExternalLink, User as UserIcon, XCircle } from "lucide-react";

export default function UserProfilePage() {
  const { user, currentAccount, slotIndex } = useAuth();

  const displayName = user
    ? user.display_name || `${user.given_name || ""} ${user.surname || ""}`.trim() || user.username
    : currentAccount?.display_name || currentAccount?.username || "Administrator";
  const initials = user
    ? `${user.given_name?.[0] || ""}${user.surname?.[0] || ""}`.toUpperCase() ||
      displayName.slice(0, 2).toUpperCase()
    : "ED";

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              Administrator Profile
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Edgicode Central identity and active Edge Dhibix role.
            </p>
          </div>
          <div className="page-header-actions">
            <a
              href={`${ACCOUNTS_URL_PUBLIC}/u/${slotIndex}/personal-info`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn secondary"
              style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}
            >
              Manage Edgicode Account <ExternalLink size={13} />
            </a>
          </div>
        </div>

        <section className="card" style={{ marginTop: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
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
                <h2 style={{ margin: 0, fontSize: 20, color: "#ffffff" }}>{displayName}</h2>
                <span
                  className="pill"
                  style={{
                    background: user?.role === "super_admin" ? "#241838" : "#1c1c1c",
                    color: user?.role === "super_admin" ? "#d0b0ff" : "#79c0ff",
                    border: `1px solid ${user?.role === "super_admin" ? "#4f3478" : "#214a6e"}`,
                    fontSize: 11,
                  }}
                >
                  {user?.role === "super_admin" ? "Super Admin" : user?.role || "Admin"}
                </span>
              </div>
              <div style={{ color: "var(--muted)", fontSize: 13, marginTop: 4 }}>
                @{user?.username} • <span style={{ color: "var(--text)" }}>{user?.email}</span>
              </div>
            </div>
          </div>
        </section>

        <div style={{ marginTop: 20 }}>
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <UserIcon size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Identity & Details</h2>
            </div>
            <dl className="kv">
              <dt>Dhibix User ID</dt>
              <dd className="mono wrap-anywhere" style={{ fontSize: 12 }}>
                {user?.id || "—"}
              </dd>
              <dt>Edgicode Central ID</dt>
              <dd className="mono wrap-anywhere" style={{ fontSize: 12 }}>
                {user?.central_user_id || currentAccount?.user_id || "—"}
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
                {user?.active !== false ? (
                  <>
                    <CheckCircle size={14} style={{ color: "#72e4b0" }} />
                    <span style={{ color: "#72e4b0" }}>Active & Authorized</span>
                  </>
                ) : (
                  <>
                    <XCircle size={14} style={{ color: "#ff7b89" }} />
                    <span style={{ color: "#ff7b89" }}>Disabled</span>
                  </>
                )}
              </dd>
            </dl>
          </section>
        </div>
      </main>
    </Shell>
  );
}
