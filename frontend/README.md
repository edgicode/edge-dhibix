# Server Admin Dashboard

Next.js App Router dashboard for Edgicode Server Admin. The package uses Next.js 16, React 19 and TypeScript.

## Development

```bash
cp .env.example .env.local
npm install
npm run dev
```

The development server listens on port 3000. Configure `NEXT_PUBLIC_API_URL` to point to the API origin.

## Validation and production build

```bash
npm run lint
npm run build
npm start
```

The `lint` script currently runs TypeScript validation with `tsc --noEmit`.

## Security boundaries

- Browser code must not contain agent tokens, SSH credentials, private keys or backend secrets.
- Frontend route visibility is not authorization; the API must enforce access for every server-scoped operation.
- Treat terminal tickets as short-lived, single-use credentials. Do not persist them.
- Keep API origin, WebSocket behavior and origin validation aligned with the deployment proxy configuration.

See [../docs/API.md](../docs/API.md) and [../docs/SECURITY.md](../docs/SECURITY.md).
