"use client";
import { useEffect, useState } from "react";
import { loginURL } from "../../lib/admin-auth";

export default function AuthPage() {
 const [target, setTarget] = useState<string | null>(null);
 useEffect(() => { setTarget(loginURL(new URL("/", window.location.origin).href)); }, []);
 return <main className="flex min-h-screen items-center justify-center px-6">
  <div className="space-y-6 text-center">
   <h1 className="text-2xl font-semibold">Administrator sign-in</h1>
   {target && <a href={target} className="inline-block rounded-md border px-4 py-2">Sign in with Edgicode</a>}
  </div>
 </main>;
}
