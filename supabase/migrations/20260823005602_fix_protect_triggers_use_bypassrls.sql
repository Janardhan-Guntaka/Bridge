-- Correction to 007: the protect-columns triggers checked auth.role() =
-- 'service_role', which reflects only the *original* JWT claim on the
-- connection. That claim is absent for pg_cron (expire_events) and for any
-- caller that reaches these tables through a SECURITY DEFINER function
-- without itself carrying a service-role JWT (e.g. confirm_event_spot when
-- exercised outside a real PostgREST service-role request). Those writes
-- were being silently reverted -- confirmed via manual testing (expire_events
-- and confirm_event_spot's spots_filled increment both no-opped).
--
-- Fix: key off rolbypassrls of the *actual executing role* instead.
-- postgres/service_role/supabase_admin all have rolbypassrls = true (these
-- are exactly the roles that own/run our SECURITY DEFINER functions and
-- pg_cron jobs). anon/authenticated -- the only roles PostgREST actually
-- executes end-user requests as -- have rolbypassrls = false. This
-- correctly allows trusted internal writes while still blocking direct
-- client UPDATEs, without depending on JWT claim propagation.

CREATE OR REPLACE FUNCTION public.is_trusted_writer()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce((SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user), false);
$$;

CREATE OR REPLACE FUNCTION public.protect_profile_trust_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_trusted_writer() THEN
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
  IF NOT public.is_trusted_writer() THEN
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
  IF NOT public.is_trusted_writer() THEN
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
