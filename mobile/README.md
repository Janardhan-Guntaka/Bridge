# Bridge Mobile

Expo SDK 52 app (expo-router) for Host / Joiner Pings.

The app talks to:

- **Vercel API** for feed ranking, create, like, invite, and confirm
- **Supabase Auth + Realtime + RLS reads** for session, profiles, ping detail, chat, notifications, and the Host queue RPC

It never ships `SUPABASE_SERVICE_ROLE_KEY`. JWT is stored in `expo-secure-store`.

## Setup

1. Copy env and fill values from local Supabase (`supabase status`) plus the API origin:

```bash
cp mobile/.env.example mobile/.env
```

| Variable | Local default |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | `http://127.0.0.1:54321` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | anon key from `supabase status` |
| `EXPO_PUBLIC_API_URL` | `http://localhost:3000` (Android emulator: `http://10.0.2.2:3000`; physical device: your LAN IP) |

2. From the repo root, install workspaces and start the API + database (see root README).

3. Start Expo:

```bash
npm start --workspace=@bridge/mobile
```

Then open in Expo Go. Location permission is required for the feed and for dropping a Ping.

## User flow

1. Email sign in / sign up
2. Display name + interests
3. Feed of live Pings (`POST /api/feed`)
4. Host drops a Ping (`POST /api/events/create`)
5. Joiner likes (`POST /api/events/like`)
6. Host invites from queue (`get_queue_with_trust` + `POST /api/events/invite`)
7. Joiner confirms (`POST /api/events/confirm`)
8. Group chat (Supabase `messages` + Realtime)

Google OAuth and phone OTP are not enabled in `supabase/config.toml`.
