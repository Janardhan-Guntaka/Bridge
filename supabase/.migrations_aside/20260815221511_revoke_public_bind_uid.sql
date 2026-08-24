-- Migration 006: Revoke PUBLIC EXECUTE on DEFINER RPCs, bind caller identity,
-- and protect audit_log. Do not edit 001–005.

-- ---------------------------------------------------------------------------
-- 1. confirm_event_spot: never trust client p_user_id when a JWT is present.
--    Vercel calls this with service_role after requireAuth(); that path may
--    pass p_user_id. Direct authenticated RPC is revoked below.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_event_spot(
  p_event_id uuid,
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_event public.events%ROWTYPE;
  v_like public.event_likes%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_chat_id uuid;
  v_is_first boolean;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL AND coalesce(auth.role(), '') = 'service_role' THEN
    v_user_id := p_user_id;
  END IF;
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authorized');
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'event_not_found');
  END IF;

  IF v_event.expires_at < now() THEN
    RETURN jsonb_build_object('success', false, 'error', 'event_expired');
  END IF;

  IF v_event.status NOT IN ('open', 'full') THEN
    RETURN jsonb_build_object('success', false, 'error', 'event_not_open');
  END IF;

  IF v_event.spots_filled >= v_event.max_spots THEN
    RETURN jsonb_build_object('success', false, 'error', 'event_full');
  END IF;

  SELECT * INTO v_like FROM public.event_likes
  WHERE event_id = p_event_id AND user_id = v_user_id FOR UPDATE;

  IF NOT FOUND OR v_like.status <> 'invited' THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_invited');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_user_id;
  IF v_profile.cooldown_until IS NOT NULL AND v_profile.cooldown_until > now() THEN
    RETURN jsonb_build_object('success', false, 'error', 'cooldown_active');
  END IF;

  IF v_profile.no_show_count >= 3 AND v_profile.cooldown_until IS NULL THEN
    UPDATE public.profiles
    SET cooldown_until = now() + interval '14 days'
    WHERE id = v_user_id;
    RETURN jsonb_build_object('success', false, 'error', 'cooldown_active');
  END IF;

  INSERT INTO public.event_members (event_id, user_id)
  VALUES (p_event_id, v_user_id)
  ON CONFLICT (event_id, user_id) DO NOTHING;

  UPDATE public.event_likes
  SET status = 'confirmed'
  WHERE event_id = p_event_id AND user_id = v_user_id;

  UPDATE public.events
  SET spots_filled = spots_filled + 1
  WHERE id = p_event_id
  RETURNING * INTO v_event;

  SELECT id INTO v_chat_id FROM public.chats WHERE event_id = p_event_id;
  v_is_first := v_chat_id IS NULL;

  IF v_is_first THEN
    INSERT INTO public.chats (event_id) VALUES (p_event_id) RETURNING id INTO v_chat_id;

    INSERT INTO public.messages (chat_id, sender_id, body)
    VALUES (
      v_chat_id,
      v_event.poster_id,
      'Ping is live! You''re the Host — Joiners can coordinate here.'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'chat_id', v_chat_id,
    'is_first', v_is_first,
    'role', 'joiner'
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. get_queue_with_trust: Host must be auth.uid() for JWT callers.
--    service_role may pass p_poster_id but it must match events.poster_id.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_queue_with_trust(
  p_event_id uuid,
  p_poster_id uuid
)
RETURNS TABLE (
  like_id uuid,
  user_id uuid,
  display_name text,
  avatar_url text,
  status public.like_status,
  trust_score int,
  warning_tier text,
  warning_message text,
  liked_at timestamptz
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
      SELECT 1 FROM public.events e
      WHERE e.id = p_event_id AND e.poster_id = v_poster_id
    ) THEN
      RAISE EXCEPTION 'not_authorized';
    END IF;
  ELSIF coalesce(auth.role(), '') = 'service_role' THEN
    IF p_poster_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = p_event_id AND e.poster_id = p_poster_id
    ) THEN
      RAISE EXCEPTION 'not_authorized';
    END IF;
  ELSE
    RAISE EXCEPTION 'not_authorized';
  END IF;

  RETURN QUERY
  SELECT
    el.id AS like_id,
    p.id AS user_id,
    p.display_name,
    p.avatar_url,
    el.status,
    p.trust_score,
    CASE
      WHEN p.trust_score >= 70 THEN 'none'
      WHEN p.trust_score >= 40 THEN 'caution'
      ELSE 'low'
    END AS warning_tier,
    CASE
      WHEN p.trust_score >= 70 THEN NULL
      WHEN p.trust_score >= 40 THEN 'This Joiner has a mixed attendance record.'
      ELSE 'This Joiner has a low trust score. Proceed with caution.'
    END AS warning_message,
    el.created_at AS liked_at
  FROM public.event_likes el
  JOIN public.profiles p ON p.id = el.user_id
  WHERE el.event_id = p_event_id
    AND el.status IN ('liked', 'invited', 'confirmed')
  ORDER BY el.created_at ASC;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. create_event_ping: JWT callers become Host via auth.uid().
--    service_role (Vercel /api/events/create) may pass p_host_id.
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
    poster_id,
    title,
    description,
    category,
    activity_emoji,
    place_name,
    location,
    starts_at,
    expires_at,
    max_spots,
    spots_filled,
    status
  )
  VALUES (
    v_host_id,
    p_title,
    p_description,
    p_category,
    p_activity_emoji,
    COALESCE(p_place_name, 'Nearby'),
    ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
    v_now,
    v_now + (p_duration_minutes || ' minutes')::interval,
    p_max_spots,
    0,
    'open'
  )
  RETURNING * INTO v_event;

  RETURN v_event;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Privileges: REVOKE PUBLIC/anon/authenticated, then re-grant the minimum.
--    Default privileges so later migrations do not recreate PUBLIC EXECUTE.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  v_count int := 0;
  service_only text[] := ARRAY[
    'get_feed_candidates',
    'confirm_event_spot',
    'apply_trust_decay',
    'apply_no_show_penalty',
    'apply_attended_bonus',
    'apply_report_penalty',
    'expire_events',
    'create_event_ping'
  ];
  host_callable text[] := ARRAY['get_queue_with_trust'];
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (service_only || host_callable)
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.fn);
    IF r.proname = ANY (host_callable) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.fn);
    END IF;
    v_count := v_count + 1;
  END LOOP;

  IF v_count <> 9 THEN
    RAISE EXCEPTION '006 privilege revoke expected 9 functions, found %', v_count;
  END IF;
END $$;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. audit_log: enable RLS, deny client DML. service_role bypasses RLS.
--    Do not FORCE RLS — DEFINER functions owned by postgres must still insert.
-- ---------------------------------------------------------------------------
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_log_deny_all ON public.audit_log;
CREATE POLICY audit_log_deny_all ON public.audit_log
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

REVOKE ALL ON TABLE public.audit_log FROM PUBLIC;
REVOKE ALL ON TABLE public.audit_log FROM anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.audit_log TO service_role;
