-- Advisor cleanup: explicit deny-all on trust ledger tables (matches
-- audit_log's pattern — service_role bypasses RLS, this documents intent
-- and silences the "RLS enabled, no policy" advisory), lock down search_path
-- on the new column-protection triggers, and close the handle_new_user
-- PUBLIC EXECUTE residual noted in the security review (SEC-08).

CREATE POLICY trust_adjustments_deny_all ON public.trust_adjustments
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY trust_decay_log_deny_all ON public.trust_decay_log
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.protect_profile_trust_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    NEW.trust_score := OLD.trust_score;
    NEW.no_show_count := OLD.no_show_count;
    NEW.cooldown_until := OLD.cooldown_until;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_event_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    NEW.spots_filled := OLD.spots_filled;
    NEW.status := OLD.status;
    NEW.expires_at := OLD.expires_at;
    NEW.max_spots := OLD.max_spots;
    NEW.poster_id := OLD.poster_id;
    NEW.location := OLD.location;
    NEW.starts_at := OLD.starts_at;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_notification_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    NEW.user_id := OLD.user_id;
    NEW.type := OLD.type;
    NEW.title := OLD.title;
    NEW.body := OLD.body;
    NEW.data := OLD.data;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
