# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Bridge — spontaneous social **Pings** for students: ephemeral, TTL-driven meetups. A Host creates a ping (emoji + duration), others like it, the Host invites Joiners, and a small group (2–6) confirms and meets IRL before `expires_at`. Roles are **per-ping, not static identity** — Host = `events.poster_id`, Joiner = a confirmed `event_members` row. There is no persistent Local/Newcomer user type.

This is an npm workspace monorepo: `api/`, `lib/`, `inngest/`, `schemas/`, `types/`, `supabase/` at the root form the backend; `mobile/` is a separate Expo/React Native workspace. **Never import from `mobile/` into the root workspace or vice versa** — the root holds the Supabase service-role key and must never reach the app bundle.

For full system design, database schema/RLS/RPC details, and the running list of known security issues (SEC-01–SEC-22, most closed as of migrations 007–010), see [ARCHITECTURE.md](./ARCHITECTURE.md), [DATABASE_ARCHITECTURE_SECURITY_REVIEW.md](./DATABASE_ARCHITECTURE_SECURITY_REVIEW.md), and [continuous_plan.md](./continuous_plan.md) — read the security review before touching schema, RLS, or RPCs. `continuous_plan.md` is the living status doc (it replaced `STATUS.md`, which was stale and has been deleted); [SETUP.md](./SETUP.md) covers getting the stack running.

## Commands

Root workspace (backend):
```
npm install
npm run dev          # vercel dev — serves api/* at localhost:3000
npm run typecheck    # tsc --noEmit (also `npm run build`, same command)
npm run db:start     # supabase start (local Postgres/Auth/Realtime/Studio)
npm run db:reset     # supabase db reset — applies all migrations in supabase/migrations/
npm run db:types     # supabase gen types typescript --local > types/supabase.ts
```
There is no test suite or lint script currently configured.

Mobile workspace (`mobile/`):
```
cd mobile
npm run start         # expo start
npm run ios / android # expo start --ios / --android
npm run typecheck
```

## Architecture

**Split responsibility, not a typical CRUD backend:** the mobile app calls the Supabase SDK **directly** for most reads and a couple of narrow writes (auth, chat message inserts, the `get_queue_with_trust` RPC). Everything else — feed ranking, creating/liking/inviting/confirming a ping, webhooks — goes through Vercel functions in `api/`, which use the **service-role** Supabase client (`lib/supabase-server.ts` → `getSupabaseServer()`) and therefore bypass RLS. This split matters when reasoning about security: RLS policies protect the direct-SDK paths; the Vercel routes are trusted and do their own `requireAuth()` checks (`lib/auth-middleware.ts`) instead.

**Database is the source of truth for correctness-critical logic.** Atomic operations (spot confirmation, ping creation, trust scoring, report resolution) are `SECURITY DEFINER` Postgres functions in `supabase/migrations/`, not application code — e.g. `confirm_event_spot()` does the invite check, cooldown check, capacity check, member insert, and first-join chat creation in one locked transaction. When changing this behavior, edit the SQL function, not `api/events/confirm.ts` (which is a thin wrapper).

**Identity binding pattern in RPCs:** every `SECURITY DEFINER` function that acts on behalf of a user resolves the acting id as `auth.uid()` first, falling back to a client-supplied id (`p_user_id`/`p_host_id`) *only* when the caller is `service_role`. Never trust a client-supplied id directly — follow this pattern for any new RPC.

**Trusted-writer distinction uses `rolbypassrls`, not JWT claims.** Column-protection triggers (e.g. `protect_event_protected_columns` on `events`) that block direct client writes to server-managed columns check `is_trusted_writer()` (`rolbypassrls` on `current_user` — true for `postgres`/`service_role`/`supabase_admin`, false for `anon`/`authenticated`). They deliberately do **not** check `auth.role() = 'service_role'`, because that JWT claim is absent for pg_cron jobs and for `SECURITY DEFINER` functions invoked without a service-role JWT on the connection — an earlier version of this logic silently broke `expire_events()` and `confirm_event_spot()`'s own writes this way. Keep this in mind before adding a new protected-column trigger.

**Migrations are append-only.** Do not edit applied migration files (currently `001`–`010`); add a new migration instead. Naming so far: `YYYYMMDDHHMMSS_description.sql`.

**Ephemeral TTL model:** every ping has `expires_at` (required); `pg_cron` runs `expire_events()` every 5 minutes to flip `open`/`full` → `completed`. Application code (feed queries, confirm checks) also checks `expires_at` directly rather than relying solely on `status`, since cron has up to a 5-minute lag.

**Feed ranking** (`lib/scorers.ts` + `lib/ranker.ts`) is pure-function, TTL-first: `score = ttl×0.40 + distance×0.30 + interests×0.20 + spots×0.10`, favoring pings with less time left. The candidate set comes from the `get_feed_candidates` Postgres RPC (PostGIS `ST_DWithin`, block-filtered, radius-clamped, `LIMIT 200`); ranking/scoring happens in TypeScript, not SQL.

**Feed caching is viewer-aware.** `api/feed.ts` caches anonymous requests in Redis (`lib/redis.ts`, 30s TTL, keyed by rounded geo-grid + category) but **bypasses the cache entirely for authenticated requests**, because block-filtering (`not_blocked()` in the RPC) is per-viewer and a shared cache would leak one user's filtered feed to another in the same grid cell.

**Trust score system** lives almost entirely in SQL (`apply_attended_bonus`, `apply_no_show_penalty`, `apply_trust_decay`, `apply_report_penalty` + the `trust_adjustments`/`trust_decay_log` ledger tables that make them idempotent against Inngest retries). Trust score is hidden from users generally — only exposed to a Host via `get_queue_with_trust`, which requires `auth.uid() = poster_id`. Never expose raw `trust_score`/`no_show_count`/`cooldown_until` outside that path; `profiles_public` (not `profiles`) is what non-owners should read.

**Background jobs** (`inngest/functions/`) react to DB webhooks routed through `api/webhooks/supabase.ts`: `meetup.complete` (fires on an event reaching `status = completed`, applies trust deltas per participant, sends rating prompts), `push.send` (Expo push, cleans up dead tokens), `reconnect.weekly` (cron, suggests reconnecting with past meetup members).

**Idempotency:** all mutating Vercel routes accept an `Idempotency-Key` header, checked/set via `lib/redis.ts`'s `checkIdempotency()` (24h TTL) before doing any writes.

**Zod schemas** (`schemas/api.ts`) are the single validation point for every API route's request body; keep request/response shapes there rather than re-validating ad hoc in handlers.
