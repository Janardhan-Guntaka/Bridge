# Database Architecture & Security Review

_Snapshot of the schema after migrations `20250630000001`–`20250630000005`, hardening `20260815221511` (006), and hardening `20260822000001`–`20260822000004` (007–010, shipped 2026-08-22 to the `bridge-test` Supabase project). Product roles: every account is a **user**; **Host** = `events.poster_id` for that ping; **Joiner** = `event_likes` then `event_members` after confirm. There is no static Local/Newcomer identity._

**2026-08-22 update:** Migrations 007–010 close SEC-01 through SEC-05, SEC-09 through SEC-14, SEC-17, SEC-18, SEC-21, and the SEC-08 `handle_new_user` residual — see the per-issue notes and the updated index below. All closures were manually verified against `bridge-test` (protected-column writes, self-confirm, recursive RLS, occupancy double-count, trust/report replay, block enforcement — project ref `auzoaohgczrjglwxrnnm`). Deployed via Supabase MCP for now; switch to the Supabase CLI before a teammate joins or before the production cutover (tracked in `continuous_plan.md`).

Related: [ARCHITECTURE.md](./ARCHITECTURE.md) · [README.md](./README.md) · [continuous_plan.md](./continuous_plan.md)

---

## Current Database Architecture

### Tables

Dependency order: `profiles` → `events` → `event_likes` → `event_members` → `chats` → `messages` → `push_tokens` → `meetup_reactions` → `reports` → `user_blocks` → `reconnect_suggestions` → `notifications` → `audit_log`.

| Table | Purpose | Notable columns |
|-------|---------|-----------------|
| `profiles` | 1:1 with `auth.users` | `display_name`, `avatar_url`, `bio`, `interests[]`, `trust_score` (0–150, default 100), `no_show_count`, `cooldown_until`, `location` geography |
| `events` | Ephemeral pings | `poster_id` (Host), `title`, `description`, `category`, `activity_emoji`, `location`, `place_name`, `starts_at`, `expires_at` (required), `max_spots`, `spots_filled`, `status` |
| `event_likes` | Interest queue | unique `(event_id, user_id)`, `status`, optional unique `idempotency_key` |
| `event_members` | Confirmed Joiners | unique `(event_id, user_id)`, `joined_at` |
| `chats` | 1:1 with event after first confirm | unique `event_id` |
| `messages` | Chat messages | `chat_id`, `sender_id`, `body` |
| `push_tokens` | Expo device tokens | unique `(user_id, token)`, `platform` in `ios\|android\|web` |
| `meetup_reactions` | Post-meetup ratings | unique `(event_id, from_user_id, to_user_id)`, `reaction` |
| `reports` | User reports | `reporter_id`, `reported_id`, optional `event_id`, `reason`, `status`, `admin_notes` |
| `user_blocks` | Block list | unique `(blocker_id, blocked_id)`, `blocker_id <> blocked_id` |
| `reconnect_suggestions` | Weekly reconnect | unique `(user_id, suggested_user_id, event_id)`, `expires_at` |
| `notifications` | In-app inbox | `type`, `title`, `body`, `data` jsonb, `read_at` |
| `audit_log` | Admin/system actions | `actor_id`, `action`, `target_type`, `target_id`, `metadata` |

View: `profiles_public` — omits `trust_score`, `no_show_count`, `cooldown_until`. Clients can still `SELECT` the base `profiles` table (see SEC-01).

### Relationships

```
auth.users 1──1 profiles
profiles 1──* events (poster_id = Host)
events 1──* event_likes
events 1──* event_members
events 1──1 chats
chats 1──* messages
profiles 1──* messages (sender_id)
profiles 1──* push_tokens
events 1──* meetup_reactions
profiles ── meetup_reactions (from_user_id, to_user_id)
profiles ── reports (reporter_id, reported_id)
events 0──* reports
profiles ── user_blocks (blocker_id, blocked_id)
profiles ── reconnect_suggestions
profiles 1──* notifications
profiles 0──* audit_log (actor_id, ON DELETE SET NULL)
```

FKs generally `ON DELETE CASCADE` except `reports.event_id` / `reconnect_suggestions.event_id` (`SET NULL`) and `audit_log.actor_id` (`SET NULL`).

### Enums

| Enum | Values |
|------|--------|
| `event_status` | `open`, `full`, `cancelled`, `completed` |
| `like_status` | `liked`, `invited`, `declined`, `confirmed` |
| `reaction_type` | `attended`, `no_show`, `great` |
| `report_status` | `pending`, `confirmed`, `dismissed` |
| `notification_type` | `invite`, `spot_confirmed`, `event_reminder`, `rating_prompt`, `reconnect`, `report_update`, `general` |

No `user_type` enum (removed from the intended model; 001 never creates it after the Host/Joiner cleanup).

### Indexes

| Index | On |
|-------|----|
| `profiles_location_idx` | GIST `profiles.location` |
| `events_location_idx` | GIST `events.location` |
| `events_starts_at_idx` | `events.starts_at` |
| `events_status_idx` | `events.status` |
| `events_poster_id_idx` | `events.poster_id` |
| `events_location_expires_idx` | GIST `(location, expires_at)` via `btree_gist` |
| `events_live_expires_idx` | `expires_at` WHERE status IN (`open`, `full`) |
| `event_likes_*` | `event_id`, `user_id`, `status` |
| `event_members_*` | `event_id`, `user_id` |
| `messages_chat_id_idx` | `(chat_id, created_at)` |
| `push_tokens_user_id_idx` | `user_id` |
| `meetup_reactions_*` | `event_id`, `to_user_id` |
| `reports_status_idx`, `reports_reported_id_idx` | |
| `user_blocks_blocker_id_idx` | |
| `reconnect_suggestions_user_id_idx` | |
| `notifications_user_id_idx` | `(user_id, created_at DESC)` |
| `audit_log_created_at_idx` | `created_at DESC` |

### Triggers

| Trigger | Table | Function |
|---------|-------|----------|
| `profiles_updated_at` | `profiles` BEFORE UPDATE | `set_updated_at()` |
| `events_updated_at` | `events` BEFORE UPDATE | `set_updated_at()` |
| `on_auth_user_created` | `auth.users` AFTER INSERT | `handle_new_user()` SECURITY DEFINER |
| `events_check_full` | `events` BEFORE UPDATE OF `spots_filled` | `check_event_full()` — `open` → `full` when filled |
| `event_likes_updated_at` | `event_likes` | `set_updated_at()` |
| `push_tokens_updated_at` | `push_tokens` | `set_updated_at()` |

No trigger prevents Hosts from editing `trust_score`, `spots_filled`, `expires_at`, or `status` via RLS UPDATE.

### RLS

RLS is enabled on all product tables including `audit_log` (006: deny-all for `anon`/`authenticated`; service_role bypasses).

| Table | Policies (summary) |
|-------|-------------------|
| `profiles` | SELECT own; SELECT `USING (true)` (all columns); UPDATE own with no column restriction |
| `events` | SELECT all; INSERT/UPDATE/DELETE when `poster_id = auth.uid()`; UPDATE has no column restriction |
| `event_likes` | SELECT own or Host; INSERT own; UPDATE own (any `status`) |
| `event_members` | SELECT self, Host, **or any member of same event** (self-referential — SEC-03). No user INSERT/UPDATE/DELETE policies |
| `chats` | SELECT Host or member |
| `messages` | SELECT/INSERT Host or member; INSERT requires `sender_id = auth.uid()` |
| `push_tokens` | CRUD own |
| `meetup_reactions` | SELECT from/to or any member of event; INSERT if `from_user_id = auth.uid()` and inserter is a member (Host not automatically a member) |
| `reports` | INSERT/SELECT as reporter only |
| `user_blocks` | SELECT/INSERT/DELETE as blocker |
| `reconnect_suggestions` | SELECT own |
| `notifications` | SELECT/UPDATE own (UPDATE not limited to `read_at`) |
| `audit_log` | RLS enabled; deny-all for `anon`/`authenticated`; DML revoked from those roles (006) |

### RPC functions

All listed functions are `SECURITY DEFINER` with `search_path = public` unless noted.

| Function | Intended caller | Behavior |
|----------|-----------------|----------|
| `get_feed_candidates(lat, lng, radius_km, category)` | service_role (Vercel feed) | Open pings with `expires_at > now()`, PostGIS `ST_DWithin`, no LIMIT |
| `create_event_ping(...)` | service_role | Inserts ping; JWT `auth.uid()` wins over `p_host_id`; service_role may pass `p_host_id` |
| `confirm_event_spot(event_id, user_id)` | service_role | Atomic lock, expiry/invite/cooldown checks, member + like + `spots_filled++`, first-join chat + system message. JWT `auth.uid()` wins over `p_user_id` |
| `get_queue_with_trust(event_id, poster_id)` | service_role + authenticated | Trust warnings if caller is Host (`auth.uid() = poster_id`); service_role must still match `p_poster_id` |
| `expire_events()` | pg_cron / service_role | `status = completed` where TTL elapsed and status `open`/`full` |
| `apply_trust_decay()` | service_role | +5 trust (cap 150) if no `no_show` in 30 days |
| `apply_no_show_penalty(user_id)` | service_role | −15 trust, increment `no_show_count`, 14-day cooldown at ≥3 |
| `apply_attended_bonus(user_id)` | service_role | +10 trust (cap 150) |
| `apply_report_penalty(user_id, actor_id, report_id)` | service_role | −20 trust, mark report confirmed, write audit |

006 revokes `EXECUTE` from `PUBLIC`/`anon`/`authenticated` on these RPCs, then grants `service_role` (and `authenticated` only on `get_queue_with_trust`). Default privileges in `public` also revoke future `EXECUTE` from `PUBLIC`/`anon`/`authenticated`. Trigger function `handle_new_user` was not included.

### Cron jobs

| Job | Schedule | Action |
|-----|----------|--------|
| Postgres `pg_cron` `bridge-expire-events` | `*/5 * * * *` | `SELECT public.expire_events()` |
| Vercel `/api/cron/reminders` | every 15 min | Push for events with `starts_at` in a 15-minute window ~1h out |
| Vercel `/api/cron/ratings` | every 30 min | Push + notifications for `completed` events whose `starts_at` is ~90–120 min ago |
| Vercel `/api/cron/trust-decay` | monthly (`0 0 1 * *`) | `apply_trust_decay()` |
| Inngest `reconnect.weekly` | Monday 10:00 | Reconnect suggestions |

### Realtime usage

`ALTER PUBLICATION supabase_realtime ADD TABLE` for `messages` and `events` (spot counter / chat). RLS still applies to Realtime for authenticated clients. `events` SELECT is public, so **anon can subscribe to all event row changes**, including `spots_filled`, location, and Host id.

---

## Migration Summary

### `20250630000001_extensions_profiles_events.sql`

- **Added:** PostGIS, uuid-ossp, pgcrypto; `event_status`; `profiles`; `events`; `profiles_public`.
- **Logic:** Host is `poster_id`. Users have no static role. `spots_filled <= max_spots`.
- **Functions/triggers:** `set_updated_at`, `handle_new_user` (DEFINER), `check_event_full`.
- **Security:** RLS on both tables. `profiles_select_public` is `USING (true)` so trust fields are readable. Own-row UPDATE has no column list, so users can write `trust_score` / `no_show_count` / `cooldown_until`. Host UPDATE/DELETE on events is unrestricted by column.

### `20250630000002_likes_members_chats.sql`

- **Added:** `like_status`; `event_likes`, `event_members`, `chats`, `messages`, `push_tokens`; Realtime on `messages` and `events`.
- **Logic:** Unique like and membership per user/event. One chat per event.
- **Functions/triggers:** updated_at on likes and push tokens.
- **Security:** Likers can UPDATE their like to any status (including `confirmed`) without Host invite. `event_members` SELECT policy queries `event_members` again (recursive RLS). No member INSERT for JWT users (confirm is meant to go through RPC / service role). Messages allowed whenever Host or member, with no event-status or TTL check.

### `20250630000003_trust_moderation_notifications.sql`

- **Added:** reaction/report/notification enums; reactions, reports, blocks, reconnect, notifications, audit_log.
- **Logic:** Reports default `pending` (no auto trust change). Blocks cannot self-block.
- **Security:** Blocks are stored but **never consulted** by feed/like/confirm/chat RPCs. Reaction SELECT leaks all event reactions to any member; INSERT does not require `to_user_id` to be Host or Joiner; Host is often not in `event_members` so Host cannot insert reactions. Notifications UPDATE is not limited to `read_at`. `audit_log` has no RLS enablement and no policies.

### `20250630000004_sql_functions.sql`

- **Added:** Baseline RPCs: feed, confirm, queue-with-trust, trust decay/bonus/penalty, report penalty.
- **Important logic:** Confirm locks event row (`FOR UPDATE`), requires `invited`, increments `spots_filled` even if member insert hits `ON CONFLICT DO NOTHING`. Queue exposes `trust_score` to callers who pass a valid `p_poster_id`.
- **Security:** All DEFINER. Grants to `service_role`; confirm and queue also `authenticated`. No `auth.uid()` binding on `p_user_id` / `p_poster_id`. Trust helpers have no event/report uniqueness. `apply_report_penalty` does not validate pending report, matching `reported_id`, or actor.

### `20250630000005_ephemeral_ttl.sql`

- **Added:** `expires_at`, `activity_emoji`; GiST `(location, expires_at)`; `expire_events` + pg_cron; rewrite of feed/confirm/queue; `create_event_ping`.
- **Important logic:** Feed filters `expires_at > now()`. Confirm rejects expired pings. First confirm inserts a chat message attributed to `poster_id`. Duration 15–480 minutes on create.
- **Security:** `create_event_ping` trusts `p_host_id`. Feed RPC still unbounded (no LIMIT, SQL radius not capped). Cron expiry is eventually consistent (up to 5 minutes). Chat system message impersonates Host. `GRANT EXECUTE` still does not revoke PUBLIC.

### `20260815221511_revoke_public_bind_uid.sql` (006)

- **Added:** Identity binding on create/confirm/queue; `EXECUTE` revoke from `PUBLIC`/`anon`/`authenticated`; default-privilege revoke; `audit_log` RLS + deny-all policy + client DML revoke.
- **Logic:** JWT `auth.uid()` always wins over client-supplied host/joiner/poster ids. `service_role` (Vercel) may still pass those ids after API `requireAuth`.
- **Security:** Closes client RPC impersonation and PUBLIC EXECUTE on product DEFINER functions. Occupancy, trust ledger, like-status machine, and column-safe RLS are unchanged (007–009).

---

## Known Issues

### SEC-01 — Profile trust/moderation fields exposed or editable

- **Severity:** High
- **Affected:** `profiles` policies `profiles_select_public`, `profiles_update_own`; view `profiles_public` (unused by force)
- **Problem:** Architecture says trust is hidden except Host queue. Table SELECT is `USING (true)`, so any role that can read `profiles` sees `trust_score`, `no_show_count`, `cooldown_until`. UPDATE own allows those columns too.
- **Failure/attack:** User reads everyone’s trust. User sets `trust_score = 150` and `no_show_count = 0` via Supabase client (app is designed for direct SDK CRUD).
- **Recommended fix:** Drop public SELECT on `profiles`; grant SELECT on `profiles_public` only (or column-level privileges). UPDATE trigger or policy: `NEW.trust_score = OLD.trust_score` (and same for `no_show_count`, `cooldown_until`) unless `auth.role() = 'service_role'`.
- **Status:** resolved in 007. `profiles_select_public` dropped; non-owner reads go through `profiles_public`. A `BEFORE UPDATE` trigger (`protect_profile_trust_columns`) resets `trust_score`/`no_show_count`/`cooldown_until` to `OLD.*` unless the executing role has `rolbypassrls` (`postgres`/`service_role`) — see the `is_trusted_writer()` note under SEC-02.

### SEC-02 — Event Host protected-field updates

- **Severity:** High
- **Affected:** `events` `events_update_own`
- **Problem:** Host may UPDATE any column: `spots_filled`, `max_spots`, `status`, `expires_at`, `location`, `poster_id` (WITH CHECK still requires they remain Host).
- **Failure/attack:** Host sets `expires_at` far in the future to dodge TTL; sets `status = completed` to fire meetup jobs early; sets `spots_filled = 0` after filling; cancels then reopens.
- **Recommended fix:** Restrict Host updates to title/description/place_name/emoji/category (or split “safe” vs service-only columns). TTL and status only via `expire_events` / service role.
- **Status:** resolved in 007, corrected in a follow-up. A `BEFORE UPDATE` trigger (`protect_event_protected_columns`) resets `spots_filled`/`status`/`expires_at`/`max_spots`/`poster_id`/`location`/`starts_at` to `OLD.*` for untrusted writers; Host keeps write access to title/description/place_name/category/activity_emoji. **Note:** the first version of this trigger checked `auth.role() = 'service_role'`, which is only set for connections carrying a service-role JWT claim — it silently reverted `expire_events()`'s and `confirm_event_spot()`'s own writes when exercised outside a real PostgREST service-role request (both run as `SECURITY DEFINER`, owned by `postgres`, with no JWT claim of their own). Caught via manual testing before rollout. Fixed by keying off `is_trusted_writer()`, which checks `rolbypassrls` on `current_user` instead (true for `postgres`/`service_role`/`supabase_admin` — exactly the roles that own our DEFINER functions and run pg_cron — false for `anon`/`authenticated`, the only roles PostgREST uses for real end-user requests). The same helper backs the `profiles` and `notifications` protection triggers.

### SEC-03 — `event_members` recursive RLS

- **Severity:** Medium
- **Affected:** `event_members_select_participant`
- **Problem:** Policy `EXISTS (SELECT 1 FROM event_members em WHERE em.event_id = event_members.event_id AND em.user_id = auth.uid())` queries the same table under RLS, which can recurse or fail with “infinite recursion detected in policy”.
- **Failure/attack:** Legitimate Joiner SELECT of fellow members errors; Host path still works via `events`. Chat/message policies that join `event_members` can fail similarly.
- **Recommended fix:** Security-definer helper `is_event_participant(event_id, uid)` that reads `event_members` with RLS bypass, or store membership in a table the policy does not recurse on.
- **Status:** resolved in 008. `is_event_participant(event_id, user_id)` added as a `SECURITY DEFINER` function (owned by `postgres`, exempt from `event_members`' own RLS); the policy's self-referential `EXISTS` subquery now calls this helper instead. Also reused by the SEC-13 reaction-participant check.

### SEC-04 — Self-confirmation / unrestricted like status

- **Severity:** High
- **Affected:** `event_likes` INSERT/UPDATE policies; intended flow vs `confirm_event_spot`
- **Problem:** Liker can INSERT `status = 'confirmed'` or UPDATE `liked` → `confirmed` without Host invite. Host cannot like via API, but can via SDK. No policy forbids Host liking own ping.
- **Failure/attack:** User confirms themselves, then if they also get a member row (direct insert is blocked by RLS, but they could confuse UI). More realistically: skip invite, set `invited` themselves, then call `confirm_event_spot`.
- **Recommended fix:** INSERT CHECK `status = 'liked'`. UPDATE: liker may only `declined`; Host (via policy on poster) may set `invited`; only DEFINER RPC may set `confirmed`. Forbid `user_id = events.poster_id`.
- **Status:** resolved in 007 (extended in 008/010). INSERT `WITH CHECK` now requires `status = 'liked'` and `user_id <> events.poster_id`; UPDATE `WITH CHECK` restricts the liker to `status = 'declined'` only. 008 added a live/TTL check to the INSERT policy (see SEC-18); 010 added a not-blocked check (see SEC-12). Invite/confirm remain reachable only via the Vercel routes / `confirm_event_spot` RPC.

### SEC-05 — Membership vs `spots_filled` consistency

- **Severity:** High
- **Affected:** `confirm_event_spot`
- **Problem:** `INSERT ... ON CONFLICT DO NOTHING` then always `spots_filled = spots_filled + 1`. Retry, double-call, or conflict still increments. No trigger keeping `spots_filled = COUNT(event_members)`.
- **Failure/attack:** Two confirms (RPC retry, or RPC + conflict) mark event `full` with fewer actual Joiners; later confirms fail `event_full` incorrectly. Reverse: Host lowers `spots_filled` (SEC-02) to overfill.
- **Recommended fix:** Increment only when insert row count = 1; or set `spots_filled` from `COUNT(*)` in the same transaction. Unique member constraint already exists.
- **Status:** resolved in 008. `confirm_event_spot` now checks `GET DIAGNOSTICS ... ROW_COUNT` after the `event_members` insert and only increments `spots_filled` when a row was actually added; a retried/duplicate confirm (already-`confirmed` like) short-circuits and returns the existing chat without touching `spots_filled`. Verified via two back-to-back RPC calls for the same user/event — `spots_filled` incremented once.

### SEC-06 — `confirm_event_spot` caller identity

- **Severity:** Critical
- **Affected:** `confirm_event_spot(p_event_id, p_user_id)`
- **Problem:** DEFINER does not require `p_user_id = auth.uid()`. Granted to `authenticated`. Vercel confirm passes JWT user, but any logged-in user can RPC-confirm **another** invited user (or themselves after SEC-04).
- **Failure/attack:** Attacker confirms victims onto a ping (fills spots, joins chats as them). Combined with PUBLIC EXECUTE, even broader.
- **Recommended fix:** Ignore `p_user_id`; use `auth.uid()`. Revoke from `PUBLIC`/`authenticated` if only Vercel service role should call it.
- **Status:** resolved in 006 (authenticated EXECUTE revoked; JWT path uses `auth.uid()`; Vercel `service_role` still passes JWT user id after `requireAuth`)

### SEC-07 — `get_queue_with_trust` caller identity

- **Severity:** High
- **Affected:** `get_queue_with_trust(p_event_id, p_poster_id)`
- **Problem:** Checks `events.poster_id = p_poster_id`, not `auth.uid() = poster_id`. Any authenticated user who knows a Host id + event id gets every liker’s **raw trust_score**.
- **Failure/attack:** Enumerate events (public SELECT) + Host ids; dump trust for the queue.
- **Recommended fix:** Require `auth.uid() = e.poster_id` (drop client-supplied poster id). Return `warning_tier` only, not numeric score, if product allows.
- **Status:** resolved in 006 (JWT callers must be Host via `auth.uid()`; numeric `trust_score` still returned to Host — product still wants Host-only visibility, not hiding the number from Host)

### SEC-08 — SECURITY DEFINER / PUBLIC EXECUTE privileges

- **Severity:** Critical
- **Affected:** All DEFINER RPCs in 004/005
- **Problem:** `GRANT EXECUTE TO service_role` (and some `authenticated`) does not `REVOKE FROM PUBLIC`. Default privileges typically leave EXECUTE for PUBLIC. Trust/report/expire/create/confirm become callable with forged arguments.
- **Failure/attack:** Anon or authenticated client calls `apply_attended_bonus`, `apply_report_penalty`, `create_event_ping` as another host, `expire_events`, `apply_trust_decay`.
- **Recommended fix:** `REVOKE ALL ON FUNCTION ... FROM PUBLIC;` then grant only `service_role` (and `authenticated` only where `auth.uid()` is enforced).
- **Status:** resolved in 006 for product RPCs listed in 004/005. Residual closed in 007: `REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated` (it's a trigger-only function; direct RPC invocation was never useful, but the default grant was still open).

### SEC-09 — Trust bonus and penalty idempotency

- **Severity:** High
- **Affected:** `apply_attended_bonus`, `apply_no_show_penalty`; Inngest `meetup.complete` (retries: 3)
- **Problem:** Functions take only `user_id`. No `(event_id, user_id)` ledger. Job retries re-apply +10/−15. Default path grants +10 if not marked no-show, including Host with zero Joiners.
- **Failure/attack:** Replay `meetup.complete` or call RPCs until trust is 150 or 0. Honest retries from Inngest skew scores.
- **Recommended fix:** `trust_events(event_id, user_id, kind)` unique; apply once per event. Idempotent meetup job.
- **Status:** resolved in 009. New `trust_adjustments(event_id, user_id, kind, delta)` table, unique on `(event_id, user_id, kind)`. `apply_attended_bonus`/`apply_no_show_penalty` now take `p_event_id` and insert into the ledger before adjusting `trust_score`/`no_show_count`, no-op on conflict. `inngest/functions/meetup-complete.ts` updated to pass `p_event_id`. Verified: calling either RPC twice for the same `(event_id, user_id)` only applies the delta once.

### SEC-10 — Report penalty validation / idempotency

- **Severity:** High
- **Affected:** `apply_report_penalty`
- **Problem:** No check that report exists, `status = pending`, `reported_id = p_user_id`. Re-calling confirmed reports subtracts another −20. `p_actor_id` is caller-supplied.
- **Failure/attack:** Anyone with EXECUTE confirms fake ids, stacks −20, or “confirms” a dismissed report.
- **Recommended fix:** `UPDATE reports SET status = confirmed WHERE id = p_report_id AND status = pending AND reported_id = p_user_id RETURNING`; abort if 0 rows. Actor from `auth.uid()` or service-only.
- **Status:** resolved in 009. `apply_report_penalty(p_report_id, p_user_id)` (dropped the old 3-arg signature) does exactly this `UPDATE ... WHERE status = 'pending' AND reported_id = p_user_id RETURNING`, returning `{success: false}` with no trust change / no audit row when 0 rows match. Actor is bound to `auth.uid()` inside the function (see SEC-11). Verified: calling it twice on the same report only deducts trust once.

### SEC-11 — Audit actor identity

- **Severity:** Medium
- **Affected:** `apply_report_penalty`, webhook `audit_log` insert (`report_created` with null actor)
- **Problem:** `actor_id` is a parameter, not `auth.uid()`. Webhook inserts audit without actor. Clients could insert into `audit_log` if grants exist (SEC-16).
- **Failure/attack:** Forged admin identity in audit; unaudited report spam.
- **Recommended fix:** Set `actor_id = auth.uid()` inside DEFINER; webhook uses a system actor constant. Deny client INSERT on `audit_log`.
- **Status:** resolved in 009 (client INSERT on `audit_log` denied since 006). `apply_report_penalty` no longer takes `p_actor_id`; it binds `actor_id := auth.uid()` internally (NULL for service-role/cron calls, which is an accepted "system" sentinel — `audit_log.actor_id` is nullable with `ON DELETE SET NULL`).

### SEC-12 — Block enforcement

- **Severity:** Medium
- **Affected:** `user_blocks` vs feed, likes, invite, confirm, messages, reconnect
- **Problem:** Blocks persist but no RPC, policy, or API filters blocked users.
- **Failure/attack:** Blocked user still likes, appears in feed, is invited, chats, gets reconnect suggestions.
- **Recommended fix:** Helper `not_blocked(a, b)` in like INSERT, feed candidates, message INSERT, confirm, reconnect generation.
- **Status:** partially resolved in 010. `not_blocked(a, b)` helper added and enforced in `event_likes` INSERT and `get_feed_candidates` (now takes `p_user_id`; `api/feed.ts` passes the authenticated caller's id and bypasses the shared cache for authenticated requests, since block-filtering is per-viewer). Verified: a blocked poster's pings drop out of the blocker's feed and the blocker can no longer like them, with no effect on other viewers. Not yet enforced on `messages` INSERT, `confirm_event_spot`, or reconnect-suggestion generation — deferred (lower risk once invite/confirm requires a prior mutual like).

### SEC-13 — Reaction privacy and participant validation

- **Severity:** Medium
- **Affected:** `meetup_reactions` RLS
- **Problem:** Any member SELECTs all reactions for the event (including ratings of others). INSERT only checks inserter is a member, not that `to_user_id` is Host or Joiner; self-reactions allowed. Host often cannot INSERT because Host is not in `event_members`.
- **Failure/attack:** Gossip of no-show marks; rate random UUIDs; Host cannot rate Joiners through RLS.
- **Recommended fix:** SELECT only own outgoing, or aggregate. CHECK `to_user_id` in `{poster} ∪ members` and `<> from_user_id`. Treat Host as participant.
- **Status:** resolved in 010. SELECT narrowed to own outgoing/incoming only (`from_user_id = auth.uid() OR to_user_id = auth.uid()`). INSERT `WITH CHECK` now requires `to_user_id <> from_user_id` and both `from_user_id`/`to_user_id` to each be the event's Host or a confirmed member (via `is_event_participant`, SEC-03's helper) — Host now counts as an implicit participant on both sides.

### SEC-14 — Notification update permissions

- **Severity:** Low
- **Affected:** `notifications_update_own`
- **Problem:** Owner can UPDATE `title`, `body`, `type`, `data`, not only `read_at`.
- **Failure/attack:** Local UI spoofing; little server impact unless other users read those rows (they cannot).
- **Recommended fix:** Trigger: only `read_at` may change.
- **Status:** resolved in 007. A `BEFORE UPDATE` trigger (`protect_notification_columns`) resets `user_id`/`type`/`title`/`body`/`data`/`created_at` to `OLD.*` for untrusted writers (same `is_trusted_writer()` helper as SEC-02), leaving only `read_at` owner-writable.

### SEC-16 — Audit log protection

- **Severity:** High
- **Affected:** `audit_log` (RLS not enabled)
- **Problem:** Comment claims service role only. Without `ENABLE ROW LEVEL SECURITY`, table grants to `anon`/`authenticated` (Supabase default) allow read/write of the audit trail.
- **Failure/attack:** Wipe or forge audit rows; read all admin actions.
- **Recommended fix:** `ENABLE ROW LEVEL SECURITY` with no policies for `anon`/`authenticated` (service_role bypasses RLS). Revoke INSERT/UPDATE/DELETE from those roles.
- **Status:** resolved in 006

### SEC-17 — Feed pagination / radius / coordinate validation

- **Severity:** Medium
- **Affected:** `get_feed_candidates`; `/api/feed` Zod
- **Problem:** SQL has no `LIMIT`/`OFFSET`. `p_radius_km` unbounded in SQL (API caps 100). Lat/lng not checked in SQL. DEFINER + PUBLIC EXECUTE allows scanning a large radius. Redis caches 30s per geo-grid; cache key ignores auth, so one viewer’s ranked feed (including interest scoring) can be served to another in the same grid.
- **Failure/attack:** Expensive PostGIS scans; scrape all open pings; cross-user cache leak of ranked scores.
- **Recommended fix:** Clamp lat/lng/radius in SQL; hard LIMIT; include user id (or skip personalization) in cache key.
- **Status:** resolved in 010. `get_feed_candidates` now clamps `p_radius_km` to `[1,100]`, validates lat/lng ranges, adds `LIMIT 200` with a stable tiebreak (`ORDER BY expires_at, distance_km, id`). Cache leak fixed in `api/feed.ts`: authenticated requests (which get block-filtered, per-viewer results) bypass the shared Redis cache entirely; only anonymous requests use it.

### SEC-18 — TTL enforcement

- **Severity:** Medium
- **Affected:** `expires_at`, `expire_events`, like/invite/message policies
- **Problem:** Feed and confirm check TTL. Direct `event_likes` INSERT and message INSERT do not. Host can UPDATE `expires_at` (SEC-02). Cron runs every 5 minutes, so expired pings stay `open` until then. Architecture previously claimed “events never auto-complete”; 005 added pg_cron.
- **Failure/attack:** Like/chat on expired ping; Host extends TTL; 5-minute window of “dead but open” pings.
- **Recommended fix:** CHECK/trigger: reject likes/messages when `expires_at <= now()` or status not live. Don’t allow Host to edit `expires_at`. Optional tighter cron.
- **Status:** resolved in 007/008. Host can no longer edit `expires_at` (SEC-02). `is_event_live(event_id)` helper added; `event_likes` INSERT and `messages` INSERT both reject writes when the parent event isn't `open`/`full` and unexpired. 5-minute cron granularity is an accepted eventual-consistency window, not tightened.

### SEC-19 — Completed-event chat behavior

- **Severity:** Low
- **Affected:** `messages_insert_member`, `messages_select_member`
- **Problem:** Chat policies ignore `events.status` and `expires_at`.
- **Failure/attack:** Participants keep chatting (and Realtime-broadcasting) after completion; may be intended, but rating/trust jobs assume meetup ended.
- **Recommended fix:** Allow SELECT after complete; INSERT only while `open`/`full` and `expires_at > now()`.
- **Status:** unresolved

### SEC-20 — `create_event_ping` host identity

- **Severity:** Critical
- **Affected:** `create_event_ping(p_host_id, ...)`
- **Problem:** DEFINER inserts `poster_id = p_host_id` with no `auth.uid()` check. Granted to `service_role`; PUBLIC EXECUTE likely remains.
- **Failure/attack:** Create pings as any user; spam geo feed; impersonate Host.
- **Recommended fix:** `p_host_id := auth.uid()` or require `auth.uid() = p_host_id`. Revoke PUBLIC. Keep service_role-only if only Vercel creates pings.
- **Status:** resolved in 006 (authenticated EXECUTE revoked; JWT path uses `auth.uid()`; Vercel `service_role` still passes JWT user id after `requireAuth`)

### SEC-21 — System-generated message attribution

- **Severity:** Low
- **Affected:** `confirm_event_spot` first-join `INSERT INTO messages ... sender_id = v_event.poster_id`
- **Problem:** Automated “Ping is live…” appears as a Host message.
- **Failure/attack:** Social engineering (looks like Host spoke); Host cannot distinguish system vs self. Not a privilege escalation.
- **Recommended fix:** `sender_id` nullable + `is_system` flag, or a dedicated system profile.
- **Status:** resolved in 010. `messages.sender_id` is now nullable, `is_system boolean NOT NULL DEFAULT false` added with `CHECK (is_system OR sender_id IS NOT NULL)`. `confirm_event_spot`'s auto-generated "Ping is live..." message now inserts `sender_id = NULL, is_system = true` instead of impersonating the Host.

### SEC-22 — Cron idempotency

- **Severity:** Medium
- **Affected:** `expire_events`; Vercel reminders/ratings/trust-decay; Inngest meetup.complete
- **Problem:** `expire_events` is idempotent on status (`open`/`full` → `completed`) but each UPDATE can re-fire webhooks if retried. Reminders/ratings select by time window with **no “already notified” flag** — overlapping cron ticks duplicate pushes. `apply_trust_decay` +5 every invocation (monthly cron + manual). Meetup complete retries re-apply trust (SEC-09).
- **Failure/attack:** Duplicate rating pushes; inflated/deflated trust; users spammed.
- **Recommended fix:** `notifications` unique `(user_id, type, event_id)` or `events.reminder_sent_at` / `ratings_sent_at`. Trust decay ledger by month. Meetup completion lock.
- **Status:** partially resolved in 009/010. Trust decay is now idempotent per calendar month via `trust_decay_log(user_id, period)` (009); meetup-complete's trust bonus/penalty replay is fixed via SEC-09's ledger. `events.reminder_sent_at`/`ratings_sent_at` columns added (010) but **not yet wired up** — `api/cron/reminders.ts`/`ratings.ts` still select by time window only; filtering on these columns is deferred to the Vercel-phase work.

---

## Hardening Plan

Do **not** edit applied migrations `001`–`010`. Add new files under `supabase/migrations/` for anything further.

### Migration 006 — Privileges and identity (`20260815221511_revoke_public_bind_uid.sql`) — **shipped**

- `REVOKE ALL ON FUNCTION` for every DEFINER RPC `FROM PUBLIC`.
- Grant `EXECUTE` only to `service_role` except functions that must be user-callable.
- `confirm_event_spot`: use `auth.uid()` as joiner; drop trusted `p_user_id` or require equality.
- `get_queue_with_trust`: require `auth.uid() = poster_id`; stop trusting `p_poster_id` alone.
- `create_event_ping`: `poster_id = auth.uid()` when `auth.role() <> 'service_role'`, or service_role-only.
- Enable RLS on `audit_log`; revoke DML from `anon`/`authenticated`.

### Migration 007 — Column-safe RLS (`20260822000001_column_safe_rls.sql`) — **shipped**

- Replaced `profiles` public SELECT with `profiles_public`; owner keeps full-column SELECT.
- Trigger (`protect_profile_trust_columns`): untrusted writers cannot change `trust_score`, `no_show_count`, `cooldown_until`.
- Trigger (`protect_event_protected_columns`): Host `events` UPDATE whitelist (title/description/place_name/category/activity_emoji only).
- `event_likes`: INSERT `status = 'liked'` only, no self-like of own ping; liker's UPDATE restricted to self-`declined`.
- Trigger (`protect_notification_columns`): only `read_at` updatable by owner.
- Closed the SEC-08 `handle_new_user` PUBLIC EXECUTE residual.
- **Correction applied post-ship:** the protection triggers initially keyed off `auth.role() = 'service_role'`, which silently broke `expire_events()`/`confirm_event_spot()` (no JWT context = treated as untrusted). Fixed to check `rolbypassrls` on `current_user` via a shared `is_trusted_writer()` helper instead — see the SEC-02 note.

### Migration 008 — Confirm and occupancy (`20260822000002_occupancy_participant_fix.sql`) — **shipped**

- `confirm_event_spot`: increment `spots_filled` only on successful new `event_members` insert (checked via `GET DIAGNOSTICS ROW_COUNT`); duplicate/retried confirms no-op.
- Recursion-safe `is_event_participant()` helper; `event_members` SELECT policy rewritten to use it.
- `is_event_live()` helper; `event_likes`/`messages` INSERT reject writes on expired/non-live events.

### Migration 009 — Trust and reports ledger (`20260822000003_trust_ledger.sql`) — **shipped**

- `trust_adjustments(event_id, user_id, kind)` unique ledger; `apply_attended_bonus`/`apply_no_show_penalty` take `p_event_id`, no-op on duplicate.
- `trust_decay_log(user_id, period)`; `apply_trust_decay` idempotent per calendar month.
- `apply_report_penalty(p_report_id, p_user_id)`: pending-row `UPDATE ... RETURNING`, binds actor to `auth.uid()`, no-ops if 0 rows matched.
- `inngest/functions/meetup-complete.ts` updated to pass `p_event_id` to the trust RPCs.

### Migration 010 — Blocks, reactions, feed bounds (`20260822000004_blocks_reactions_feed_bounds.sql`) — **shipped**

- `not_blocked()` helper enforced in `event_likes` INSERT and `get_feed_candidates` (new `p_user_id` param); `api/feed.ts` passes the caller's id and skips the shared cache for authenticated requests.
- Reaction CHECK: target is Host or a confirmed member, never self; Host counts as participant. SELECT narrowed to own outgoing/incoming.
- `get_feed_candidates`: clamped coordinates/radius, `LIMIT 200`, stable order.
- System messages: `is_system` + nullable `sender_id` (SEC-21).
- `events.reminder_sent_at`/`ratings_sent_at` columns added for SEC-22 (not yet wired into the cron routes — Vercel-phase work).

### After migrations — done

- `types/supabase.ts` regenerated from the `bridge-test` project.
- `api/feed.ts` and `inngest/functions/meetup-complete.ts` updated for the new RPC signatures (`p_user_id`, `p_event_id`).
- `continuous_plan.md` tracks current deployment state (replaced the stale `STATUS.md`).
- Manual verification of every closure above run against `bridge-test` (project ref `auzoaohgczrjglwxrnnm`) — not an automated test suite. Adding privilege-revoke/uid-binding/occupancy/trust-replay tests is still open work for whenever CI is set up.

---

## Issue index

| ID | Severity | Status |
|----|----------|--------|
| SEC-01 | High | resolved (007) |
| SEC-02 | High | resolved (007, corrected) |
| SEC-03 | Medium | resolved (008) |
| SEC-04 | High | resolved (007/008/010) |
| SEC-05 | High | resolved (008) |
| SEC-06 | Critical | resolved (006) |
| SEC-07 | High | resolved (006) |
| SEC-08 | Critical | resolved (006, 007) |
| SEC-09 | High | resolved (009) |
| SEC-10 | High | resolved (009) |
| SEC-11 | Medium | resolved (006, 009) |
| SEC-12 | Medium | partially resolved (010 — feed + likes only) |
| SEC-13 | Medium | resolved (010) |
| SEC-14 | Low | resolved (007) |
| SEC-16 | High | resolved (006) |
| SEC-17 | Medium | resolved (010) |
| SEC-18 | Medium | resolved (007/008) |
| SEC-19 | Low | unresolved |
| SEC-20 | Critical | resolved (006) |
| SEC-21 | Low | resolved (010) |
| SEC-22 | Medium | partially resolved (009 decay/trust; 010 columns only, cron filtering pending) |

**Still open after 007–010:** SEC-19 (completed-event chat behavior — unchanged), SEC-12's messages/confirm/reconnect enforcement, and SEC-22's cron-side reminder/rating dedup filtering. None of these block a college-scale v1 launch on their own; revisit alongside the Vercel-phase work.
