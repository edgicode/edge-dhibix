# Repository guidance

- Keep internal admin routes under /api/v1/admin behind m2m.Client.AdminMiddleware, separate from tenant-user and static-token auth; central human-admin sessions are the only accepted identity.
- Admin panels verify credentials through the product admin/me endpoint and revoke sessions through central logout; the HttpOnly domain cookie must never be copied into browser storage.
