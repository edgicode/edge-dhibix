import { NextRequest, NextResponse } from "next/server";

/**
 * Per-tab multi-account routing: every Edge Dhibix page lives under /u/:index.
 * Unprefixed app routes (like /, /dashboard, /servers) redirect to /u/0/...
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const match = pathname.match(/^\/u\/(\d{1,2})(?:\/.*)?$/);
  if (!match) {
    const target = req.nextUrl.clone();
    target.pathname = `/u/0${pathname === "/" ? "" : pathname}`;
    target.search = search;
    const res = NextResponse.redirect(target, 307);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  }

  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!api/|oauth/|auth/|\\.well-known/|_next/|.*\\.[a-zA-Z0-9]+$).*)"],
};
