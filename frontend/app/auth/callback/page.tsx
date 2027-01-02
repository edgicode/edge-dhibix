"use client";

import { useEffect } from "react";
import { API_URL } from "../../../lib/session";

/**
 * Handles the Edgicode OAuth 2.0 redirect callback on the frontend origin by
 * forwarding `code` and `state` (with cookies) to the Dhibix API backend so
 * `OAUTH_CLIENT_SECRET` never touches the browser.
 */
export default function AuthCallbackPage() {
  useEffect(() => {
    const query = window.location.search || "";
    window.location.replace(`${API_URL}/api/v1/auth/callback${query}`);
  }, []);

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        color: "var(--muted)",
        fontSize: 13,
      }}
    >
      Completing Edgicode sign-in...
    </div>
  );
}
