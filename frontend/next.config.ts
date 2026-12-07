import type { NextConfig } from "next";

function originOf(value: string | undefined, fallback: string): string {
  try {
    return new URL(value || fallback).origin;
  } catch {
    return fallback;
  }
}

function wsOriginOf(httpOrigin: string): string {
  if (httpOrigin.startsWith("https://")) return "wss://" + httpOrigin.slice(8);
  if (httpOrigin.startsWith("http://")) return "ws://" + httpOrigin.slice(7);
  return httpOrigin;
}

const apiOrigin = originOf(
  process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL,
  "https://dhibix-api.edgicode.com",
);
const apiWsOrigin = wsOriginOf(apiOrigin);
const serverOrigin = originOf(process.env.NEXT_PUBLIC_SERVER_BASE_URL, "https://server.edgicode.com");
const accountsOrigin = originOf(
  process.env.NEXT_PUBLIC_ACCOUNTS_BASE_URL || process.env.NEXT_PUBLIC_EDGICODE_ACCOUNTS_URL,
  "https://accounts.edgicode.com",
);

const canonicalApiOrigin = "https://dhibix-api.edgicode.com";
const canonicalApiWsOrigin = "wss://dhibix-api.edgicode.com";
const connectSources = Array.from(
  new Set([
    "'self'",
    apiOrigin,
    apiWsOrigin,
    canonicalApiOrigin,
    canonicalApiWsOrigin,
    serverOrigin,
    accountsOrigin,
  ]),
).join(" ");

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self'",
      `connect-src ${connectSources}`,
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
