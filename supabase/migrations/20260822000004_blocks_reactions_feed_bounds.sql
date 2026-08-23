-- Migration 010: Block enforcement, reaction privacy, feed bounds, system
-- messages, cron-dedup columns. Do not edit 001-009.
-- Closes SEC-12 (blocks unenforced), SEC-17 (feed unbounded), SEC-13
-- (reaction privacy/participant validation), SEC-21 (system message
-- attribution), adds columns for SEC-22 (cron dedup - wired up in the
-- Vercel phase).

-- ---------------------------------------------------------------------------
-- 1. not_blocked() helper.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.not_blocked(a uuid, b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.user_blocks ub
    WHERE (ub.blocker_id = a AND ub.blocked_id = b)
       OR (ub.blocker_id = b AND ub.blocked_id = a)
  );
$$;

REVOKE ALL ON FUNCTION public.not_blocked(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.not_blocked(uuid, uuid) TO authenticated, service_role;

-- Enforce on event_likes INSERT: liker and Host must not have blocked each other.
DROP POLICY IF EXISTS event_likes_insert_own ON public.event_likes;
CREATE POLICY event_likes_insert_own ON public.event_likes
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND status = 'liked'
    AND NOT EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_likes.event_id AND e.poster_id = auth.uid()
    )
    AND public.is_event_live(event_likes.event_id)
    AND public.not_blocked(
      user_id,
      (SELECT poster_id FROM public.events WHERE id = event_likes.event_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 2. get_feed_candidates (SEC-17 + SEC-12): p_user_id for block-filtering +
--    auth binding, clamped radius, hard LIMIT, stable order.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_feed_candidates(double precision, double precision, double precision, text);

CREATE OR REPLACE FUNCTION public.get_feed_candidates(
  p_lat double precision,
  p_lng double precision,
  p_radius_km double precision DEFAULT 25,
  p_category text DEFAULT NULL,
  p_user_id uuid DEFAULT NULL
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
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_radius_km double precision;
BEGIN
  v_user_id := coalesce(auth.uid(), p_user_id);
  v_radius_km := LEAST(GREATEST(coalesce(p_radius_km, 25), 1), 100);

  IF p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'invalid_coordinates';
  END IF;

  RETURN QUERY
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
      v_radius_km * 1000
    )
    AND (p_category IS NULL OR e.category = p_category)
    AND (v_user_id IS NULL OR public.not_blocked(v_user_id, e.poster_id))
  ORDER BY e.expires_at ASC, distance_km ASC, e.id ASC
  LIMIT 200;
END;
$$;

REVOKE ALL ON FUNCTION public.get_feed_candidates(double precision, double precision, double precision, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_feed_candidates(double precision, double precision, double precision, text, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. meetup_reactions (SEC-13): own outgoing/incoming only; target must be
--    Host or a confirmed member, never self; Host counts as a participant.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS meetup_reactions_select_participant ON public.meetup_reactions;
CREATE POLICY meetup_reactions_select_own ON public.meetup_reactions
  FOR SELECT USING (
    auth.uid() = from_user_id OR auth.uid() = to_user_id
  );

DROP POLICY IF EXISTS meetup_reactions_insert_own ON public.meetup_reactions;
CREATE POLICY meetup_reactions_insert_own ON public.meetup_reactions
  FOR INSERT WITH CHECK (
    auth.uid() = from_user_id
    AND to_user_id <> from_user_id
    AND (
      EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id = meetup_reactions.event_id AND e.poster_id = from_user_id
      )
      OR public.is_event_participant(meetup_reactions.event_id, from_user_id)
    )
    AND (
      EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id = meetup_reactions.event_id AND e.poster_id = to_user_id
      )
      OR public.is_event_participant(meetup_reactions.event_id, to_user_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 4. messages (SEC-21): allow a nullable, flagged system sender instead of
--    impersonating the Host for the auto-generated "ping is live" message.
-- ---------------------------------------------------------------------------
ALTER TABLE public.messages
  ALTER COLUMN sender_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_sender_or_system CHECK (is_system OR sender_id IS NOT NULL);

DROP POLICY IF EXISTS messages_select_member ON public.messages;
CREATE POLICY messages_select_member ON public.messages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.chats c
      JOIN public.events e ON e.id = c.event_id
      WHERE c.id = messages.chat_id AND e.poster_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.chats c
      JOIN public.event_members em ON em.event_id = c.event_id
      WHERE c.id = messages.chat_id AND em.user_id = auth.uid()
    )
  );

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
  v_inserted int;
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

  SELECT * INTO v_like FROM public.event_likes
  WHERE event_id = p_event_id AND user_id = v_user_id FOR UPDATE;

  IF NOT FOUND OR v_like.status NOT IN ('invited', 'confirmed') THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_invited');
  END IF;

  IF v_like.status = 'confirmed' THEN
    SELECT id INTO v_chat_id FROM public.chats WHERE event_id = p_event_id;
    RETURN jsonb_build_object(
      'success', true,
      'chat_id', v_chat_id,
      'is_first', false,
      'role', 'joiner'
    );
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

  IF v_event.spots_filled >= v_event.max_spots THEN
    RETURN jsonb_build_object('success', false, 'error', 'event_full');
  END IF;

  INSERT INTO public.event_members (event_id, user_id)
  VALUES (p_event_id, v_user_id)
  ON CONFLICT (event_id, user_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  UPDATE public.event_likes
  SET status = 'confirmed'
  WHERE event_id = p_event_id AND user_id = v_user_id;

  IF v_inserted > 0 THEN
    UPDATE public.events
    SET spots_filled = spots_filled + 1
    WHERE id = p_event_id
    RETURNING * INTO v_event;
  END IF;

  SELECT id INTO v_chat_id FROM public.chats WHERE event_id = p_event_id;
  v_is_first := v_chat_id IS NULL;

  IF v_is_first THEN
    INSERT INTO public.chats (event_id) VALUES (p_event_id) RETURNING id INTO v_chat_id;

    INSERT INTO public.messages (chat_id, sender_id, is_system, body)
    VALUES (
      v_chat_id,
      NULL,
      true,
      'Ping is live! Joiners can coordinate with the Host here.'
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

-- service_role only: see the note in migration 008.
REVOKE ALL ON FUNCTION public.confirm_event_spot(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_event_spot(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Cron-dedup columns (SEC-22). Filtering logic lands in the Vercel phase
--    (api/cron/reminders.ts, api/cron/ratings.ts) — columns added now so that
--    phase is additive-only.
-- ---------------------------------------------------------------------------
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS ratings_sent_at timestamptz;

-- ---------------------------------------------------------------------------
-- 6. Advisor cleanup: lock search_path on the two 001 trigger functions
--    (set_updated_at, check_event_full) flagged as mutable-search-path.
--    Does not edit the 001 file itself.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_event_full()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.spots_filled >= NEW.max_spots AND NEW.status = 'open' THEN
    NEW.status = 'full';
  END IF;
  RETURN NEW;
END;
$$;
