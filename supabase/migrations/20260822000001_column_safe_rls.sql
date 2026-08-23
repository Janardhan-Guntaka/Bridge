-- Migration 007: Column-safe RLS. Do not edit 001-006.
-- Closes SEC-01 (trust fields readable/writable), SEC-02 (Host can edit protected
-- event columns), SEC-04 (self-like-of-own-ping / self-confirm via event_likes),
-- SEC-14 (notifications UPDATE not limited to read_at).

-- ---------------------------------------------------------------------------
-- 1. profiles (SEC-01): drop the wide-open public SELECT. Non-owners must read
--    via profiles_public (already granted to authenticated/anon, already used
--    by mobile/lib/use-ping-detail.ts). Owner keeps full-column SELECT.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_select_public ON public.profiles;

-- Distinguishes trusted internal writers (postgres/service_role/supabase_admin,
-- i.e. anything with rolbypassrls) from real end-user requests (anon/authenticated,
-- the only roles PostgREST executes end-user requests as). Deliberately NOT based
-- on auth.role()/the JWT claim GUC: that claim is absent for pg_cron jobs and for
-- any SECURITY DEFINER function reached without a service-role JWT on the
-- connection (e.g. confirm_event_spot, expire_events) -- an earlier version of
-- these triggers checked auth.role() and silently reverted those functions' own
-- legitimate writes. Caught via manual testing; see the security review's SEC-02 note.
CREATE OR REPLACE FUNCTION public.is_trusted_writer()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce((SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user), false);
$$;

-- Lock trust/moderation columns: only trusted writers may change them.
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

DROP TRIGGER IF EXISTS profiles_protect_trust_columns ON public.profiles;
CREATE TRIGGER profiles_protect_trust_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_trust_columns();

-- ---------------------------------------------------------------------------
-- 2. events (SEC-02): Host may edit descriptive fields only. spots_filled,
--    status, expires_at, max_spots, poster_id, location, starts_at are
--    service_role-only (set by RPCs / cron).
-- ---------------------------------------------------------------------------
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

DROP TRIGGER IF EXISTS events_protect_protected_columns ON public.events;
CREATE TRIGGER events_protect_protected_columns
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.protect_event_protected_columns();

-- ---------------------------------------------------------------------------
-- 3. event_likes (SEC-04): INSERT only as 'liked', never on your own ping.
--    UPDATE (by the liker) may only self-decline; invite/confirm remain
--    service-role-only (Vercel routes / confirm_event_spot RPC).
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS event_likes_insert_own ON public.event_likes;
CREATE POLICY event_likes_insert_own ON public.event_likes
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND status = 'liked'
    AND NOT EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_likes.event_id AND e.poster_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS event_likes_update_own ON public.event_likes;
CREATE POLICY event_likes_update_own ON public.event_likes
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND status = 'declined');

-- ---------------------------------------------------------------------------
-- 4. notifications (SEC-14): owner may only flip read_at.
-- ---------------------------------------------------------------------------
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

DROP TRIGGER IF EXISTS notifications_protect_columns ON public.notifications;
CREATE TRIGGER notifications_protect_columns
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.protect_notification_columns();

-- ---------------------------------------------------------------------------
-- 5. SEC-08 residual: handle_new_user is a trigger function (auth.users
--    AAFTER INSERT), never meant to be called directly as an RPC. Close the
--    default PUBLIC EXECUTE noted as unresolved in the security review.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
