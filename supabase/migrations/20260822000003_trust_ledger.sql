-- Migration 009: Trust and report idempotency. Do not edit 001-008.
-- Closes SEC-09 (trust bonus/penalty replay), SEC-22 (monthly decay replay),
-- SEC-10/SEC-11 (report penalty validation + actor binding).

-- ---------------------------------------------------------------------------
-- 1. Ledgers
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trust_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('attended_bonus', 'no_show_penalty')),
  delta int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id, kind)
);

ALTER TABLE public.trust_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trust_adjustments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.trust_adjustments TO service_role;
CREATE POLICY trust_adjustments_deny_all ON public.trust_adjustments
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.trust_decay_log (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  period date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, period)
);

ALTER TABLE public.trust_decay_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trust_decay_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.trust_decay_log TO service_role;
CREATE POLICY trust_decay_log_deny_all ON public.trust_decay_log
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ---------------------------------------------------------------------------
-- 2. apply_no_show_penalty / apply_attended_bonus: per-event idempotent.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_no_show_penalty(p_user_id uuid, p_event_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count int;
BEGIN
  INSERT INTO public.trust_adjustments (event_id, user_id, kind, delta)
  VALUES (p_event_id, p_user_id, 'no_show_penalty', -15)
  ON CONFLICT (event_id, user_id, kind) DO NOTHING;

  IF NOT FOUND THEN
    RETURN;
  END IF;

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

CREATE OR REPLACE FUNCTION public.apply_attended_bonus(p_user_id uuid, p_event_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.trust_adjustments (event_id, user_id, kind, delta)
  VALUES (p_event_id, p_user_id, 'attended_bonus', 10)
  ON CONFLICT (event_id, user_id, kind) DO NOTHING;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.profiles
  SET trust_score = LEAST(trust_score + 10, 150)
  WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_no_show_penalty(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_attended_bonus(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_no_show_penalty(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_attended_bonus(uuid, uuid) TO service_role;

-- Old single-arg signatures are superseded; drop them so nothing calls them by mistake.
DROP FUNCTION IF EXISTS public.apply_no_show_penalty(uuid);
DROP FUNCTION IF EXISTS public.apply_attended_bonus(uuid);

-- ---------------------------------------------------------------------------
-- 3. apply_trust_decay: idempotent per (user, calendar month).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_trust_decay()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period date := date_trunc('month', now())::date;
  v_updated int;
BEGIN
  WITH eligible AS (
    SELECT p.id
    FROM public.profiles p
    WHERE p.trust_score < 150
      AND NOT EXISTS (
        SELECT 1 FROM public.meetup_reactions mr
        WHERE mr.to_user_id = p.id
          AND mr.reaction = 'no_show'
          AND mr.created_at > now() - interval '30 days'
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.trust_decay_log d
        WHERE d.user_id = p.id AND d.period = v_period
      )
  ),
  logged AS (
    INSERT INTO public.trust_decay_log (user_id, period)
    SELECT id, v_period FROM eligible
    ON CONFLICT DO NOTHING
    RETURNING user_id
  )
  UPDATE public.profiles p
  SET trust_score = LEAST(p.trust_score + 5, 150)
  FROM logged
  WHERE p.id = logged.user_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. apply_report_penalty: validate pending + matching report; bind actor to
--    auth.uid() (falls back to NULL "system" actor for service_role/cron).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_report_penalty(p_report_id uuid, p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid;
  v_updated_id uuid;
BEGIN
  v_actor_id := auth.uid();

  UPDATE public.reports
  SET status = 'confirmed', reviewed_at = now()
  WHERE id = p_report_id
    AND status = 'pending'
    AND reported_id = p_user_id
  RETURNING id INTO v_updated_id;

  IF v_updated_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'report_not_pending_or_mismatched');
  END IF;

  UPDATE public.profiles
  SET trust_score = GREATEST(trust_score - 20, 0)
  WHERE id = p_user_id;

  INSERT INTO public.audit_log (actor_id, action, target_type, target_id, metadata)
  VALUES (v_actor_id, 'report_confirmed', 'report', p_report_id, jsonb_build_object('reported_id', p_user_id));

  RETURN jsonb_build_object('success', true);
END;
$$;

DROP FUNCTION IF EXISTS public.apply_report_penalty(uuid, uuid, uuid);

REVOKE ALL ON FUNCTION public.apply_report_penalty(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_report_penalty(uuid, uuid) TO service_role;
