"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth, PendingAuthSession } from "../../../components/auth-guard";
import { verifyPasskey } from "../../../lib/webauthn";
import { Fingerprint, AlertCircle, CheckCircle2, Shield, ArrowRight } from "lucide-react";
import Link from "next/link";

function PasskeyAuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "/dashboard";

  const { getPendingAuth, completePasskeyAuth, clearPendingAuth } = useAuth();
  const [pending, setPending] = useState<PendingAuthSession | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const authData = getPendingAuth();
    if (!authData || !authData.token) {
      setPending(null);
    } else {
      setPending(authData);
    }
    setLoadingInitial(false);
  }, []);

  const handleContinue = async () => {
    if (!pending) {
      setError("No pending authentication session found. Please sign in again.");
      return;
    }

    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      // Prompt user for their WebAuthn passkey (Touch ID, Windows Hello, Face ID, YubiKey)
      const verified = await verifyPasskey();

      if (!verified) {
        setError("Passkey verification failed or was cancelled. Press Continue to try again.");
        setSubmitting(false);
        return;
      }

      setSuccess("Passkey verified! Completing authentication...");

      // User successfully verified passkey -> now complete authentication!
      const result = completePasskeyAuth(pending);

      setTimeout(() => {
        if (result.mustChangePassword) {
          router.push(`/auth/update-password?next=${encodeURIComponent(next)}`);
        } else {
          router.push(next);
        }
      }, 600);
    } catch (err: any) {
      if (err.name === "NotAllowedError") {
        setError("Passkey prompt was cancelled or timed out. Press Continue to try again.");
      } else {
        setError(err.message || "Failed to verify passkey. Please try again.");
      }
      setSubmitting(false);
    }
  };

  const handleCancel = () => {
    clearPendingAuth();
    router.replace("/auth");
  };

  if (loadingInitial) {
    return (
      <div className="auth-container">
        <div className="auth-card" style={{ textAlign: "center" }}>
          Loading...
        </div>
      </div>
    );
  }

  if (!pending) {
    return (
      <div className="auth-container">
        <div className="auth-card" style={{ maxWidth: 440 }}>
          <div className="auth-header" style={{ marginBottom: 20 }}>
            <h1 className="auth-title">EDGICODE</h1>
            <div className="auth-subtitle">SERVER ADMIN CONSOLE</div>
          </div>

          <div className="auth-banner warn" role="alert">
            <AlertCircle size={16} />
            <span>No pending authentication found. Please sign in with your credentials first.</span>
          </div>

          <div style={{ marginTop: 24, textAlign: "center" }}>
            <Link href="/auth" className="btn auth-submit-btn" style={{ display: "block" }}>
              Return to Sign In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const username = pending.username || pending.user?.username || "administrator";

  return (
    <div className="auth-container">
      <div className="auth-card" style={{ maxWidth: 460 }}>
        <div className="auth-header" style={{ marginBottom: 20 }}>
          <h1 className="auth-title">EDGICODE</h1>
          <div className="auth-subtitle">SERVER ADMIN CONSOLE</div>
        </div>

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

        <div
          style={{
            background: "var(--surface-sunken, #0f141c)",
            border: "1px solid var(--line)",
            borderRadius: 8,
            padding: "18px 20px",
            marginBottom: 20,
            textAlign: "center",
          }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: "50%",
              background: "rgba(56, 189, 248, 0.12)",
              color: "var(--accent)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 14px",
            }}
          >
            <Fingerprint size={28} />
          </div>

          <div style={{ fontSize: 16, fontWeight: 600, color: "#fff", marginBottom: 6 }}>
            Use Your Passkey
          </div>

          <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.5, marginBottom: 8 }}>
            A registered passkey was found for{" "}
            <span style={{ color: "var(--text)", fontWeight: 600 }}>{username}</span>.
          </div>

          <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>
            Press the continue button to authenticate using your device&apos;s biometric sensor or hardware security key.
          </div>
        </div>

        <button
          type="button"
          onClick={handleContinue}
          className="btn auth-submit-btn"
          disabled={submitting || Boolean(success)}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            padding: "12px 20px",
            fontSize: 14,
            fontWeight: 600,
          }}
        >
          {submitting ? (
            "Waiting for device..."
          ) : (
            <>
              Continue <ArrowRight size={16} />
            </>
          )}
        </button>

        <div
          className="auth-footer"
          style={{
            marginTop: 18,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <button
            type="button"
            className="text-btn"
            onClick={handleCancel}
            style={{ fontSize: 12, color: "var(--muted)" }}
          >
            Cancel and sign in as different user
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PasskeyAuthPage() {
  return (
    <Suspense
      fallback={
        <div className="auth-container">
          <div className="auth-card" style={{ textAlign: "center" }}>
            Loading...
          </div>
        </div>
      }
    >
      <PasskeyAuthForm />
    </Suspense>
  );
}
