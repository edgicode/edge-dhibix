"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { Shell } from "../../../../../components/shell";
import { useAuth } from "../../../../../components/auth-guard";
import {
  Smartphone,
  ArrowLeft,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  Download,
  ShieldCheck,
  RefreshCw,
  KeyRound,
  Trash2,
} from "lucide-react";
import {
  generateBase32Secret,
  generateTOTP,
  verifyTOTP,
  generateRecoveryCodes,
  formatSecret,
} from "../../../../../lib/totp";

const TOTP_STORAGE_KEY = "server_admin_totp";

export default function TotpSetupPage() {
  const { user } = useAuth();
  const [secret, setSecret] = useState<string>("");
  const [qrCodeUrl, setQrCodeUrl] = useState<string>("");
  const [verificationCode, setVerificationCode] = useState<string>("");
  const [isConfigured, setIsConfigured] = useState<boolean>(false);
  const [configuredAt, setConfiguredAt] = useState<string>("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(30);
  const [testCode, setTestCode] = useState<string>("");
  const [testResult, setTestResult] = useState<string | null>(null);

  // Load existing TOTP or generate fresh setup
  useEffect(() => {
    const raw = localStorage.getItem(TOTP_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.enabled) {
          setIsConfigured(true);
          setSecret(parsed.secret);
          setConfiguredAt(parsed.enabledAt || "");
          if (parsed.recoveryCodes) {
            setRecoveryCodes(parsed.recoveryCodes);
          }
          return;
        }
      } catch {
        // Ignore
      }
    }

    startNewSetup();
  }, [user]);

  // Clock countdown ticker for 30-second TOTP periods
  useEffect(() => {
    const updateTicker = () => {
      const sec = 30 - (Math.floor(Date.now() / 1000) % 30);
      setSecondsRemaining(sec);
    };
    updateTicker();
    const interval = setInterval(updateTicker, 1000);
    return () => clearInterval(interval);
  }, []);

  const startNewSetup = async () => {
    const newSecret = generateBase32Secret(20);
    setSecret(newSecret);
    setError(null);
    setSuccess(null);
    setVerificationCode("");

    const email = user?.email || "admin@edgicode.com";
    const issuer = "Edgicode Server Admin";
    const otpauthUri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${newSecret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

    try {
      const dataUrl = await QRCode.toDataURL(otpauthUri, {
        width: 220,
        margin: 2,
        color: {
          dark: "#0b1220",
          light: "#ffffff",
        },
      });
      setQrCodeUrl(dataUrl);
    } catch (e: any) {
      setError("Failed to render QR Code.");
    }
  };

  const handleCopySecret = () => {
    navigator.clipboard.writeText(secret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setVerifying(true);

    try {
      const isValid = await verifyTOTP(secret, verificationCode, 30, 1);
      if (!isValid) {
        setError("Invalid 6-digit verification code. Please check your authenticator app and ensure your device clock is accurate.");
        setVerifying(false);
        return;
      }

      // Generate recovery codes
      const recCodes = generateRecoveryCodes(8);
      setRecoveryCodes(recCodes);

      // Save to localStorage
      const payload = {
        enabled: true,
        secret,
        enabledAt: new Date().toISOString(),
        recoveryCodes: recCodes,
      };
      localStorage.setItem(TOTP_STORAGE_KEY, JSON.stringify(payload));

      setIsConfigured(true);
      setConfiguredAt(payload.enabledAt);
      setSuccess("Authenticator app verified and 2FA successfully activated for your account!");
      setVerificationCode("");
    } catch (err: any) {
      setError(err.message || "Failed to verify code.");
    } finally {
      setVerifying(false);
    }
  };

  const handleTestExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestResult(null);
    const valid = await verifyTOTP(secret, testCode, 30, 1);
    if (valid) {
      setTestResult("Code matched! Your authenticator app is syncing accurately.");
      setTestCode("");
    } else {
      setTestResult("Verification failed: code does not match current TOTP window.");
    }
  };

  const handleCopyRecoveryCodes = () => {
    navigator.clipboard.writeText(recoveryCodes.join("\n"));
    setCopiedCodes(true);
    setTimeout(() => setCopiedCodes(false), 2000);
  };

  const handleDownloadRecoveryCodes = () => {
    const text = `EDGICODE SERVER ADMIN - 2FA EMERGENCY RECOVERY CODES\nGenerated: ${new Date().toLocaleString()}\nAccount: ${user?.email || "admin"}\n\nEach code can be used once to access your account if you lose your authenticator app:\n\n${recoveryCodes.map((c, i) => `${i + 1}. ${c}`).join("\n")}\n\nKeep these codes in a safe, secure place.`;
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edgicode-recovery-codes-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRemove = () => {
    if (confirm("Are you sure you want to disable authenticator app 2FA? This will lower your account security.")) {
      localStorage.removeItem(TOTP_STORAGE_KEY);
      setIsConfigured(false);
      setRecoveryCodes([]);
      setSuccess("Two-factor authentication has been disabled.");
      startNewSetup();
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
              Authenticator App Setup
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Configure Time-based One-Time Passwords (TOTP) with Google Authenticator, 1Password, or Authy.
            </p>
          </div>
        </div>

        {error && (
          <div className="auth-banner error" style={{ marginTop: 20 }}>
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="auth-banner success" style={{ marginTop: 20 }}>
            <CheckCircle2 size={18} />
            <span>{success}</span>
          </div>
        )}

        {isConfigured ? (
          /* Active / Configured State */
          <div style={{ display: "grid", gap: 20, marginTop: 20 }}>
            <section className="card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: "50%",
                      background: "#0e2b20",
                      border: "1px solid #1a563d",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#72e4b0",
                    }}
                  >
                    <ShieldCheck size={24} />
                  </div>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <h2 style={{ fontSize: 16, margin: 0 }}>Authenticator App 2FA is Active</h2>
                      <span className="pill" style={{ background: "#0e2b20", color: "#72e4b0", border: "1px solid #1a563d" }}>
                        Enforced
                      </span>
                    </div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                      Configured on {configuredAt ? new Date(configuredAt).toLocaleDateString() : "Active"} • Rotating 6-digit code refreshed every 30s
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", gap: 10 }}>
                  <button
                    type="button"
                    className="btn secondary touch"
                    onClick={handleRemove}
                    style={{ color: "#ff6e7f", borderColor: "#551f26", display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    <Trash2 size={14} /> Remove 2FA
                  </button>
                </div>
              </div>
            </section>

            {/* Test Authenticator sync */}
            <section className="card">
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                <Smartphone size={18} className="muted" />
                <h3 style={{ fontSize: 15, margin: 0 }}>Test Real-Time Sync</h3>
              </div>
              <p className="muted" style={{ fontSize: 13, margin: "0 0 14px" }}>
                Enter the current code showing on your phone to verify that the authenticator app is in sync.
              </p>

              <form onSubmit={handleTestExisting} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <input
                  type="text"
                  maxLength={6}
                  className="input"
                  value={testCode}
                  onChange={(e) => setTestCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="123456"
                  style={{ width: 140, textAlign: "center", letterSpacing: "0.2em", fontSize: 16, fontWeight: 700 }}
                  required
                />
                <button type="submit" className="btn secondary" style={{ minHeight: 40 }}>
                  Test Code
                </button>
                <div className="muted" style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#72e4b0" }} />
                  Next code rotation in {secondsRemaining}s
                </div>
              </form>

              {testResult && (
                <div
                  style={{
                    marginTop: 12,
                    fontSize: 13,
                    color: testResult.includes("matched") ? "#72e4b0" : "#ff7888",
                  }}
                >
                  {testResult}
                </div>
              )}
            </section>

            {/* Emergency Recovery Codes */}
            {recoveryCodes.length > 0 && (
              <section className="card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <KeyRound size={18} className="muted" />
                    <h3 style={{ fontSize: 15, margin: 0 }}>Emergency Recovery Codes</h3>
                  </div>

                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={handleCopyRecoveryCodes}
                      style={{ fontSize: 12, padding: "6px 12px", display: "inline-flex", alignItems: "center", gap: 5 }}
                    >
                      {copiedCodes ? <Check size={13} style={{ color: "#72e4b0" }} /> : <Copy size={13} />}
                      {copiedCodes ? "Copied" : "Copy All"}
                    </button>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={handleDownloadRecoveryCodes}
                      style={{ fontSize: 12, padding: "6px 12px", display: "inline-flex", alignItems: "center", gap: 5 }}
                    >
                      <Download size={13} /> Download .txt
                    </button>
                  </div>
                </div>

                <p className="muted" style={{ fontSize: 13, margin: "0 0 14px" }}>
                  Store these single-use recovery codes safely. You can use them to log in if you lose access to your phone.
                </p>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                    gap: 10,
                    background: "#08101a",
                    padding: 16,
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                  }}
                >
                  {recoveryCodes.map((code, idx) => (
                    <div key={idx} className="mono" style={{ fontSize: 13, color: "#fff", letterSpacing: "0.08em" }}>
                      {code}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : (
          /* New Setup Walkthrough */
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 20, marginTop: 20 }}>
            {/* Step 1: Scan QR Code */}
            <section className="card">
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    background: "var(--accent)",
                    color: "#0b1220",
                    fontWeight: 700,
                    fontSize: 12,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  1
                </span>
                <h2 style={{ fontSize: 16, margin: 0 }}>Scan with Authenticator App</h2>
              </div>

              <p className="muted" style={{ fontSize: 13, margin: "0 0 16px" }}>
                Open Google Authenticator, 1Password, or Apple Passwords on your phone and scan this QR code:
              </p>

              {/* QR Code Container */}
              <div
                style={{
                  background: "#ffffff",
                  padding: 12,
                  borderRadius: 12,
                  display: "inline-block",
                  margin: "0 auto 16px",
                  boxShadow: "0 8px 24px rgba(0,0,0,0.3)",
                }}
              >
                {qrCodeUrl ? (
                  <img
                    src={qrCodeUrl}
                    alt="Scan this TOTP QR Code with your authenticator app"
                    style={{ display: "block", width: 200, height: 200 }}
                  />
                ) : (
                  <div style={{ width: 200, height: 200, display: "flex", alignItems: "center", justifyContent: "center", color: "#666" }}>
                    Generating QR code...
                  </div>
                )}
              </div>

              {/* Manual Secret Key */}
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 6 }}>
                  Can't scan? Enter this secret key manually:
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    background: "#0b1422",
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                  }}
                >
                  <span className="mono" style={{ fontSize: 13, color: "#fff", flex: 1, letterSpacing: "0.1em" }}>
                    {formatSecret(secret)}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySecret}
                    className="icon-action-btn"
                    title="Copy Secret Key"
                  >
                    {copiedSecret ? <Check size={14} style={{ color: "#72e4b0" }} /> : <Copy size={14} />}
                  </button>
                </div>
                {copiedSecret && (
                  <div style={{ fontSize: 11, color: "#72e4b0", marginTop: 4 }}>Secret key copied to clipboard!</div>
                )}
              </div>
            </section>

            {/* Step 2: Verify & Activate */}
            <section className="card">
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    background: "var(--accent)",
                    color: "#0b1220",
                    fontWeight: 700,
                    fontSize: 12,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  2
                </span>
                <h2 style={{ fontSize: 16, margin: 0 }}>Verify Code & Activate</h2>
              </div>

              <p className="muted" style={{ fontSize: 13, margin: "0 0 16px" }}>
                Enter the 6-digit numeric verification code currently displayed on your authenticator app to confirm the setup:
              </p>

              <form onSubmit={handleVerify}>
                <div style={{ marginBottom: 16 }}>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 6 }}>
                    6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    className="input"
                    value={verificationCode}
                    onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="000000"
                    style={{
                      textAlign: "center",
                      letterSpacing: "0.25em",
                      fontSize: 20,
                      fontWeight: 700,
                      padding: "12px",
                      maxWidth: 240,
                    }}
                    required
                    disabled={verifying}
                  />
                  <div className="muted" style={{ fontSize: 11, marginTop: 8 }}>
                    Code changes every 30 seconds. Next rotation in:{" "}
                    <strong style={{ color: secondsRemaining <= 5 ? "#ff8b99" : "var(--accent)" }}>
                      {secondsRemaining}s
                    </strong>
                  </div>
                </div>

                <div style={{ display: "flex", gap: 10 }}>
                  <button
                    type="submit"
                    className="btn"
                    disabled={verifying || verificationCode.length !== 6}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 42 }}
                  >
                    <CheckCircle2 size={16} />
                    {verifying ? "Verifying code..." : "Verify & Activate 2FA"}
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={startNewSetup}
                    disabled={verifying}
                    title="Generate a new secret"
                  >
                    <RefreshCw size={15} />
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </main>
    </Shell>
  );
}
