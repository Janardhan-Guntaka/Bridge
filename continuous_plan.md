# Continuous Plan

Living status and roadmap for Bridge. Replaces the old `STATUS.md`, which had drifted badly out of date (it claimed `mobile/` was an empty placeholder when the app is in fact fully built).

**Last updated:** 2026-08-22 — first commit after the Supabase migration.

Read alongside [CLAUDE.md](./CLAUDE.md) (architecture rules), [ARCHITECTURE.md](./ARCHITECTURE.md) (system design), [DATABASE_ARCHITECTURE_SECURITY_REVIEW.md](./DATABASE_ARCHITECTURE_SECURITY_REVIEW.md) (SEC-01–SEC-22), and [SETUP.md](./SETUP.md) (getting it running).

---

## Where we actually are

| Area | State |
|---|---|
| Database schema | ✅ Built and applied to hosted Supabase (`bridge-test`, ref `auzoaohgczrjglwxrnnm`, us-east-1) |
| RLS, RPCs, triggers, pg_cron | ✅ Built. 15 migrations applied |
| `api/` — 12 Vercel routes | ✅ Written, ⚠️ **never run end-to-end** |
| `inngest/` — 3 background jobs | ✅ Written, ⚠️ never run |
| `mobile/` — Expo SDK 52 app | ✅ 14 screens fully implemented, ⚠️ never run (deps not installed) |
| Auth | ✅ Email + password. ❌ Google OAuth and phone OTP claimed in ARCHITECTURE.md but not built |
| Deployment | ❌ Nothing deployed. Vercel project not linked |
| Tests / lint | ❌ None. `typecheck` is the only automated check |
| Observability | ❌ Sentry/Axiom/PostHog named in docs, no code |

The headline: **a lot is built, and almost none of it has been executed.** The immediate priority is proving the API works against the hosted database, not writing new features.

---

## Immediate next steps

1. ✅ Env templates + `SETUP.md` so two people can onboard
2. ✅ First git commit and push
3. ⬜ Backend `.env` — needs an **Upstash account** (blocking, see B1) and the service-role key
4. ⬜ Run `vercel dev`, test all 12 routes, prove the full ping lifecycle: create → like → invite → confirm
5. ⬜ Install `mobile/` deps, run the app against local API, test login end-to-end
6. ⬜ Then: deploy decision (see Open decisions)

---

## Blockers

**B1 — Upstash Redis is required, not optional.**
`checkIdempotency()` in `lib/redis.ts:48` calls `getRedis()` *outside* its try/catch, and that throws when `UPSTASH_*` is unset. Every mutating route runs it whenever the client sends an `Idempotency-Key` header — which `mobile/lib/api.ts` always does. Without an Upstash account, `/api/events/create`, `/like`, and `/confirm` all return 500. `cacheGet`/`cacheSet` swallow errors; this one doesn't.
→ Either create the account, or make `checkIdempotency` degrade gracefully like the cache functions do.

**B2 — Vercel CLI not installed.** `npm run dev` *is* `vercel dev`. `npm i -g vercel`.

---

## Known bugs

Ordered by severity. None of these are configuration problems.

### High

**1. `api/cron/reminders.ts` can never fire.**
It queries for events with `starts_at` 45–60 minutes in the *future*, but `create_event_ping` sets `starts_at = now()`. The route was written for a scheduled-event model that the TTL ping model replaced. Reminders have never worked and never will as written.
→ Rewrite against `expires_at` — "your ping expires in N minutes" is the meaningful reminder now.

**2. Duplicate rating prompts.**
`inngest/functions/meetup-complete.ts` inserts `rating_prompt` notifications on completion, and `api/cron/ratings.ts` inserts them again for completed events. Users get two prompts per meetup.
→ Pick one owner. The Inngest path is event-driven and more precise; the cron is the redundant half.

**3. Onboarding can loop forever.**
`mobile/app/onboarding.tsx` does `profiles.update().eq("id", user.id)`. If the profile row doesn't exist, this updates 0 rows and returns **no error** — `refreshProfile()` yields null, `Gate` redirects back to onboarding, forever, with no feedback to the user.
→ Use upsert, and surface an error when the write affects no rows.

**4. Android sessions likely lost on restart.**
`mobile/lib/supabase.ts:14` only `console.warn`s when a value exceeds 2048 bytes, but Android SecureStore genuinely *fails* above that, and a Supabase session JSON containing a JWT routinely exceeds it. Users get silently signed out.
→ Chunk the value across multiple SecureStore keys.

### Medium

**5. SEC-22 cron dedup is half-built.** Migration 010 added `events.reminder_sent_at` / `ratings_sent_at` with a comment saying the filtering lands in the Vercel phase. Neither cron route reads or writes them, so crons re-notify on every run within their window.

**6. `checkIdempotency` is not atomic and marks too early.** It does `get` then `set nx` (two round trips — concurrent duplicates can both pass), and marks the key *before* the write succeeds, so a request that fails mid-write returns `{duplicate: true}` on retry having never written anything.
→ Single atomic `set nx`, and only mark after the write commits.

**7. No rate limiting.** `ARCHITECTURE.md` claims sliding-window rate limits; `lib/redis.ts` has no limiter. Every route is unthrottled.

**8. Admin moderation has no write half.** `apply_report_penalty()` exists in SQL (migration 009) but nothing calls it. `/api/admin/reports` is read-only, so reports can be viewed but never actioned.

**9. `meetup.complete` over-grants trust.** Awards +10 to every participant not explicitly reacted `no_show` — including people nobody reacted to at all. Attendance is assumed rather than confirmed.

### Low

**10. Invite sends no push** — only an in-app `notifications` row, unlike the confirm and message paths which go through Inngest.
**11. Secrets compared with `===`** in `verifyBasicAuth` / `verifyCronSecret` — not constant-time.
**12. `mobile/lib/types.ts` hand-mirrors `schemas/api.ts`** request/response shapes with nothing enforcing the match. These will drift.
**13. `useChatList` selects all `chats` with no user filter** — correctness rests entirely on RLS.
**14. `app/index.tsx` always redirects to sign-in**, so a signed-in cold start flashes the auth screen.
**15. Mixed package managers** — `package-lock.json` and `pnpm-workspace.yaml` both present.
**16. No-op rewrite** in `vercel.json`: `/api/inngest` → `/api/inngest`.

---

## Technical debt

**Migration drift — highest-priority debt.**
The hosted project has **15** applied migrations; `supabase/migrations/` has **10** files. Five were pushed via MCP and never written to disk:

- `revoke_public_bind_uid` was split remotely into `..._privileges` + `..._functions`
- `fix_confirm_event_spot_privileges`
- `advisor_cleanup`
- `advisor_cleanup_legacy_search_path`
- `fix_protect_triggers_use_bypassrls` ← the `rolbypassrls` fix CLAUDE.md documents at length, with **no file backing it**

The migration files therefore no longer describe the hosted schema. Concretely: `supabase db push` is **unsafe to run** — it would treat all 10 local files as unapplied and try to re-create objects that already exist. Recover the SQL from `supabase_migrations.schema_migrations` into real files that match the remote versions, then `db push` becomes usable again for all future changes.

Until that's fixed, schema changes have no safe CLI path — they go through MCP or the dashboard, which is how the drift happened in the first place. This is why it's the top debt item.

**No seed data**, and no local stack to seed — the team works against one shared hosted database, so test rows are visible to everyone.

**Migration naming is inconsistent** — the first five use a `YYYYMMDD00000N` counter, the rest real timestamps. Ordering still works.

---

## Security follow-ups

From the live database linter, not yet addressed:

- **ERROR** — `profiles_public` is a SECURITY DEFINER view, so it enforces the *creator's* RLS rather than the querying user's. CLAUDE.md designates this view as what non-owners read, which makes it worth a careful look.
- **WARN** — `is_trusted_writer` has a mutable `search_path`.
- **WARN** — `get_queue_with_trust`, `is_event_live`, `is_event_participant`, and `not_blocked` are SECURITY DEFINER and directly callable by `authenticated` via `/rest/v1/rpc/`.
- **WARN** — leaked-password protection is disabled in Supabase Auth.

Still open from the security review: SEC-19 (completed-event chat behavior), SEC-12 (block enforcement on messages/confirm/reconnect), SEC-22 (cron dedup — bug #5 above).

---

## Feature roadmap

Once the lifecycle is proven working end-to-end:

**Tier 1 — needed to be usable**
- Push notification registration (the `push_tokens` table and Inngest job exist; the app never registers a token, so no push can ever be delivered)
- Ratings / no-show reaction UI (`meetup_reactions` table exists, no screen writes to it)
- Report + block UI (backend exists, no client entry point)
- Ping cancel / early-complete for hosts

**Tier 2 — retention**
- Profile editing
- Reconnect suggestions surface (weekly job writes them; nothing displays them)
- Map view of nearby pings
- Deep links beyond the `bridge://` scheme

**Tier 3 — growth**
- Google OAuth + phone OTP (claimed in docs, not built)
- Onboarding polish
- Analytics

---

## Open decisions

1. **Deployment target for the frontend** — the app is Expo/React Native. Options: deploy `api/` only and test through the app; also export Expo web to Vercel for browser testing; or build a separate Next.js web client. *Deferred.*
2. **Test vs prod Supabase** — `bridge-test` is currently the only project and holds test rows. A `bridge-prod` cutover needs the migration drift resolved first. *Deferred.*
3. **Rate limiting** — build it, or drop the claim from `ARCHITECTURE.md`.
4. **CI** — no tests exist. At minimum, typecheck on PR.
