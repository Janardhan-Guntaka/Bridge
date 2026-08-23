# Bridge

Spontaneous **Pings** — TTL-driven meetups with dynamic **Host** / **Joiner** roles (no static Local/Newcomer identities).

This repo is a monorepo: Supabase schema, Vercel API routes, and Inngest jobs at the root, plus an Expo mobile app in `mobile/`.

**New here? Start with [SETUP.md](./SETUP.md)** — clone to running app.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for full system design.

Database architecture, RLS, cron, and security review: [DATABASE_ARCHITECTURE_SECURITY_REVIEW.md](./DATABASE_ARCHITECTURE_SECURITY_REVIEW.md).

## Prerequisites

- Node.js 20+
- [Supabase CLI](https://supabase.com/docs/guides/cli)
- [Vercel CLI](https://vercel.com/docs/cli) (`npm i -g vercel`)
- Upstash Redis account
- Inngest account

## Quick start

### 1. Install dependencies

```bash
npm install                          # backend
cd mobile && npm install && cd ..    # Expo app (separate install)
```

### 2. Environment variables

```bash
cp .env.example .env
cp mobile/.env.example mobile/.env
```

Each variable is commented with where to find its value. Note that Upstash is
required, not optional — see [SETUP.md](./SETUP.md) for why.

### 3. Link the Supabase project

The database is **hosted** — there is no local Postgres stack. Point the CLI at
the project once:

```bash
npm run db:link
```

### 4. Generate TypeScript types (after schema changes)

```bash
npm run db:types    # regenerates types/supabase.ts from the linked project
```

> ⚠️ Do **not** run `supabase db push` yet. The hosted project has migrations
> applied that have no matching file in `supabase/migrations/`, so a push would
> try to re-apply schema that already exists. See `continuous_plan.md`.

### 5. Run API locally

```bash
npm run dev
```

API routes are served at `http://localhost:3000/api/*`.

## Project structure

```
api/           Vercel serverless handlers
lib/           Shared server logic (never import from mobile/)
inngest/       Background job definitions
schemas/       Zod validation
supabase/      Migrations and local config
types/         Generated Supabase types
mobile/        Expo app (deferred)
```

## API endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/feed` | Optional JWT | Ranked live pings (TTL-filtered, Redis 30s) |
| POST | `/api/events/create` | JWT + idempotency | Host creates ping (`duration_minutes` → `expires_at`) |
| POST | `/api/events/like` | JWT + idempotency | Like a ping |
| POST | `/api/events/invite` | JWT (Host) | Invite a Joiner |
| POST | `/api/events/confirm` | JWT (Joiner) | Confirm spot (atomic RPC) |
| POST | `/api/webhooks/supabase` | Webhook secret | DB change receiver → Inngest |
| GET | `/api/health` | None | Health check |
| GET | `/api/cron/reminders` | CRON_SECRET | Reminder push |
| GET | `/api/cron/ratings` | CRON_SECRET | Rating prompt push |
| GET | `/api/cron/trust-decay` | CRON_SECRET | Monthly trust recovery |
| GET | `/api/admin/reports` | Basic auth | Pending reports queue |
| * | `/api/inngest` | Inngest signing | Job serve handler |

## Testing the ping flow

1. Create two users via Supabase Auth.
2. User A (Host) creates a ping via `POST /api/events/create` with `duration_minutes`.
3. User B likes via `POST /api/events/like`.
4. User A invites via `POST /api/events/invite`.
5. User B confirms via `POST /api/events/confirm`.
6. Verify `event_members` + `chats` rows; first confirm seeds a Host chat message.
7. After `expires_at`, pg_cron sets `status=completed` → webhook → `bridge/meetup.complete`.

## Deployment checklist

### Supabase

- [ ] Create project in `us-east-1`
- [ ] Run `supabase db push` or link and push migrations
- [ ] Confirm `pg_cron` job `bridge-expire-events` is scheduled
- [ ] Enable Realtime on `messages` and `events`
- [ ] Configure DB webhooks → `POST /api/webhooks/supabase` (include UPDATE on `events`)
- [ ] Set webhook secret in Vercel env

### Vercel

- [ ] Deploy from this repo
- [ ] Set all env vars from `.env.example`
- [ ] Verify cron jobs in `vercel.json` are active
- [ ] Point Inngest app to `/api/inngest`

### Upstash

- [ ] Create Redis database
- [ ] Add REST URL and token to Vercel env

### Inngest

- [ ] Create app, link signing key and event key
- [ ] Sync functions from `/api/inngest`

### Observability (optional, wire at deploy)

- [ ] Sentry DSN
- [ ] Axiom token
- [ ] PostHog API key
- [ ] BetterUptime ping on `/api/health`

## SQL functions

| Function | Purpose |
|----------|---------|
| `create_event_ping` | Host creates ephemeral ping with TTL |
| `get_feed_candidates` | PostGIS feed of live (`expires_at > now()`) pings |
| `confirm_event_spot` | Atomic Joiner confirmation + chat creation |
| `get_queue_with_trust` | Host queue with trust warnings |
| `expire_events` | Completes expired pings (pg_cron every 5 min) |
| `apply_trust_decay` | Monthly +5 recovery |

## Trust score rules

- Start: 100, max: 150, min: 0
- +10 attended, -15 no-show, -20 admin-confirmed report
- +5 monthly recovery (no recent no-shows)
- 3 no-shows → 14-day cooldown
