-- Migration 005: Ephemeral TTL pings
-- Roles: Host = events.poster_id, Joiner = event_members (profiles have no static role).

-- 1. Ephemeral event columns
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS activity_emoji varchar(16) NOT NULL DEFAULT '📍';

-- Backfill existing rows (use starts_at as TTL fallback)
UPDATE public.events
SET expires_at = COALESCE(expires_at, starts_at)
WHERE expires_at IS NULL;

ALTER TABLE public.events
  ALTER COLUMN expires_at SET NOT NULL;

-- 2. Composite PostGIS + TTL index (btree_gist allows timestamptz in GiST)
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

CREATE INDEX IF NOT EXISTS events_location_expires_idx
  ON public.events
  USING GIST (location, expires_at);

CREATE INDEX IF NOT EXISTS events_live_expires_idx
  ON public.events (expires_at)
  WHERE status IN ('open', 'full');

-- 3. Expire live pings whose TTL has elapsed
CREATE OR REPLACE FUNCTION public.expire_events()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated int;
BEGIN
  UPDATE public.events
  SET status = 'completed', updated_at = now()
  WHERE expires_at < now()
    AND status IN ('open', 'full');

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

GRANT EXECUTE ON FUNCTION public.expire_events TO service_role;

-- 4. pg_cron every 5 minutes (live statuses map to "active" in the product model)
CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.schedule(
  'bridge-expire-events',
  '*/5 * * * *',
  $$SELECT public.expire_events()$$
);

-- 5. Replace get_feed_candidates — TTL filter, return emoji + expires_at
DROP FUNCTION IF EXISTS public.get_feed_candidates(double precision, double precision, double precision, text);

CREATE OR REPLACE FUNCTION public.get_feed_candidates(
  p_lat double precision,
  p_lng double precision,
  p_radius_km double precision DEFAULT 25,
  p_category text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  poster_id uuid,
  title text,
  description text,
  category text,
  activity_emoji varchar,
  place_name text,
  starts_at timestamptz,
  expires_at timestamptz,
  max_spots int,
  spots_filled int,
  status public.event_status,
  distance_km double precision,
  poster_interests text[],
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT
    e.id,
    e.poster_id,
    e.title,
    e.description,
    e.category,
    e.activity_emoji,
    e.place_name,
    e.starts_at,
    e.expires_at,
    e.max_spots,
    e.spots_filled,
    e.status,
    ST_Distance(
      e.location::geography,
      ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography
    ) / 1000.0 AS distance_km,
    p.interests AS poster_interests,
    e.created_at
  FROM public.events e
  JOIN public.profiles p ON p.id = e.poster_id
  WHERE e.status = 'open'
    AND e.expires_at > now()
    AND ST_DWithin(
      e.location::geography,
      ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
      p_radius_km * 1000
    )
    AND (p_category IS NULL OR e.category = p_category)
  ORDER BY e.expires_at ASC, distance_km ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_feed_candidates TO service_role;

-- 6. Confirm: reject expired pings; Host = poster_id, Joiner = confirming user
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
  v_event public.events%ROWTYPE;
  v_like public.event_likes%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_chat_id uuid;
  v_is_first boolean;
BEGIN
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
  WHERE event_id = p_event_id AND user_id = p_user_id FOR UPDATE;

  IF NOT FOUND OR v_like.status <> 'invited' THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_invited');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;
  IF v_profile.cooldown_until IS NOT NULL AND v_profile.cooldown_until > now() THEN
    RETURN jsonb_build_object('success', false, 'error', 'cooldown_active');
  END IF;

  IF v_profile.no_show_count >= 3 AND v_profile.cooldown_until IS NULL THEN
    UPDATE public.profiles
    SET cooldown_until = now() + interval '14 days'
    WHERE id = p_user_id;
    RETURN jsonb_build_object('success', false, 'error', 'cooldown_active');
  END IF;

  INSERT INTO public.event_members (event_id, user_id)
  VALUES (p_event_id, p_user_id)
  ON CONFLICT (event_id, user_id) DO NOTHING;

  UPDATE public.event_likes
  SET status = 'confirmed'
  WHERE event_id = p_event_id AND user_id = p_user_id;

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

-- 7. Queue: Host (poster) only — Joiner trust warnings
DROP FUNCTION IF EXISTS public.get_queue_with_trust(uuid, uuid);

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
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.events e
    WHERE e.id = p_event_id AND e.poster_id = p_poster_id
  ) THEN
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

GRANT EXECUTE ON FUNCTION public.get_queue_with_trust TO service_role;
GRANT EXECUTE ON FUNCTION public.get_queue_with_trust TO authenticated;

-- 8. Atomic ping creation (Host = poster_id); handles PostGIS point insert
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
SET search_path = public, extensions
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_now timestamptz := now();
BEGIN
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
    p_host_id,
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

GRANT EXECUTE ON FUNCTION public.create_event_ping TO service_role;
