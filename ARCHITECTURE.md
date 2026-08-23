# Bridge — Architecture Reference

## What we're building
Spontaneous social **Pings** for students — ephemeral, TTL-driven meetups.
Core mechanic: Host creates a ping (emoji + duration) → others like it → Host invites Joiners → small group meets IRL before `expires_at`.

Roles are **per session**, not static identity:
- **Host** = `events.poster_id` (creator)
- **Joiner** = confirmed `event_members` row

## Stack
- **Mobile**: React Native + Expo SDK 52 + expo-router v3 (iOS + Android)
- **Database**: Supabase PostgreSQL (us-east-1) with PostGIS + pg_cron
- **Auth**: Supabase Auth (email, Google OAuth, phone OTP)
- **Realtime**: Supabase Realtime (WebSocket for chat + live spot counter)
- **Storage**: Supabase Storage (Cloudflare CDN for images)
- **API/Compute**: Vercel Edge Functions (feed ranking, create/invite/confirm, webhooks)
- **Job Queue**: Inngest (push notifications, post-meetup processing, retry logic)
- **Cache + Rate Limit**: Upstash Redis (feed cache 30s TTL, sliding window rate limits)
- **Push**: Expo Push API (free, handles iOS APNs + Android FCM)
- **Maps**: Google Maps API (Places Autocomplete, Geocoding)
- **Errors**: Sentry (mobile + API)
- **Logs**: Axiom (structured JSON from Vercel)
- **Analytics**: PostHog (6 core product events)
- **Uptime**: BetterUptime (60s ping on /api/health)

## Key design decisions
- App calls Supabase SDK directly for CRUD (no middleware layer)
- Feed ranking, create, invite, confirm, webhooks go through Vercel
- Spot confirmation uses atomic SQL (no race conditions possible)
- Pings auto-complete via **pg_cron** (`expire_events` every 5 min) when `expires_at < now()`
- Trust score is hidden from users — shown only to Hosts in queue view
- Reports do NOT auto-lower trust score — admin review required first
- All write operations have idempotency keys (Redis, 24hr TTL)
- JWT stored in expo-secure-store (not AsyncStorage)
- Service role key never touches app bundle — Vercel only
- No static Local/Newcomer roles on profiles
- Database architecture, RLS, and security findings: [DATABASE_ARCHITECTURE_SECURITY_REVIEW.md](./DATABASE_ARCHITECTURE_SECURITY_REVIEW.md)

## Database tables (in dependency order)
profiles → events → event_likes → event_members
→ chats → messages → push_tokens
→ meetup_reactions → reports → user_blocks
→ reconnect_suggestions → notifications → audit_log

Key event columns: `expires_at` (required), `activity_emoji`, `poster_id` (Host)

## Key SQL functions
- create_event_ping(...) → creates ping; Host = p_host_id
- get_feed_candidates(lat, lng, radius_km, category) → live pings (`expires_at > now()`) with distance_km
- confirm_event_spot(event_id, user_id) → {success, chat_id, is_first, role, error?}
- get_queue_with_trust(event_id, poster_id) → queue[] with warning_tier + message (Host only)
- expire_events() → set status=completed where TTL elapsed (pg_cron every 5 min)
- apply_trust_decay() → monthly +5 recovery for clean records

## Scoring formula (feed ranking)
score = ttl×0.40 + distance×0.30 + interests×0.20 + spots×0.10
ttl = higher when less time remains before `expires_at` (pulse ranking)

## Vercel endpoints
POST /api/feed                → ranked feed (Redis cached 30s per geo-grid; TTL-filtered)
POST /api/events/create       → Host creates a ping (`duration_minutes` → `expires_at`)
POST /api/events/like         → UPSERT event_likes (idempotent)
POST /api/events/invite       → Host invites Joiner (like status → 'invited')
POST /api/events/confirm      → Joiner confirms via confirm_event_spot() RPC
POST /api/webhooks/supabase   → receives DB webhooks → enqueues Inngest jobs
GET  /api/health              → {status, db, queue, cache, version}
GET  /api/cron/reminders      → 1hr-before event push (runs every 15min)
GET  /api/cron/ratings        → 90min-after event push (runs every 30min)
GET  /api/cron/trust-decay    → monthly +5 recovery
GET  /api/admin/reports       → your review queue (basic auth)

## Inngest functions
bridge/push.send              → fetch tokens → batch send → clean invalid tokens
bridge/meetup.complete        → trust scores for Host+Joiners + rating prompts (on status→completed)
bridge/reconnect.weekly       → generate suggestions + push

## Trust score system
Start: 100. Max: 150. Min: 0.
+10 on event completed (attended)
-15 on no_show reaction
-20 on admin-confirmed report
+5 monthly decay (if no recent no-shows)
3 no-shows = 14-day cooldown (can't confirm new events)
Warning shown to Host only in queue view (never to the user themselves)
Tiers: ≥70 = none, 40-69 = caution, <40 = low

## File structure
lib/supabase.ts           — client with SecureStore adapter
lib/supabase-server.ts    — server client (Vercel only)
lib/redis.ts              — Upstash client + cache helpers
lib/scorers.ts            — pure feed scoring functions (TTL-first)
lib/ranker.ts             — rankEvents() combining all scorers
lib/auth-middleware.ts    — JWT validation for Vercel functions
schemas/api.ts            — Zod schemas for all endpoints
types/supabase.ts         — generated from: npx supabase gen types typescript
inngest/client.ts         — shared Inngest client
inngest/functions/push.ts — push notification job
api/feed.ts               — feed ranking
api/events/create.ts      — Host creates ping
api/events/confirm.ts     — Joiner spot confirmation
api/events/invite.ts      — Host invitation
api/webhooks/supabase.ts  — DB event receiver
