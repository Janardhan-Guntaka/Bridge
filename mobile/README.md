# Bridge Mobile

Expo SDK 52 app (expo-router) for Host / Joiner Pings.

The app talks to:

- **Vercel API** for feed ranking, create, like, invite, and confirm
- **Supabase Auth + Realtime + RLS reads** for session, profiles, ping detail, chat, notifications, and the Host queue RPC

It never ships `SUPABASE_SERVICE_ROLE_KEY`. JWT is stored in `expo-secure-store`.

## Setup

1. Copy env and fill in the values (each is commented in the template):

```bash
cp mobile/.env.example mobile/.env
```

| Variable | Value |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | Hosted project URL — same as the backend's `SUPABASE_URL` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | anon / public key — same as the backend's `SUPABASE_ANON_KEY` |
| `EXPO_PUBLIC_API_URL` | `http://localhost:3000` (Android emulator: `http://10.0.2.2:3000`; physical device: your LAN IP) |

Everything here is inlined into the app bundle and therefore public — never put a secret in this file.

2. From the repo root, install workspaces and start the API (see [SETUP.md](../SETUP.md)). The database is hosted; there is no local stack to start.

3. Start Expo:

```bash
npm start --workspace=@bridge/mobile
```

Then open in Expo Go. Location permission is required for the feed and for dropping a Ping.

## User flow

1. Email or Google sign-in
2. Display name + interests
3. Feed of live Pings (`POST /api/feed`)
4. Host drops a Ping (`POST /api/events/create`)
5. Joiner likes (`POST /api/events/like`)
6. Host invites from queue (`get_queue_with_trust` + `POST /api/events/invite`)
7. Joiner confirms (`POST /api/events/confirm`)
8. Group chat (Supabase `messages` + Realtime)

Sign-in offers email/password and Google today. Phone OTP and Apple are
implemented but flagged off in `AUTH_METHODS` (`lib/auth.ts`) — phone lands in
v1 once an SMS provider is paid for, Apple in v2.

Google uses the browser-based OAuth flow, so it works in Expo Go with no native
module and no development build. Setup steps are in
[AUTH_SETUP.md](../AUTH_SETUP.md).
