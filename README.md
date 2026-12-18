# Freelance OS

Self-hosted client, project, invoice and expense manager for solo freelancers. Node.js + Express + SQLite backend with JWT auth, serving a single-file frontend (dashboard, pipeline, GST invoicing, expenses, tasks, dark mode).

## Run locally

```bash
npm install
JWT_SECRET=change-this-to-a-long-random-string npm start
```

Open http://localhost:3000, create an account, done. Data lives in `freelance-os.db` (SQLite) next to `server.js`.

## Environment variables

| Variable     | Required        | Default              | Notes                                             |
|--------------|-----------------|----------------------|---------------------------------------------------|
| `JWT_SECRET` | yes, in prod    | random per boot      | Long random string. Without it, logins die on every restart. |
| `PORT`       | no              | `3000`               |                                                   |
| `DB_PATH`    | no              | `./freelance-os.db`  | Point at a persistent disk in production.         |

Generate a secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

## Deploy (Render / Railway)

1. Push this folder to a GitHub repo.
2. Create a new Web Service from the repo. Build: `npm install`. Start: `npm start`.
3. Set `JWT_SECRET` in the environment settings.
4. **Attach a persistent disk** and set `DB_PATH` to a path on it (e.g. `/data/freelance-os.db`). Without this, the free-tier filesystem is wiped on every redeploy and your data goes with it.

## API

The bundled UI uses two endpoints:

- `GET /api/sync` — full state for the signed-in user
- `PUT /api/sync` — replace full state (transactional)

For integrations (n8n, scripts, a future mobile app) there's also a normalized REST API. All routes require `Authorization: Bearer <token>`.

- `POST /api/auth/register` · `POST /api/auth/login` → `{ token }`
- `GET /api/auth/me`
- `GET|PUT|DELETE /api/clients[/:id]`
- `GET|PUT|DELETE /api/projects[/:id]`
- `GET|PUT|DELETE /api/invoices[/:id]`
- `GET|PUT|DELETE /api/expenses[/:id]`
- `GET|PUT|DELETE /api/tasks[/:id]`
- `GET|PUT /api/settings`
- `GET /api/health`

`PUT` on an entity upserts by id (client-generated string ids). Example:

```bash
curl -X PUT http://localhost:3000/api/invoices/abc123 \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"number":"INV-005","subtotal":15000,"gst":18,"status":"sent","due":"2026-08-01"}'
```

## What's implemented

- Email + password auth (bcrypt), 30-day JWT sessions, rate-limited auth endpoints
- Per-user data isolation enforced at the query level (composite primary keys on `user_id`)
- SQLite in WAL mode, transactional full-state saves
- Security headers, JSON body limits, payload sanity caps
- Static frontend served from `public/` — login screen, auto-save to the server, sign out

## Honest limitations

- No password reset flow (add email sending if you open this to real users)
- No HTTPS handling — the host (Render/Railway/nginx) should terminate TLS
- Full-state sync is last-write-wins; fine for one person, not for teams editing simultaneously
- SQLite is perfect for hundreds of users, not tens of thousands
