"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Shell } from "../../../components/shell";
import { Shield, KeyRound, Fingerprint, Smartphone, CheckCircle, ArrowRight } from "lucide-react";
import { getStoredPasskeys } from "../../../lib/webauthn";

export default function UserSettingsPage() {
  const [passkeyCount, setPasskeyCount] = useState<number>(0);
  const [totpEnabled, setTotpEnabled] = useState<boolean>(false);

  useEffect(() => {
    // Check real passkeys in storage
    const passkeys = getStoredPasskeys();
    setPasskeyCount(passkeys.length);

    // Check real TOTP in storage
    const totpRaw = localStorage.getItem("server_admin_totp");
    if (totpRaw) {
      try {
        const parsed = JSON.parse(totpRaw);
        if (parsed && parsed.enabled) {
          setTotpEnabled(true);
        }
      } catch {
        // Ignore parsing error
      }
    }
  }, []);

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              User Settings
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Manage your administrator credentials, multi-factor authentication, and security keys.
            </p>
          </div>
        </div>

        <div style={{ marginTop: 20 }}>
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Shield size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Security</h2>
            </div>

            <div style={{ display: "flex", flexDirection: "column" }}>
              {/* Change Password */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 16,
                  padding: "16px 0",
                  borderBottom: "1px solid var(--line)",
                }}
              >
                <div style={{ minWidth: 220, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <KeyRound size={16} style={{ color: "var(--accent)" }} />
                    <div style={{ fontWeight: 600, fontSize: 14, color: "#fff" }}>Password</div>
                  </div>
                  <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                    Update your administrator account password and credentials.
                  </div>
                </div>
                <Link
                  href="/auth/change-password"
                  className="btn secondary"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, padding: "8px 14px" }}
                >
                  Change Password
                </Link>
              </div>

              {/* Passkey */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 16,
                  padding: "16px 0",
                  borderBottom: "1px solid var(--line)",
                }}
              >
                <div style={{ minWidth: 220, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Fingerprint size={16} style={{ color: "var(--accent)" }} />
                    <div style={{ fontWeight: 600, fontSize: 14, color: "#fff" }}>Passkey</div>
                    {passkeyCount > 0 ? (
                      <span
                        className="pill"
                        style={{
                          background: "#0e2b20",
                          color: "#72e4b0",
                          border: "1px solid #1a563d",
                          fontSize: 10,
                          padding: "2px 8px",
                        }}
                      >
                        <CheckCircle size={10} style={{ display: "inline", marginRight: 3 }} />
                        {passkeyCount} active
                      </span>
                    ) : (
                      <span
                        className="pill"
                        style={{
                          background: "#1c2534",
                          color: "var(--muted)",
                          border: "1px solid var(--line)",
                          fontSize: 10,
                          padding: "2px 8px",
                        }}
                      >
                        Not configured
                      </span>
                    )}
                  </div>
                  <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                    Sign in seamlessly using Touch ID, Face ID, Windows Hello, or a security key.
                  </div>
                </div>
                <Link
                  href="/user/settings/security/passkey-setup"
                  className={passkeyCount > 0 ? "btn secondary" : "btn"}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, padding: "8px 14px" }}
                >
                  <Fingerprint size={14} />
                  {passkeyCount > 0 ? "Manage Passkeys" : "Set Up Passkey"}
                </Link>
              </div>

              {/* Authenticator App */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 16,
                  padding: "16px 0",
                }}
              >
                <div style={{ minWidth: 220, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Smartphone size={16} style={{ color: "var(--accent)" }} />
                    <div style={{ fontWeight: 600, fontSize: 14, color: "#fff" }}>Authenticator app</div>
                    {totpEnabled ? (
                      <span
                        className="pill"
                        style={{
                          background: "#0e2b20",
                          color: "#72e4b0",
                          border: "1px solid #1a563d",
                          fontSize: 10,
                          padding: "2px 8px",
                        }}
                      >
                        <CheckCircle size={10} style={{ display: "inline", marginRight: 3 }} />
                        Active & Enforced
                      </span>
                    ) : (
                      <span
                        className="pill"
                        style={{
                          background: "#1c2534",
                          color: "var(--muted)",
                          border: "1px solid var(--line)",
                          fontSize: 10,
                          padding: "2px 8px",
                        }}
                      >
                        Not configured
                      </span>
                    )}
                  </div>
                  <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                    Generate verification codes with Google Authenticator, 1Password, or Authy.
                  </div>
                </div>
                <Link
                  href="/user/settings/security/totp-setup"
                  className={totpEnabled ? "btn secondary" : "btn"}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, padding: "8px 14px" }}
                >
                  <Smartphone size={14} />
                  {totpEnabled ? "Manage 2FA" : "Set Up Authenticator"}
                </Link>
              </div>
            </div>
          </section>
        </div>
      </main>
    </Shell>
  );
}
