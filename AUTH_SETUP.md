# Auth provider setup

## Where this stands

| Method | Status | Needs |
|---|---|---|
| Email + password | Live | — |
| **Google** | **Turn on now** | A Google Cloud project (free) |
| **Phone verification** | **Built, required for every account** | A paid SMS provider |
| College email | v1 | Domain restriction — decision needed, see below |
| Apple | v2 | Apple Developer Program ($99/yr) + a native build |

**Phone is not a sign-in method.** It is a mandatory step every account completes
*after* signing in, whichever method they used. `auth.users.phone` carries a
`UNIQUE` constraint, so one number can only ever hold one account — that is what
stops one person running several. Enforced in three places:

- **Database** — `UNIQUE (phone)` on `auth.users`; a second account cannot claim
  a number that is already taken.
- **API** — `requirePhoneVerified` in `lib/auth-middleware.ts`; `/api/events/create`,
  `/like`, `/invite` and `/confirm` return `403 phone_verification_required`
  without it. Gating this only in the app would be theatre, since anyone with a
  valid JWT can call the routes directly.
- **App** — the `Gate` in `app/_layout.tsx` routes to `/verify-phone` until
  `phone_confirmed_at` is set.

Browsing the feed is deliberately *not* gated; only writes are.

Which *sign-in* methods appear is controlled by `AUTH_METHODS` in
`mobile/lib/auth.ts`:

```ts
export const AUTH_METHODS = {
  google: true,
  phoneSignIn: false, // phone is verification, not a login method
  apple: false,       // v2 — also needs the native button before iOS release
} as const;
```

Apple is implemented behind that flag, so turning it on later is one line plus
its dashboard config — nothing has to be rewritten.

> `supabase/config.toml` does **not** control any of this. That file configures a
> local stack we don't run. Everything below is dashboard configuration on the
> hosted project.

---

## Step 1 — Redirect URLs (do this first)

Google hands the user back to the app through a deep link. Supabase refuses any
return address that isn't allow-listed, and the failure is a generic "redirect
not allowed" that doesn't say which URL was rejected. Get this right first and
you'll save an hour.

Dashboard → **Authentication → URL Configuration → Redirect URLs**, add:

```
bridge://**
exp://**
```

- `bridge://**` — standalone builds, using the `scheme` already in `app.json`
- `exp://**` — Expo Go, where the URL is `exp://<your-lan-ip>:8081/--/auth/callback`
  and changes whenever your IP does. The wildcard saves re-editing it.

Set **Site URL** to `bridge://auth/callback`.

Remove `exp://**` before you ship — it's a development convenience, not
something production should accept.

---

## Step 2 — Google

**In the Google Cloud console** (console.cloud.google.com):

1. Create a project, or reuse one.
2. **APIs & Services → OAuth consent screen**: External. Fill in app name and
   support email. While the app is in *Testing* status only listed accounts can
   sign in — add yourself and your cofounder under **Test users**.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**,
   type **Web application**.
4. Under **Authorized redirect URIs** add exactly this — the Supabase callback,
   *not* the app's deep link:
   ```
   https://auzoaohgczrjglwxrnnm.supabase.co/auth/v1/callback
   ```
5. Copy the **Client ID** and **Client secret**.

**In Supabase** → Authentication → Providers → **Google**: enable, paste both,
save.

You only need the Web client. iOS and Android client IDs are for native sign-in,
which is a v2 concern.

### Then test it

```bash
cd mobile
npm run start
```

Tap **Continue with Google** → system browser opens → pick an account → browser
closes → you're signed in, because `SessionProvider`'s `onAuthStateChange`
listener swaps the navigator over.

| What you see | Cause |
|---|---|
| "Google sign-in isn't switched on for this project yet" | Provider not enabled in Supabase |
| "This device's return address isn't on the allow-list" | `exp://**` missing from Redirect URLs |
| Browser returns to a blank sign-in screen | Redirect matched, but the code was never exchanged — check the Site URL |
| Signed out after relaunch on Android | Was the SecureStore 2048-byte bug; fixed by chunked storage in `lib/supabase.ts` |

**Test one case deliberately:** sign in with a Google account whose email matches
an existing email/password user. Supabase links identities by email only when the
email is verified on both sides — otherwise you get two separate accounts and a
confusing bug report later.

---

## Step 3 — Phone verification (required)

Until this is configured, **nobody can complete signup** — the app routes every
new account to `/verify-phone` and the API refuses writes.

### Use Twilio Verify (not Twilio Programmable SMS)

Two reasons, both specific to what we just built:

1. **Fraud.** Verification is mandatory, public, and costs you money per request.
   That is precisely the shape SMS-pumping fraud targets: an attacker drives
   signups toward premium-rate number ranges they control and takes a cut of the
   carrier fee. Twilio Verify includes Fraud Guard. With Programmable SMS you eat
   every message.
2. **US launch speed.** Since 2023, US carriers require **A2P 10DLC**
   registration — brand plus campaign, with fees and a review wait — before you
   can send SMS to US numbers over a standard long code. That applies to
   Programmable SMS. Verify sends over Twilio-managed infrastructure, so you skip
   that registration and can launch the same day.

Verify costs more per message on paper (roughly $0.05 per verification vs
~$0.008 per SMS — check current pricing, it moves). At a thousand signups that is
$50 against $8. One fraud incident costs more than the gap.

### Setup, about 20 minutes

**In the Twilio console** (console.twilio.com):

1. Create an account. Note the **Account SID** (starts `AC…`) and **Auth Token**
   on the dashboard.
2. **Verify → Services → Create new service.** Name it `Bridge` — this name
   appears in the text message body, so it is user-visible.
3. Copy the **Service SID** (starts `VA…`).

**In Supabase** → Authentication → Providers → **Phone**:

1. Enable it.
2. SMS provider: **Twilio Verify**.
3. Twilio Account SID → the `AC…` value.
4. Twilio Auth Token → the auth token.
5. Twilio Message Service SID → **the `VA…` Verify Service SID.** The field is
   labelled "Message Service SID", which is misleading; for Verify it wants the
   Verify service, not a Messaging Service.
6. Save.

### Before you test — the trial-account trap

A Twilio trial account can **only send to phone numbers you have verified inside
the Twilio console**. Sign-ups from any other number fail with a confusing
delivery error that looks like a bug in our code. Either verify your own and your
cofounder's numbers under Phone Numbers → Verified Caller IDs, or upgrade the
account before testing with anyone else.

### Set rate limits at the same time, not after

Authentication → **Rate Limits**:

- **SMS sends** — the default (30/hour) is far too generous now that every signup
  needs one. Something like 5–10/hour is closer to real usage, and it caps what
  an attacker can spend on your behalf.
- **OTP expiry** — 10 minutes or less. The default is an hour.

Twilio Verify has its own Fraud Guard settings too; leave them on.

### Testing without spending money

You do not need SMS to keep developing. Mark an account verified through the
admin API with the service-role key:

```
PUT /auth/v1/admin/users/<user-id>
{ "phone": "+15550001000", "phone_confirm": true }
```

That is how the three test accounts were verified. Each number must be unique —
`auth.users.phone` has a `UNIQUE` constraint, which is the whole point.

### Existing accounts

All 12 current users have no phone, so they will be routed to `/verify-phone` on
next launch. That is correct for test accounts. If you ever need to bypass it for
one account:

```sql
-- via the admin API, not raw SQL: PUT /auth/v1/admin/users/<id>
-- { "phone": "+15550001000", "phone_confirm": true }
```

### What this does not cover yet

A user without a verified phone can still write `messages` through the Supabase
SDK directly, because RLS has no phone check. In practice the hole is small —
you can only reach a chat after `confirm`, which *is* gated — but if you want the
guarantee to hold at the database level too, that needs a `SECURITY DEFINER`
helper reading `auth.jwt()` and a policy change. Worth doing before launch.

---

## Later, in v1

### College email

Restricting to `.edu` (or specific institutions) is a product decision with three
possible shapes, and they behave differently:

1. **Validate the domain at sign-up** — cheapest, but a user can still sign up
   with any address the provider accepts; you're trusting the client.
2. **Enforce it in the database** — a `CHECK` or a trigger on `handle_new_user`
   that rejects non-institutional domains. Reliable, but a rejected signup leaves
   an orphaned `auth.users` row unless handled carefully.
3. **Enforce it in Supabase Auth** — dashboard email domain allow-list, applied
   before a user is ever created. Cleanest, and works for Google sign-ups too.

Option 3 is usually right, but it needs a maintained list of allowed domains.
Worth deciding before building, since it changes where the check lives.

---

## Later, in v2 — Apple

Needs the paid Apple Developer Program. Two separate pieces of work:

1. **Dashboard config** — an App ID with Sign In with Apple enabled, a *separate*
   Services ID (e.g. `com.bridge.pings.web`), a `.p8` key (downloadable exactly
   once), plus your Team ID and Key ID. Return URL is the same Supabase callback
   as Google.
2. **The native button** — Apple's App Review guideline 4.8 requires the native
   Sign in with Apple button on iOS for any app offering other third-party
   logins. The browser flow already implemented is fine for Android and for
   development, but an iOS submission needs `expo-apple-authentication` and an
   EAS development build. Plan for that before the first TestFlight, not after.

One trap worth writing down now: **Apple returns the user's name exactly once**,
on first authorization. `handle_new_user` already captures it from `full_name` —
but never overwrite an existing `display_name` on a later sign-in, or it's gone
permanently. Many users also arrive via private relay
(`@privaterelay.appleid.com`), so treat email as an identifier, never as a way to
reach someone.

---

## What needed no change

`handle_new_user` already reads:

```sql
COALESCE(raw_user_meta_data->>'display_name',
         raw_user_meta_data->>'full_name',
         'New user')
```

Google populates `full_name` and `avatar_url`, so Google users land with a real
name and picture and skip straight past the naming step. Phone users will get
`'New user'` and fall through to onboarding, which is correct.
