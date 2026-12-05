'use client';
import Link from "next/link";
import { useState } from "react";
import { AdminSessionProvider, useAdminSession } from "../../components/admin-session";
const nav = [["Dashboard","/"],["Tenants","/tenants"],["Fleet","/fleet"],["Releases","/releases"],["Analytics","/analytics"],["User analytics","/analytics/users"],["Tenant analytics","/analytics/tenants"],["Billing analytics","/analytics/billing"],["Billing","/billing"],["System","/system"],["Audit","/audit"],["Notifications","/notifications"],["Broadcasts","/broadcasts"]];
export default function AdminLayout({ children }: { children: React.ReactNode }) {
 return <AdminSessionProvider><AdminShell>{children}</AdminShell></AdminSessionProvider>;
}
function AdminShell({ children }: { children: React.ReactNode }) {
 const { admin, signOut, signingOut, error } = useAdminSession();
 const [open,setOpen]=useState(false);
 return <div className="min-h-screen">
  <header className="fixed inset-x-0 top-0 z-30 flex h-16 items-center border-b border-slate-200 bg-white px-5">
   <button aria-label="Toggle menu" onClick={()=>setOpen(!open)} className="mr-4 rounded p-2 text-xl md:hidden">☰</button>
   <div className="font-semibold tracking-tight">Admin Panel</div><div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 text-sm text-slate-500">
    <span className="max-w-32 truncate" title={admin.username}>{admin.username}</span>
    <span className="rounded border border-slate-200 px-2 py-1 text-xs">{admin.role}</span>
    <button disabled={signingOut} onClick={() => void signOut()} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-50">{signingOut ? "Signing out…" : "Sign Out"}</button>
   </div>
  </header>
  {open && <button aria-label="Close menu overlay" onClick={()=>setOpen(false)} className="fixed inset-0 z-20 bg-black/30 md:hidden" />}
  <aside className={`${open?"translate-x-0":"-translate-x-full"} fixed bottom-0 left-0 top-16 z-20 w-64 overflow-y-auto border-r border-slate-200 bg-white p-4 transition-transform md:translate-x-0`}>
   <nav className="space-y-1">{nav.map(([label,href])=><Link key={href} href={href} onClick={()=>setOpen(false)} className="block rounded-md px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-100">{label}</Link>)}</nav>
  </aside>
  <main className="min-h-screen pt-16 md:pl-64"><div className="p-6 md:p-8">{error && <p role="alert" className="mb-4">{error}</p>}{children}</div></main>
 </div>;
}
