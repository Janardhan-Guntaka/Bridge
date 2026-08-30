-- Migration 007: Column-safe RLS. Do not edit 001-006.
-- Closes SEC-01 (trust fields readable/writable), SEC-02 (Host can edit protected
-- event columns), SEC-04 (self-like-of-own-ping / self-confirm via event_likes),
-- SEC-14 (notifications UPDATE not limited to read_at).

DROP POLICY IF EXISTS profiles_select_public ON public.profiles;

CREATE OR REPLACE FUNCTION public.protect_profile_trust_columns()
RETURNS trigger
LANGUAGE plpgsql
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

DROP TRIGGER IF EXISTS profiles_protect_trust_columns ON public.profiles;
CREATE TRIGGER profiles_protect_trust_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_trust_columns();

CREATE OR REPLACE FUNCTION public.protect_event_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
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

DROP TRIGGER IF EXISTS events_protect_protected_columns ON public.events;
CREATE TRIGGER events_protect_protected_columns
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.protect_event_protected_columns();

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

CREATE OR REPLACE FUNCTION public.protect_notification_columns()
RETURNS trigger
LANGUAGE plpgsql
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

DROP TRIGGER IF EXISTS notifications_protect_columns ON public.notifications;
CREATE TRIGGER notifications_protect_columns
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.protect_notification_columns();
