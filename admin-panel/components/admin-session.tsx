"use client";

import { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import { AdminPrincipal, currentAdmin, loginURL, logoutAdmin, SessionError } from "../lib/admin-auth";

type Session = { admin: AdminPrincipal; signOut: () => Promise<void>; signingOut: boolean; error: string | null };
const AdminSessionContext = createContext<Session | null>(null);
export function useAdminSession(): Session {
 const session = useContext(AdminSessionContext);
 if (!session) throw new Error("Admin session is unavailable.");
 return session;
}

export function AdminSessionProvider({ children }: { children: React.ReactNode }) {
 const [admin, setAdmin] = useState<AdminPrincipal | null>(null);
 const [error, setError] = useState<string | null>(null);
 const [signingOut, setSigningOut] = useState(false);
 const [attempt, setAttempt] = useState(0);
 const loggingOut = useRef(false);
 useEffect(() => {
  const controller = new AbortController();
  let checking = false;
  async function check() {
   if (checking || loggingOut.current) return;
   checking = true;
   try {
    const principal = await currentAdmin(controller.signal);
    if (!controller.signal.aborted && !loggingOut.current) { setAdmin(principal); setError(null); }
   } catch (err) {
    if (controller.signal.aborted || loggingOut.current) return;
    setAdmin(null);
    if (err instanceof SessionError && err.status === 401) {
     window.location.replace(loginURL(window.location.href));
    } else { setError(err instanceof Error ? err.message : "Unable to verify your session."); }
   } finally { checking = false; }
  }
  void check();
  const timer = window.setInterval(() => { if (document.visibilityState === "visible") void check(); }, 30000);
  const onFocus = () => { void check(); };
  window.addEventListener("focus", onFocus);
  return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
 }, [attempt]);
 const signOut = useCallback(async () => {
  if (loggingOut.current) return;
  loggingOut.current = true; setSigningOut(true); setError(null);
  try { await logoutAdmin(); setAdmin(null); window.location.replace("/auth?signed_out=1"); }
  catch (err) { setError(err instanceof Error ? err.message : "Sign out failed. Please retry."); }
  finally { loggingOut.current = false; setSigningOut(false); }
 }, []);
 if (!admin) return <main className="flex min-h-screen items-center justify-center px-6">
  <div role={error ? "alert" : "status"} className="space-y-4 text-center">
   <p>{error || "Verifying administrator session…"}</p>
   {error && <button className="rounded-md border px-4 py-2" onClick={() => setAttempt(n => n + 1)}>Retry</button>}
  </div>
 </main>;
 return <AdminSessionContext.Provider value={{ admin, signOut, signingOut, error }}>{children}</AdminSessionContext.Provider>;
}
