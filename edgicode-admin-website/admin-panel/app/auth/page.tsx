export default function AuthPage() {
  return <main className="min-h-screen flex items-center justify-center bg-slate-100 px-4">
    <form className="w-full max-w-sm rounded-xl bg-white p-8 shadow-sm">
      <h1 className="mb-6 text-2xl font-semibold">Sign in</h1>
      <label className="mb-2 block text-sm font-medium" htmlFor="username">Username</label>
      <input id="username" name="username" autoComplete="username" className="mb-5 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-slate-500" />
      <label className="mb-2 block text-sm font-medium" htmlFor="password">Password</label>
      <input id="password" name="password" type="password" autoComplete="current-password" className="mb-6 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-slate-500" />
      <button type="submit" className="w-full rounded-md bg-slate-900 px-4 py-2.5 font-medium text-white">Sign in</button>
    </form>
  </main>;
}
