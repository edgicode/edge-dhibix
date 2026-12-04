"use client";

import { ExternalLink, Fingerprint, KeyRound, Shield, Smartphone } from "lucide-react";
import { Shell } from "../../../../../components/shell";
import { useAuth } from "../../../../../components/auth-guard";
import { ACCOUNTS_URL_PUBLIC } from "../../../../../lib/tab-path";

export default function UserSettingsPage() {
  const { slotIndex } = useAuth();
  const securityUrl = `${ACCOUNTS_URL_PUBLIC}/u/${slotIndex}/security`;

  return (
    <Shell>
      <main className="content">
        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              Account Settings
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Credentials, passkeys, two-factor authentication, and active sessions are managed centrally in Edgicode Accounts.
            </p>
          </div>
        </div>

        <div style={{ marginTop: 20 }}>
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Shield size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Edgicode Central Security</h2>
            </div>

            <div style={{ display: "flex", flexDirection: "column" }}>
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
                    <div style={{ fontWeight: 600, fontSize: 14, color: "#ffffff" }}>Password</div>
                  </div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    Update your Edgicode Account password across all Edgicode applications.
                  </div>
                </div>
                <a
                  href={`${ACCOUNTS_URL_PUBLIC}/change-password?slot=${slotIndex}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn secondary"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, padding: "8px 14px" }}
                >
                  Change password <ExternalLink size={13} />
                </a>
              </div>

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
                    <div style={{ fontWeight: 600, fontSize: 14, color: "#ffffff" }}>Passkeys</div>
                  </div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    Register or revoke hardware security keys and WebAuthn passkeys.
                  </div>
                </div>
                <a
                  href={securityUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn secondary"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, padding: "8px 14px" }}
                >
                  Manage in Accounts Center <ExternalLink size={13} />
                </a>
              </div>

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
                    <div style={{ fontWeight: 600, fontSize: 14, color: "#ffffff" }}>Two-Factor Authentication</div>
                  </div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    Configure authenticator apps and backup verification methods in Edgicode Accounts.
                  </div>
                </div>
                <a
                  href={securityUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn secondary"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, padding: "8px 14px" }}
                >
                  Manage 2FA <ExternalLink size={13} />
                </a>
              </div>
            </div>
          </section>
        </div>
      </main>
    </Shell>
  );
}
