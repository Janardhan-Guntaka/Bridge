# Setup

Getting Bridge running from a fresh clone. Should take ~20 minutes, most of it spent creating accounts.

If you only want to understand the system rather than run it, read [CLAUDE.md](./CLAUDE.md) and [ARCHITECTURE.md](./ARCHITECTURE.md) instead.

---

## 1. Prerequisites

| Tool | Why | Install |
|---|---|---|
| Node.js 20+ | Both workspaces | https://nodejs.org |
| Vercel CLI | `npm run dev` **is** `vercel dev` — the API will not start without it | `npm i -g vercel` |
| Supabase CLI | Migrations and type generation | https://supabase.com/docs/guides/cli |
| Expo Go app | Running the mobile app on a phone | App Store / Play Store |

Accounts you'll need: **Supabase** (database + auth), **Upstash** (Redis — see the warning in step 3), and eventually **Inngest** (background jobs, skippable at first).

---

## 2. Install dependencies

This is a monorepo with **two separate installs**. Running `npm install` at the root does *not* install the mobile app's dependencies.

```bash
npm install            # backend: api/, lib/, inngest/, schemas/
cd mobile && npm install && cd ..   # the Expo app
```

> **Never import across the two.** The root workspace holds the Supabase service-role key; anything it exports could carry that key into the app bundle. Shared types come from `types/supabase.ts`, which Metro is configured to reach via `watchFolders`.

---

## 3. Environment variables

Two templates, two destinations. Copy both, then fill them in — each variable has a comment saying where to find its value.

```bash
cp .env.example .env                    # backend
cp mobile/.env.example mobile/.env      # Expo app
```

Both `.env` files are gitignored. **Never commit real values.**

Some notes that will save you time:

- **Upstash is not optional.** It looks like it only powers a cache, but `checkIdempotency()` in `lib/redis.ts` throws when the `UPSTASH_*` vars are missing, and every mutating route runs it whenever the client sends an `Idempotency-Key` header — which the mobile app always does. Skip Upstash and `/api/events/create`, `/like`, and `/confirm` all return 500.
- **The service-role key bypasses all Row Level Security.** It is full admin access. Ask a teammate for it directly rather than sharing it over chat or email, and never put it in `mobile/.env`.
- **Everything in `mobile/.env` is public.** `EXPO_PUBLIC_*` variables are inlined into the app bundle at build time. Treat that file as world-readable.
- **`CRON_SECRET` and `ADMIN_BASIC_AUTH` fail closed.** If unset, those routes return 401 silently rather than complaining that config is missing — so a blank value looks like a broken endpoint.
- **Inngest can wait.** Without it, `/api/health` reports `queue: down`, which is expected. Feed, the ping lifecycle, and chat all work; only background jobs (push, trust scoring) are inert.

---

## 4. Database

**The database is hosted on Supabase. We do not run a local Postgres stack** — no Docker, no `supabase start`. Setting `SUPABASE_URL` and the keys in step 3 is all the API needs.

The schema lives in `supabase/migrations/` and is append-only — add a new migration, never edit an applied one.

Link the CLI to the project once, so type generation knows where to look:

```bash
npm run db:link      # select the project when prompted
npm run db:types     # regenerate types/supabase.ts — run after any schema change
```

> ⚠️ **Do not run `supabase db push`.** The hosted project has migrations applied that have no matching file in `supabase/migrations/` — 15 applied remotely, 10 files on disk. A push would treat the 10 local files as unapplied and try to re-create schema that already exists. Recovering those five files is the top item in `continuous_plan.md`; until it's done, schema changes go through review rather than the CLI.

Because everyone shares one hosted database, **your test data is visible to your teammates** and their changes affect you. Be deliberate about what you write.

---

## 5. Run it

**Backend** (from the repo root):

```bash
npm run dev          # vercel dev → http://localhost:3000/api/*
```

Check it came up:

```bash
curl http://localhost:3000/api/health
```

You want `supabase: up` and `redis: up`. `queue: down` is fine until Inngest is configured.

**Mobile** (from `mobile/`):

```bash
npm run start        # expo start
```

Then press `i` for the iOS simulator, `a` for Android, or scan the QR code with Expo Go.

If the app opens on a **"Missing env"** screen, `mobile/.env` is absent or incomplete — the app guards on this deliberately rather than failing mysteriously later.

---

## 6. Pointing the app at the API

This is the most common source of "the app loads but nothing works". `EXPO_PUBLIC_API_URL` must be reachable *from the device*, which is not the same as reachable from your laptop:

| Running on | Use |
|---|---|
| iOS simulator | `http://localhost:3000` |
| Android emulator | `http://10.0.2.2:3000` — `localhost` means the emulator itself |
| Physical phone | `http://<your-LAN-IP>:3000`, e.g. `http://192.168.1.42:3000` |
| Deployed | `https://<your-project>.vercel.app` |

Your laptop and phone must be on the same network. Plain `http://` to a LAN IP also needs a cleartext-traffic exemption on a physical device.

Restart the Expo dev server after editing `mobile/.env` — these values are inlined at build time, not read at runtime.

---

## 7. Before you commit

```bash
npm run typecheck              # root
cd mobile && npm run typecheck # app
```

There is **no test suite and no linter** configured yet. `typecheck` is the only automated check, so run both.

Sanity-check that no secret is staged:

```bash
git status
git ls-files | grep env        # should only ever list the two .example files
```

---

## Troubleshooting

**`/api/events/*` returns 500** — almost always missing `UPSTASH_*`. See step 3.

**Cron routes return 401** — `CRON_SECRET` is blank, or your `Authorization: Bearer <secret>` doesn't match it.

**Stuck in a loop on the onboarding screen** — your `profiles` row is missing, so the update writes 0 rows and returns no error. Known bug, tracked in `continuous_plan.md`. Workaround: insert the row manually.

**Signed out every time you reopen the app on Android** — SecureStore fails above ~2048 bytes and a Supabase session often exceeds that. Known bug, tracked in `continuous_plan.md`.

**Feed is empty** — expected on an empty database, and pings expire. Create one from the app, or check `expires_at` on existing rows: `pg_cron` flips anything past its TTL to `completed` every 5 minutes.

**Types don't match the database** — run `npm run db:types` and restart TypeScript.
