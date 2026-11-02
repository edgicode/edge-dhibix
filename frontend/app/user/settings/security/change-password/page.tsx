"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Shell } from "../../../../../components/shell";
import { useAuth } from "../../../../../components/auth-guard";
import {
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Check,
} from "lucide-react";

export default function ChangePasswordPage() {
  const { changePassword } = useAuth();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Password requirement checks
  const hasMinLength = newPassword.length >= 8;
  const hasUpper = /[A-Z]/.test(newPassword);
  const hasLower = /[a-z]/.test(newPassword);
  const hasNumberOrSymbol = /[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(newPassword);
  const isDifferent = Boolean(currentPassword && newPassword && newPassword !== currentPassword);
  const passwordsMatch = Boolean(newPassword && confirmPassword && newPassword === confirmPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!currentPassword) {
      setError("Please enter your current password.");
      return;
    }

    if (!hasMinLength) {
      setError("New password must be at least 8 characters long.");
      return;
    }

    if (newPassword === currentPassword) {
      setError("New password must be different from your current password.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    setSubmitting(true);

    try {
      const res = await changePassword(currentPassword, newPassword);
      if (!res.success) {
        setError(res.error || "Failed to update password. Please check your current password.");
        setSubmitting(false);
        return;
      }

      setSuccess("Your password has been changed successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Shell>
      <main className="content">
        <div style={{ marginBottom: 16 }}>
          <Link
            href="/user/settings"
            className="text-btn back-link"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              color: "var(--accent)",
              fontSize: 13,
            }}
          >
            <ArrowLeft size={15} /> Back to User Settings
          </Link>
        </div>

        <div className="page-header" style={{ marginTop: 0 }}>
          <div className="page-header-text">
            <h1 className="page-title" style={{ margin: "0 0 6px" }}>
              Change Password
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Update your administrator account password and credentials.
            </p>
          </div>
        </div>

        <div style={{ maxWidth: 640, marginTop: 20 }}>
          {error && (
            <div
              className="card"
              style={{
                background: "rgba(239, 68, 68, 0.1)",
                borderColor: "rgba(239, 68, 68, 0.3)",
                color: "#fca5a5",
                display: "flex",
                alignItems: "flex-start",
                gap: 12,
                marginBottom: 20,
                padding: "14px 16px",
              }}
              role="alert"
            >
              <AlertCircle size={18} style={{ color: "#ef4444", flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: 13, lineHeight: 1.5 }}>{error}</div>
            </div>
          )}

          {success && (
            <div
              className="card"
              style={{
                background: "rgba(16, 185, 129, 0.1)",
                borderColor: "rgba(16, 185, 129, 0.3)",
                color: "#6ee7b7",
                display: "flex",
                alignItems: "flex-start",
                gap: 12,
                marginBottom: 20,
                padding: "14px 16px",
              }}
              role="status"
            >
              <CheckCircle2 size={18} style={{ color: "#10b981", flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: 13, lineHeight: 1.5 }}>{success}</div>
            </div>
          )}

          <section className="card">
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                marginBottom: 20,
                paddingBottom: 16,
                borderBottom: "1px solid var(--line)",
              }}
            >
              <KeyRound size={18} style={{ color: "var(--accent)" }} />
              <div>
                <h2 style={{ fontSize: 15, margin: 0, fontWeight: 600 }}>Update Password</h2>
                <p className="muted" style={{ fontSize: 12, margin: "2px 0 0" }}>
                  Enter your current password followed by your new password.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              {/* Current Password */}
              <div className="form-group" style={{ margin: 0 }}>
                <label
                  htmlFor="currentPassword"
                  style={{ display: "block", fontSize: 13, fontWeight: 500, marginBottom: 6 }}
                >
                  Current Password
                </label>
                <div style={{ position: "relative" }}>
                  <Lock
                    size={15}
                    style={{
                      position: "absolute",
                      left: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      color: "var(--muted)",
                    }}
                  />
                  <input
                    id="currentPassword"
                    type={showCurrent ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    placeholder="Enter your current password"
                    className="input"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    disabled={submitting}
                    style={{
                      width: "100%",
                      paddingLeft: 36,
                      paddingRight: 40,
                      boxSizing: "border-box",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent(!showCurrent)}
                    tabIndex={-1}
                    aria-label={showCurrent ? "Hide current password" : "Show current password"}
                    style={{
                      position: "absolute",
                      right: 10,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      color: "var(--muted)",
                      cursor: "pointer",
                      padding: 4,
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    {showCurrent ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {/* New Password */}
              <div className="form-group" style={{ margin: 0 }}>
                <label
                  htmlFor="newPassword"
                  style={{ display: "block", fontSize: 13, fontWeight: 500, marginBottom: 6 }}
                >
                  New Password
                </label>
                <div style={{ position: "relative" }}>
                  <Lock
                    size={15}
                    style={{
                      position: "absolute",
                      left: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      color: "var(--muted)",
                    }}
                  />
                  <input
                    id="newPassword"
                    type={showNew ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    placeholder="Enter new strong password"
                    className="input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    disabled={submitting}
                    style={{
                      width: "100%",
                      paddingLeft: 36,
                      paddingRight: 40,
                      boxSizing: "border-box",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew(!showNew)}
                    tabIndex={-1}
                    aria-label={showNew ? "Hide new password" : "Show new password"}
                    style={{
                      position: "absolute",
                      right: 10,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      color: "var(--muted)",
                      cursor: "pointer",
                      padding: 4,
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>

                {/* Password strength checks */}
                {newPassword.length > 0 && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: "10px 12px",
                      background: "var(--surface-sunken, #0f141c)",
                      borderRadius: 6,
                      border: "1px solid var(--line)",
                      fontSize: 12,
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        color: hasMinLength ? "#72e4b0" : "var(--muted)",
                      }}
                    >
                      <Check size={13} style={{ opacity: hasMinLength ? 1 : 0.4 }} />
                      <span>At least 8 characters long</span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        color: hasUpper && hasLower ? "#72e4b0" : "var(--muted)",
                      }}
                    >
                      <Check size={13} style={{ opacity: hasUpper && hasLower ? 1 : 0.4 }} />
                      <span>Uppercase & lowercase letters</span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        color: hasNumberOrSymbol ? "#72e4b0" : "var(--muted)",
                      }}
                    >
                      <Check size={13} style={{ opacity: hasNumberOrSymbol ? 1 : 0.4 }} />
                      <span>At least one number or special symbol</span>
                    </div>
                    {currentPassword && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          color: isDifferent ? "#72e4b0" : "#fca5a5",
                        }}
                      >
                        <Check size={13} style={{ opacity: isDifferent ? 1 : 0.4 }} />
                        <span>Different from current password</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Confirm Password */}
              <div className="form-group" style={{ margin: 0 }}>
                <label
                  htmlFor="confirmPassword"
                  style={{ display: "block", fontSize: 13, fontWeight: 500, marginBottom: 6 }}
                >
                  Confirm New Password
                </label>
                <div style={{ position: "relative" }}>
                  <Lock
                    size={15}
                    style={{
                      position: "absolute",
                      left: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      color: "var(--muted)",
                    }}
                  />
                  <input
                    id="confirmPassword"
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    placeholder="Re-enter your new password"
                    className="input"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={submitting}
                    style={{
                      width: "100%",
                      paddingLeft: 36,
                      paddingRight: 40,
                      boxSizing: "border-box",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm(!showConfirm)}
                    tabIndex={-1}
                    aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                    style={{
                      position: "absolute",
                      right: 10,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      color: "var(--muted)",
                      cursor: "pointer",
                      padding: 4,
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {confirmPassword && (
                  <div
                    style={{
                      marginTop: 6,
                      fontSize: 12,
                      color: passwordsMatch ? "#72e4b0" : "#fca5a5",
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    {passwordsMatch ? (
                      <>
                        <Check size={13} /> Passwords match
                      </>
                    ) : (
                      <>
                        <AlertCircle size={13} /> Passwords do not match
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Actions */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  marginTop: 10,
                  paddingTop: 16,
                  borderTop: "1px solid var(--line)",
                }}
              >
                <button
                  type="submit"
                  className="btn"
                  disabled={submitting || !hasMinLength || (confirmPassword ? !passwordsMatch : false)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 13,
                    padding: "10px 20px",
                  }}
                >
                  <ShieldCheck size={16} />
                  {submitting ? "Updating Password..." : "Change Password"}
                </button>
                <Link
                  href="/user/settings"
                  className="btn secondary"
                  style={{ fontSize: 13, padding: "10px 18px" }}
                >
                  Cancel
                </Link>
              </div>
            </form>
          </section>
        </div>
      </main>
    </Shell>
  );
}
