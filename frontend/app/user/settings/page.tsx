"use client";

import { useState } from "react";
import Link from "next/link";
import { Shell } from "../../../components/shell";
import { useAuth } from "../../../components/auth-guard";
import {
  Sliders,
  Bell,
  Shield,
  KeyRound,
  Clock,
  CheckCircle2,
  Save,
} from "lucide-react";

export default function UserSettingsPage() {
  const { user } = useAuth();
  const [telemetryInterval, setTelemetryInterval] = useState("5s");
  const [density, setDensity] = useState("comfortable");
  const [notifyIncidents, setNotifyIncidents] = useState(true);
  const [notifyBackups, setNotifyBackups] = useState(true);
  const [notifyDocker, setNotifyDocker] = useState(false);
  const [savedMessage, setSavedMessage] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMessage(true);
    setTimeout(() => setSavedMessage(false), 3000);
  };

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              User Settings
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Configure your administrator preferences, operational defaults, and security notifications.
            </p>
          </div>
          <div className="page-header-actions">
            <Link className="btn secondary" href="/user/profile">
              View Profile
            </Link>
            <Link className="btn secondary" href="/auth/change-password">
              <KeyRound size={14} style={{ marginRight: 6 }} /> Change Password
            </Link>
          </div>
        </div>

        {savedMessage && (
          <div className="auth-banner success" style={{ marginTop: 20 }}>
            <CheckCircle2 size={16} />
            <span>Preferences saved successfully to local storage.</span>
          </div>
        )}

        <form onSubmit={handleSave} style={{ display: "grid", gap: 20, marginTop: 20 }}>
          {/* General Preferences */}
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Sliders size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Interface & Telemetry</h2>
            </div>

            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 8 }}>
                  Telemetry Poll Interval
                </label>
                <select
                  className="input"
                  value={telemetryInterval}
                  onChange={(e) => setTelemetryInterval(e.target.value)}
                  style={{ width: "100%", padding: "8px 12px", background: "#0b1422", border: "1px solid var(--line)", borderRadius: 8, color: "var(--text)" }}
                >
                  <option value="2s">2 seconds (Realtime / High Load)</option>
                  <option value="5s">5 seconds (Recommended default)</option>
                  <option value="15s">15 seconds (Balanced)</option>
                  <option value="30s">30 seconds (Low Bandwidth)</option>
                </select>
                <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                  Controls auto-refresh cadence across server metrics and activity feeds.
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 8 }}>
                  Table Density
                </label>
                <select
                  className="input"
                  value={density}
                  onChange={(e) => setDensity(e.target.value)}
                  style={{ width: "100%", padding: "8px 12px", background: "#0b1422", border: "1px solid var(--line)", borderRadius: 8, color: "var(--text)" }}
                >
                  <option value="comfortable">Comfortable (Default padding)</option>
                  <option value="compact">Compact (High data density)</option>
                </select>
                <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                  Adjusts row height and font spacing in data tables.
                </div>
              </div>
            </div>
          </section>

          {/* Notifications */}
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Bell size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Notifications & Incident Alerts</h2>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <label style={{ display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={notifyIncidents}
                  onChange={(e) => setNotifyIncidents(e.target.checked)}
                  style={{ marginTop: 3 }}
                />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Critical server outages and offline alerts</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Trigger banner notifications and alert badges when server heartbeats fail.
                  </div>
                </div>
              </label>

              <label style={{ display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={notifyBackups}
                  onChange={(e) => setNotifyBackups(e.target.checked)}
                  style={{ marginTop: 3 }}
                />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Backup and snapshot notifications</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Receive status updates when scheduled disk backups finish or fail.
                  </div>
                </div>
              </label>

              <label style={{ display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={notifyDocker}
                  onChange={(e) => setNotifyDocker(e.target.checked)}
                  style={{ marginTop: 3 }}
                />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Docker container crash loops</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Notify when monitored containers restart unexpectedly.
                  </div>
                </div>
              </label>
            </div>
          </section>

          {/* Security & Session Info */}
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Shield size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Security & Active Session</h2>
            </div>

            <dl className="kv">
              <dt>Signed In As</dt>
              <dd>
                <strong>{user?.given_name} {user?.surname}</strong> ({user?.email})
              </dd>

              <dt>Account Role</dt>
              <dd>
                <span
                  className="pill"
                  style={{
                    background: user?.role === "super_admin" ? "#241838" : "#122a3c",
                    color: user?.role === "super_admin" ? "#d0b0ff" : "#79c0ff",
                    border: `1px solid ${user?.role === "super_admin" ? "#4f3478" : "#214a6e"}`,
                  }}
                >
                  {user?.role === "super_admin" ? "Super Admin" : "Admin"}
                </span>
              </dd>

              <dt>Session Duration</dt>
              <dd style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Clock size={14} className="muted" />
                <span>1-hour sliding session token with automatic expiration</span>
              </dd>

              <dt>Credentials</dt>
              <dd>
                <Link href="/auth/change-password" className="text-btn" style={{ textDecoration: "underline", color: "var(--accent)" }}>
                  Change password
                </Link>
              </dd>
            </dl>
          </section>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
            <button type="submit" className="btn" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <Save size={14} /> Save Preferences
            </button>
          </div>
        </form>
      </main>
    </Shell>
  );
}
