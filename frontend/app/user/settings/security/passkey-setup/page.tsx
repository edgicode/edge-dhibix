"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Shell } from "../../../../../components/shell";
import { useAuth } from "../../../../../components/auth-guard";
import {
  Fingerprint,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Trash2,
  ShieldCheck,
  Key,
  Laptop,
  Check,
} from "lucide-react";
import {
  isWebAuthnSupported,
  isPlatformAuthenticatorAvailable,
  getStoredPasskeys,
  registerPasskey,
  removePasskey,
  verifyPasskey,
  StoredPasskey,
} from "../../../../../lib/webauthn";

export default function PasskeySetupPage() {
  const { user } = useAuth();
  const [passkeys, setPasskeys] = useState<StoredPasskey[]>([]);
  const [passkeyName, setPasskeyName] = useState("");
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [webAuthnSupported, setWebAuthnSupported] = useState<boolean>(true);
  const [platformSupported, setPlatformSupported] = useState<boolean>(true);

  useEffect(() => {
    setPasskeys(getStoredPasskeys());
    const supported = isWebAuthnSupported();
    setWebAuthnSupported(supported);

    if (supported) {
      isPlatformAuthenticatorAvailable().then((res) => {
        setPlatformSupported(res);
      });
    }

    // Suggest a default device name based on platform
    if (typeof navigator !== "undefined") {
      const ua = navigator.userAgent;
      if (/Macintosh|Mac OS X/i.test(ua)) {
        setPasskeyName("MacBook Touch ID");
      } else if (/iPhone|iPad/i.test(ua)) {
        setPasskeyName("Apple Face ID / Touch ID");
      } else if (/Windows/i.test(ua)) {
        setPasskeyName("Windows Hello");
      } else if (/Android/i.test(ua)) {
        setPasskeyName("Android Biometrics");
      } else {
        setPasskeyName("Hardware Security Key");
      }
    }
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      const username = user?.username || "admin";
      const displayName = user ? `${user.given_name} ${user.surname}` : "Administrator";
      const newKey = await registerPasskey({
        username,
        displayName,
        passkeyName: passkeyName.trim() || "Passkey",
      });

      setPasskeys(getStoredPasskeys());
      setSuccess(`Passkey "${newKey.name}" was successfully registered on this device!`);
      setPasskeyName("");
    } catch (err: any) {
      if (err.name === "NotAllowedError") {
        setError("Passkey registration was cancelled or timed out. Please try again.");
      } else {
        setError(err.message || "Failed to register passkey.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleTestPasskey = async () => {
    setError(null);
    setSuccess(null);
    setVerifying(true);

    try {
      const ok = await verifyPasskey();
      if (ok) {
        setSuccess("Biometric / passkey authentication verified successfully!");
      } else {
        setError("Authentication verification failed.");
      }
    } catch (err: any) {
      if (err.name === "NotAllowedError") {
        setError("Biometric prompt was cancelled.");
      } else {
        setError(err.message || "Failed to verify passkey.");
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleDelete = (id: string, name: string) => {
    if (confirm(`Are you sure you want to remove the passkey "${name}"?`)) {
      const updated = removePasskey(id);
      setPasskeys(updated);
      setSuccess(`Passkey "${name}" removed.`);
    }
  };

  return (
    <Shell>
      <main className="content">
        <div style={{ marginBottom: 16 }}>
          <Link
            href="/user/settings"
            className="text-btn back-link"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--accent)", fontSize: 13 }}
          >
            <ArrowLeft size={15} /> Back to User Settings
          </Link>
        </div>

        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              Passkey Setup
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Use your device's Touch ID, Face ID, Windows Hello, or FIDO2 security key for fast and phishing-resistant sign-in.
            </p>
          </div>
        </div>

        {/* Browser capabilities */}
        <div style={{ marginTop: 20 }}>
          {webAuthnSupported ? (
            <div
              className="card"
              style={{
                background: "#0c1a2c",
                borderColor: "#1d3a63",
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "12px 16px",
              }}
            >
              <ShieldCheck size={20} style={{ color: "#78e0b0", flexShrink: 0 }} />
              <div style={{ fontSize: 13 }}>
                <strong style={{ color: "#fff" }}>WebAuthn & Biometrics Available:</strong>{" "}
                <span className="muted">
                  Your browser supports modern FIDO2 passkeys and{" "}
                  {platformSupported ? "platform biometrics (Touch ID / Face ID / Windows Hello)." : "hardware security keys."}
                </span>
              </div>
            </div>
          ) : (
            <div className="auth-banner warn">
              <AlertCircle size={18} />
              <span>WebAuthn is not supported in this browser. Please use a modern browser like Chrome, Safari, or Edge.</span>
            </div>
          )}
        </div>

        {error && (
          <div className="auth-banner error" style={{ marginTop: 16 }}>
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="auth-banner success" style={{ marginTop: 16 }}>
            <CheckCircle2 size={18} />
            <span>{success}</span>
          </div>
        )}

        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 20, marginTop: 20 }}>
          {/* Add Passkey Card */}
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Fingerprint size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Register New Passkey</h2>
            </div>

            <p className="muted" style={{ fontSize: 13, lineHeight: 1.5, margin: "0 0 16px" }}>
              When you click register, your operating system will prompt you for your fingerprint, face scan, device PIN, or security key.
            </p>

            <form onSubmit={handleRegister}>
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 6 }}>
                  Passkey Device Name
                </label>
                <div style={{ position: "relative" }}>
                  <input
                    type="text"
                    className="input"
                    value={passkeyName}
                    onChange={(e) => setPasskeyName(e.target.value)}
                    placeholder="e.g. MacBook Pro Touch ID, YubiKey 5C"
                    required
                    disabled={loading || !webAuthnSupported}
                    style={{ paddingLeft: 12 }}
                  />
                </div>
                <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                  Give this passkey a recognizable name so you know which device it belongs to.
                </div>
              </div>

              <div style={{ display: "flex", gap: 10 }}>
                <button
                  type="submit"
                  className="btn"
                  disabled={loading || !webAuthnSupported}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40 }}
                >
                  <Fingerprint size={16} />
                  {loading ? "Waiting for device..." : "Register Passkey"}
                </button>
              </div>
            </form>
          </section>

          {/* Verification & Testing */}
          <section className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Key size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Test Passkey Sign-In</h2>
            </div>

            <p className="muted" style={{ fontSize: 13, lineHeight: 1.5, margin: "0 0 16px" }}>
              Verify that your device can authenticate your passkey with the browser without needing your password.
            </p>

            <button
              type="button"
              className="btn secondary"
              onClick={handleTestPasskey}
              disabled={verifying || passkeys.length === 0 || !webAuthnSupported}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40 }}
            >
              <Fingerprint size={16} />
              {verifying ? "Verifying biometrics..." : "Test Passkey Authentication"}
            </button>

            {passkeys.length === 0 && (
              <div className="muted" style={{ fontSize: 11, marginTop: 8 }}>
                Register a passkey first to test verification.
              </div>
            )}
          </section>
        </div>

        {/* Registered Passkeys List */}
        <section className="card" style={{ marginTop: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Laptop size={18} className="muted" />
              <h2 style={{ fontSize: 16, margin: 0 }}>Registered Passkeys ({passkeys.length})</h2>
            </div>
          </div>

          {passkeys.length === 0 ? (
            <div style={{ textAlign: "center", padding: "28px 16px", color: "var(--muted)" }}>
              <Fingerprint size={36} style={{ margin: "0 auto 10px", opacity: 0.5 }} />
              <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>No passkeys registered yet</div>
              <div style={{ fontSize: 12, marginTop: 4 }}>Add your first passkey using the form above to enable passwordless sign-in.</div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {passkeys.map((pk) => (
                <div
                  key={pk.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "14px 16px",
                    background: "#0b1422",
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: "50%",
                        background: "#162842",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "var(--accent)",
                      }}
                    >
                      <Fingerprint size={18} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14, color: "#fff" }}>{pk.name}</div>
                      <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                        Added {new Date(pk.createdAt).toLocaleDateString()} • {pk.algorithm} • ID: <span className="mono">{pk.id.slice(0, 16)}...</span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      className="icon-action-btn danger"
                      onClick={() => handleDelete(pk.id, pk.name)}
                      title="Remove passkey"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </Shell>
  );
}
