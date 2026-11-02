"use client";

import Link from "next/link";
import { Shell } from "../../../components/shell";
import { Shield, KeyRound } from "lucide-react";

export default function UserSettingsPage() {
  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              User Settings
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Manage your administrator credentials and account security.
            </p>
          </div>
        </div>

        <div style={{ marginTop: 20 }}>
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Shield size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Security</h2>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 16,
                padding: "8px 0",
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: 14, color: "#fff" }}>Password</div>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                  Update your administrator account password and credentials.
                </div>
              </div>
              <Link
                href="/auth/change-password"
                className="btn"
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <KeyRound size={14} /> Change Password
              </Link>
            </div>
          </section>
        </div>
      </main>
    </Shell>
  );
}
