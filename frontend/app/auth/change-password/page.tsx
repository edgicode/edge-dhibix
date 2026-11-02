"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../../../components/auth-guard";
import { KeyRound, Lock, Eye, EyeOff, AlertCircle, CheckCircle2, ShieldAlert } from "lucide-react";

function ChangePasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "/dashboard";

  const { user, changePassword, logout } = useAuth();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!currentPassword) {
      setError("Please enter your current temporary password.");
      return;
    }

    if (newPassword.length < 8) {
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
        setError(res.error || "Failed to update password");
        setSubmitting(false);
        return;
      }

      setSuccess("Password updated successfully! Redirecting...");
      setTimeout(() => {
        router.push(next);
      }, 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card" style={{ maxWidth: 460 }}>
        <div className="auth-header">
          <div className="auth-badge warn">
            <KeyRound size={28} className="auth-badge-icon" />
          </div>
          <h1 className="auth-title">CHANGE PASSWORD</h1>
          <div className="auth-subtitle">SECURITY REQUIREMENT</div>
          <p className="auth-desc">
            {user?.must_change_password
              ? "You logged in with a temporary password. You must set a new permanent password to continue."
              : "Update your administrator access password."}
          </p>
        </div>

        {user?.must_change_password && (
          <div className="auth-banner warn">
            <ShieldAlert size={16} />
            <span>Temporary password detected for @{user?.username || "admin"}. Please change it now.</span>
          </div>
        )}

        {error && (
          <div className="auth-banner error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="auth-banner success" role="status">
            <CheckCircle2 size={16} />
            <span>{success}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-group">
            <label htmlFor="currentPassword">Current (Temporary) Password</label>
            <div className="input-wrap">
              <Lock size={16} className="input-icon" />
              <input
                id="currentPassword"
                name="currentPassword"
                type={showCurrent ? "text" : "password"}
                autoComplete="current-password"
                required
                className="input with-icon with-action"
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={submitting}
              />
              <button
                type="button"
                className="input-action-btn"
                onClick={() => setShowCurrent(!showCurrent)}
                tabIndex={-1}
                aria-label={showCurrent ? "Hide" : "Show"}
              >
                {showCurrent ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="newPassword">New Password (min. 8 characters)</label>
            <div className="input-wrap">
              <Lock size={16} className="input-icon" />
              <input
                id="newPassword"
                name="newPassword"
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                required
                className="input with-icon with-action"
                placeholder="Enter new strong password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={submitting}
              />
              <button
                type="button"
                className="input-action-btn"
                onClick={() => setShowNew(!showNew)}
                tabIndex={-1}
                aria-label={showNew ? "Hide" : "Show"}
              >
                {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="confirmPassword">Confirm New Password</label>
            <div className="input-wrap">
              <Lock size={16} className="input-icon" />
              <input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                className="input with-icon"
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <button
            type="submit"
            className="btn auth-submit-btn"
            disabled={submitting || Boolean(success)}
          >
            {submitting ? "Updating..." : "Update Password & Continue"}
          </button>
        </form>

        <div className="auth-footer" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button
            type="button"
            className="text-btn"
            onClick={() => logout()}
          >
            Cancel and Sign Out
          </button>
          <span className="muted" style={{ fontSize: 12 }}>
            Minimum 8 characters
          </span>
        </div>
      </div>
    </div>
  );
}

export default function ChangePasswordPage() {
  return (
    <Suspense fallback={<div className="auth-container"><div className="auth-card" style={{ textAlign: "center" }}>Loading...</div></div>}>
      <ChangePasswordForm />
    </Suspense>
  );
}
