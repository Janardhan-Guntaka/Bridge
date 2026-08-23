-- Migration 008: Occupancy correctness, recursion-safe participant checks,
-- TTL enforcement on likes/messages. Do not edit 001-007.
-- Closes SEC-05 (spots_filled drift), SEC-03 (recursive RLS on event_members),
-- SEC-18 (TTL not enforced on direct like/message inserts).

-- ---------------------------------------------------------------------------
-- 1. is_event_participant(): SECURITY DEFINER helper. Runs as the function
--    owner (postgres), which is exempt from event_members' own RLS (no FORCE
--    ROW LEVEL SECURITY is set on that table), so this reads event_members
--    without re-entering event_members' SELECT policy -> no recursion.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_event_participant(p_event_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.event_members em
    WHERE em.event_id = p_event_id AND em.user_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_event_participant(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_event_participant(uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS event_members_select_participant ON public.event_members;
CREATE POLICY event_members_select_participant ON public.event_members
  FOR SELECT USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_members.event_id AND e.poster_id = auth.uid()
    )
    OR public.is_event_participant(event_members.event_id, auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 2. TTL/status enforcement on direct client writes (SEC-18). Vercel already
--    checks this in application code; this closes the direct-SDK bypass.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_event_live(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.events e
    WHERE e.id = p_event_id
      AND e.status IN ('open', 'full')
      AND e.expires_at > now()
  );
$$;

REVOKE ALL ON FUNCTION public.is_event_live(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_event_live(uuid) TO authenticated, service_role;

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
  );

DROP POLICY IF EXISTS messages_insert_member ON public.messages;
CREATE POLICY messages_insert_member ON public.messages
  FOR INSERT WITH CHECK (
    auth.uid() = sender_id
    AND (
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
    )
    AND EXISTS (
      SELECT 1 FROM public.chats c
      WHERE c.id = messages.chat_id AND public.is_event_live(c.event_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 3. confirm_event_spot (SEC-05): only increment spots_filled when the
--    event_members insert actually adds a row. A retried/duplicate confirm
--    (e.g. Vercel idempotency-key edge case, client double-tap) becomes a
--    no-op that still returns the existing chat info.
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

  -- Already confirmed (retry/duplicate call): return existing chat, no re-count.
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

-- service_role only: 006 (SEC-06) deliberately revoked `authenticated` EXECUTE
-- here so direct-SDK confirms are impossible; only Vercel (after its own JWT
-- check via requireAuth) may call this.
REVOKE ALL ON FUNCTION public.confirm_event_spot(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_event_spot(uuid, uuid) TO service_role;
