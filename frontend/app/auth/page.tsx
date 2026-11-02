"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../../components/auth-guard";
import { ShieldCheck, Lock, User, Eye, EyeOff, AlertCircle, Clock } from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "/dashboard";
  const reason = searchParams.get("reason");

  const { login } = useAuth();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Please enter your username and password.");
      return;
    }

    setError("");
    setSubmitting(true);

    try {
      const res = await login(username.trim(), password);
      if (res.error) {
        setError(res.error);
        setSubmitting(false);
        return;
      }

      if (res.mustChangePassword) {
        router.push(`/auth/change-password?next=${encodeURIComponent(next)}`);
      } else {
        router.push(next);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred");
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <div className="auth-badge">
            <ShieldCheck size={28} className="auth-badge-icon" />
          </div>
          <h1 className="auth-title">EDGICODE</h1>
          <div className="auth-subtitle">SERVER ADMIN CONSOLE</div>
          <p className="auth-desc">Sign in with your administrator credentials</p>
        </div>

        {reason === "expired" && (
          <div className="auth-banner warn">
            <Clock size={16} />
            <span>Your session expired after 1 hour. Please log in to resume.</span>
          </div>
        )}

        {error && (
          <div className="auth-banner error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-group">
            <label htmlFor="username">Username or Work Email</label>
            <div className="input-wrap">
              <User size={16} className="input-icon" />
              <input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                autoFocus
                required
                className="input with-icon"
                placeholder="mood810 or email"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="password">Password</label>
            <div className="input-wrap">
              <Lock size={16} className="input-icon" />
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                className="input with-icon with-action"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
              />
              <button
                type="button"
                className="input-action-btn"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn auth-submit-btn"
            disabled={submitting}
          >
            {submitting ? "Signing in..." : "Sign in to Console"}
          </button>
        </form>

        <div className="auth-footer">
          <div className="auth-footer-note">
            Protected infrastructure portal • 1-hour secure session
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<div className="auth-container"><div className="auth-card" style={{ textAlign: "center" }}>Loading...</div></div>}>
      <LoginForm />
    </Suspense>
  );
}
