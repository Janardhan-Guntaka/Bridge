-- Local-dev-only migration, added while setting up a fresh local environment.
-- Do not edit 001-010 or 20260815221511 (kept in supabase/.migrations_aside/,
-- see its README for why). Two independent gaps, both invisible on the
-- hosted project (which already has broader grants/functions from history
-- this migration set doesn't fully capture — see continuous_plan.md's
-- "migration drift" section) but fatal on a genuinely fresh database:
--
-- (1) create_event_ping() is defined *only* in the set-aside migration
--     (20260815221511), which cannot apply locally (see its README). Without
--     it, POST /api/events/create fails outright (function does not exist).
--     Recovered verbatim here, plus its grants and get_queue_with_trust's
--     SEC-related p_poster_id-matching improvement from the same file, minus
--     the one statement that requires supabase_admin membership.
--
-- (2) Every application table has RLS policies but was never given the
--     underlying table-level GRANT that RLS depends on (Postgres/PostgREST
--     require both — RLS restricts rows, GRANT permits touching the table at
--     all). Confirmed empirically: service_role itself lacked SELECT on
--     `profiles`, which is why GET /api/health reported db:false. Grants
--     below mirror each table's existing RLS policies exactly (see
--     `SELECT tablename, policyname, cmd FROM pg_policies` for the source of
--     truth used here).

-- ---------------------------------------------------------------------------
-- A. create_event_ping (recovered from 20260815221511, unchanged)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_event_ping(
  p_host_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_activity_emoji varchar,
  p_category text,
  p_duration_minutes int,
  p_title text,
  p_description text DEFAULT NULL,
  p_place_name text DEFAULT 'Nearby',
  p_max_spots int DEFAULT 4
)
RETURNS public.events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_host_id uuid;
  v_event public.events%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  v_host_id := auth.uid();
  IF v_host_id IS NULL AND coalesce(auth.role(), '') = 'service_role' THEN
    v_host_id := p_host_id;
  END IF;
  IF v_host_id IS NULL THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_host_id) THEN
    RAISE EXCEPTION 'host_not_found';
  END IF;

  IF p_duration_minutes < 15 OR p_duration_minutes > 480 THEN
    RAISE EXCEPTION 'invalid_duration';
  END IF;

  INSERT INTO public.events (
    poster_id, title, description, category, activity_emoji, place_name,
    location, starts_at, expires_at, max_spots, spots_filled, status
  )
  VALUES (
    v_host_id, p_title, p_description, p_category, p_activity_emoji,
    COALESCE(p_place_name, 'Nearby'),
    ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
    v_now, v_now + (p_duration_minutes || ' minutes')::interval,
    p_max_spots, 0, 'open'
  )
  RETURNING * INTO v_event;

  RETURN v_event;
END;
$$;

REVOKE ALL ON FUNCTION public.create_event_ping FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_event_ping TO service_role;

-- get_queue_with_trust: SEC improvement from 20260815221511 (service_role
-- must match p_poster_id to the event's real poster_id, not just any caller).
CREATE OR REPLACE FUNCTION public.get_queue_with_trust(
  p_event_id uuid,
  p_poster_id uuid
)
RETURNS TABLE (
  like_id uuid, user_id uuid, display_name text, avatar_url text,
  status public.like_status, trust_score int, warning_tier text,
  warning_message text, liked_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_poster_id uuid;
BEGIN
  v_poster_id := auth.uid();

  IF v_poster_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.events e WHERE e.id = p_event_id AND e.poster_id = v_poster_id
    ) THEN
      RAISE EXCEPTION 'not_authorized';
    END IF;
  ELSIF coalesce(auth.role(), '') = 'service_role' THEN
    IF p_poster_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.events e WHERE e.id = p_event_id AND e.poster_id = p_poster_id
    ) THEN
      RAISE EXCEPTION 'not_authorized';
    END IF;
  ELSE
    RAISE EXCEPTION 'not_authorized';
  END IF;

  RETURN QUERY
  SELECT
    el.id, p.id, p.display_name, p.avatar_url, el.status, p.trust_score,
    CASE WHEN p.trust_score >= 70 THEN 'none' WHEN p.trust_score >= 40 THEN 'caution' ELSE 'low' END,
    CASE WHEN p.trust_score >= 70 THEN NULL
         WHEN p.trust_score >= 40 THEN 'This Joiner has a mixed attendance record.'
         ELSE 'This Joiner has a low trust score. Proceed with caution.' END,
    el.created_at
  FROM public.event_likes el
  JOIN public.profiles p ON p.id = el.user_id
  WHERE el.event_id = p_event_id AND el.status IN ('liked', 'invited', 'confirmed')
  ORDER BY el.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_queue_with_trust FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_queue_with_trust TO service_role, authenticated;

-- Function-execute hardening (from 20260815221511, minus the two
-- ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin lines that require
-- supabase_admin membership the local CLI's `postgres` role doesn't have).
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

-- audit_log (from 20260815221511, unchanged)
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_log_deny_all ON public.audit_log;
CREATE POLICY audit_log_deny_all ON public.audit_log
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE public.audit_log FROM PUBLIC;
REVOKE ALL ON TABLE public.audit_log FROM anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.audit_log TO service_role;

-- ---------------------------------------------------------------------------
-- B. Missing table-level grants (RLS policies already exist; grants did not)
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;

GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.events TO authenticated;
GRANT SELECT ON public.events TO anon; -- events_select_all is USING (true)
GRANT SELECT, INSERT, UPDATE ON public.event_likes TO authenticated;
GRANT SELECT ON public.event_members TO authenticated; -- no client insert/update policy exists
GRANT SELECT ON public.chats TO authenticated;
GRANT SELECT, INSERT ON public.messages TO authenticated;
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_tokens TO authenticated;
GRANT SELECT, INSERT ON public.reports TO authenticated;
GRANT SELECT, INSERT ON public.meetup_reactions TO authenticated;
GRANT SELECT ON public.reconnect_suggestions TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.user_blocks TO authenticated;
-- trust_adjustments, trust_decay_log: already service_role-only via migration 009, untouched here.
