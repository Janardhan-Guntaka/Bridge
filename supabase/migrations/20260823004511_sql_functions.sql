-- Migration 004: SQL functions and triggers

-- Feed candidates with PostGIS distance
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
  place_name text,
  starts_at timestamptz,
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
    e.place_name,
    e.starts_at,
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
    AND e.starts_at > now()
    AND ST_DWithin(
      e.location::geography,
      ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
      p_radius_km * 1000
    )
    AND (p_category IS NULL OR e.category = p_category)
  ORDER BY distance_km ASC;
$$;

-- Atomic spot confirmation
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
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'chat_id', v_chat_id,
    'is_first', v_is_first,
    'role', 'joiner'
  );
END;
$$;

-- Queue with trust warnings (Host / poster only)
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

-- Monthly trust recovery (+5 for clean records)
CREATE OR REPLACE FUNCTION public.apply_trust_decay()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated int;
BEGIN
  UPDATE public.profiles p
  SET trust_score = LEAST(p.trust_score + 5, 150)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.meetup_reactions mr
    WHERE mr.to_user_id = p.id
      AND mr.reaction = 'no_show'
      AND mr.created_at > now() - interval '30 days'
  )
  AND p.trust_score < 150;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- Apply no_show trust penalty and cooldown
CREATE OR REPLACE FUNCTION public.apply_no_show_penalty(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count int;
BEGIN
  UPDATE public.profiles
  SET
    trust_score = GREATEST(trust_score - 15, 0),
    no_show_count = no_show_count + 1
  WHERE id = p_user_id
  RETURNING no_show_count INTO v_count;

  IF v_count >= 3 THEN
    UPDATE public.profiles
    SET cooldown_until = now() + interval '14 days'
    WHERE id = p_user_id;
  END IF;
END;
$$;

-- Apply attended trust bonus
CREATE OR REPLACE FUNCTION public.apply_attended_bonus(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET trust_score = LEAST(trust_score + 10, 150)
  WHERE id = p_user_id;
END;
$$;

-- Admin-confirmed report penalty
CREATE OR REPLACE FUNCTION public.apply_report_penalty(p_user_id uuid, p_actor_id uuid, p_report_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET trust_score = GREATEST(trust_score - 20, 0)
  WHERE id = p_user_id;

  UPDATE public.reports
  SET status = 'confirmed', reviewed_at = now()
  WHERE id = p_report_id;

  INSERT INTO public.audit_log (actor_id, action, target_type, target_id, metadata)
  VALUES (p_actor_id, 'report_confirmed', 'report', p_report_id, jsonb_build_object('reported_id', p_user_id));
END;
$$;

-- Grant execute to service role
GRANT EXECUTE ON FUNCTION public.get_feed_candidates TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_event_spot TO service_role;
GRANT EXECUTE ON FUNCTION public.get_queue_with_trust TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_trust_decay TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_no_show_penalty TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_attended_bonus TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_report_penalty TO service_role;

-- Also allow authenticated users to call queue (with poster check inside) and confirm via RPC with user context
GRANT EXECUTE ON FUNCTION public.get_queue_with_trust TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_event_spot TO authenticated;
