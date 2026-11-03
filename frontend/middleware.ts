import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Static assets and internal next paths are always allowed
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname === "/favicon.ico" ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get("server_admin_token")?.value;

  // Root redirect
  if (pathname === "/") {
    if (!token) {
      return NextResponse.redirect(new URL("/auth", request.url));
    }
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // Public authentication paths
  if (
    pathname === "/auth" ||
    pathname === "/auth/passkey" ||
    pathname === "/auth/update-password" ||
    pathname === "/auth/change-password" ||
    pathname === "/update-password" ||
    pathname === "/change-password"
  ) {
    return NextResponse.next();
  }

  // All other pages require authentication
  if (!token) {
    const fullPath = pathname + search;
    const authUrl = new URL("/auth", request.url);
    authUrl.searchParams.set("next", fullPath);
    return NextResponse.redirect(authUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for static files:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
