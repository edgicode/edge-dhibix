# Dhibix internal administration

Sign-in is owned by https://company-admin.edgicode.com. The admin shell fetches
`GET /api/v1/admin/auth/me` with credentials before showing protected content.
Unauthenticated sessions redirect to central login with the complete current URL
encoded in `next`. Authorization failures and connectivity errors show Retry,
not a login loop. Sessions revalidate on focus and every 30 seconds while visible.

## Configuration

Copy `.env.example` to `.env.local`. `NEXT_PUBLIC_API_BASE_URL` is the product API
origin (without `/api/v1`); `NEXT_PUBLIC_CENTRAL_SERVER_URL` is the central server.
Run `bun install`, `bun run dev -- --port 3001`, or `bun run build`.

Deploy on `https://admin-dhibix.edgicode.com`.
The central server sets `edgicode_admin_at` as an HttpOnly cookie on `.edgicode.com`
with path `/api/v1/admin`; no token is read or saved in browser storage.
The product backend uses its existing `M2M_SERVICE_ID`, `M2M_KEY_ID`,
`M2M_ALGORITHM=RS256`, and `M2M_PRIVATE_KEY` to verify that cookie centrally.
Missing credentials fail closed. Only `super_admin`, `admin`, and `auditor`
are accepted; auditors cannot change data. Tenant-user auth remains unchanged.

Set product `CORS_ORIGINS` to exact allowed origins, including the product admin
and user panels. Credentialed wildcard origins are not supported. For Sentinel,
explicit HTTP origins are permitted only for loopback hosts with a port.
For local panels add `http://localhost:3001`; a production `.edgicode.com` cookie
is NOT sent to a localhost API. Use a local central server/cookie or an HTTPS
`.edgicode.com` development host for the full sign-in flow.

Sign Out calls the existing central `POST /api/v1/admin/auth/logout`, which
revokes the session and clears its HttpOnly cookie, then opens `/auth`.
Configure the central server's CORS/CSRF allowlist to include this admin origin;
a failure stays visible and is never presented as a successful sign-out.
Existing positive backend verification results expire after at most 30 seconds,
so other tabs/products may retain cached authorization briefly after revocation.

Feature pages remain as they were; this change wires admin authentication only.
Regression checks: `bun test tests/admin-auth.test.ts` and backend `go test ./...`.
