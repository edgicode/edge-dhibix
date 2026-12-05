# Admin Panel and Website

Two independent Next.js + Tailwind applications:

- `admin-panel`: requested routes, username/password auth UI, header and responsive sidebar (menu button on small screens).
- `website`: Homepage, Releases, Docs and Status routes.

Run either app from its directory with `npm install` and `npm run dev`.
Both default to port 3000, so run them separately or configure different ports.

The auth form is visual only; authentication logic is not connected.
