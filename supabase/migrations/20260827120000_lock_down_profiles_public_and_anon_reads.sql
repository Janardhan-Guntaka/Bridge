-- Security fix: profiles_public was writable, and browsing was open to anon.
--
-- 1. profiles_public is an auto-updatable view owned by postgres and created
--    WITHOUT security_invoker, so it executes with the owner's privileges --
--    and postgres has rolbypassrls. Combined with the default blanket grant,
--    anon (whose key ships publicly in the mobile bundle) could do:
--
--      PATCH  /rest/v1/profiles_public?id=eq.<anyone>   -> 200, row rewritten
--      DELETE /rest/v1/profiles_public?id=eq.<anyone>   -> 200, row deleted
--
--    Verified against the live project before this migration. The base table
--    correctly refused the same writes, so RLS was working; the view walked
--    around it.
--
--    We deliberately do NOT set security_invoker = true here. This view exists
--    precisely to read across users (display names in chat, the host queue),
--    and profiles' only SELECT policy is profiles_select_own. Turning the view
--    into an invoker view would collapse it to "your own row" and break those
--    screens. The correct fix is to keep the curated projection and make it
--    read-only to a logged-in audience: the view exposes only safe columns, so
--    definer semantics are the intent, not the bug.
--
-- 2. events_select_all was FOR SELECT TO public USING (true), exposing every
--    ping -- including its exact PostGIS location and poster_id -- to anyone
--    holding the anon key, bypassing the radius clamp and block filtering that
--    get_feed_candidates applies. Product decision: browsing is logged-in only.
--
-- Note: api/feed.ts queries through the service-role client, which bypasses
-- RLS, so the feed endpoint is unaffected by the events policy change.

-- ---------------------------------------------------------------------------
-- 1. profiles_public: read-only, authenticated only
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.profiles_public FROM anon, authenticated;
GRANT SELECT ON public.profiles_public TO authenticated;

COMMENT ON VIEW public.profiles_public IS
  'Curated public projection of profiles (no trust_score / no_show_count / '
  'cooldown_until). Intentionally a definer view so it can read across users; '
  'kept safe by granting SELECT only, to authenticated only. Do not grant '
  'INSERT/UPDATE/DELETE here -- that bypasses RLS on profiles entirely.';

-- ---------------------------------------------------------------------------
-- 2. events: logged-in browsing only
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS events_select_all ON public.events;

CREATE POLICY events_select_authenticated ON public.events
  FOR SELECT
  TO authenticated
  USING (true);
