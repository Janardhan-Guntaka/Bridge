-- Migration 001: extensions, profiles, events

CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Enums
-- Roles are per-event only: Host = events.poster_id, Joiner = event_members (no static Local/Newcomer).
CREATE TYPE public.event_status AS ENUM ('open', 'full', 'cancelled', 'completed');

-- Profiles (1:1 with auth.users) — every account is just a user
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  avatar_url text,
  bio text,
  interests text[] NOT NULL DEFAULT '{}',
  trust_score int NOT NULL DEFAULT 100 CHECK (trust_score >= 0 AND trust_score <= 150),
  no_show_count int NOT NULL DEFAULT 0 CHECK (no_show_count >= 0),
  cooldown_until timestamptz,
  location geography(POINT, 4326),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX profiles_location_idx ON public.profiles USING GIST (location);

-- Events (pings). poster_id = Host for that session.
CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poster_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  category text NOT NULL,
  location geography(POINT, 4326) NOT NULL,
  place_name text NOT NULL,
  starts_at timestamptz NOT NULL,
  max_spots int NOT NULL CHECK (max_spots > 0),
  spots_filled int NOT NULL DEFAULT 0 CHECK (spots_filled >= 0),
  status public.event_status NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT spots_within_max CHECK (spots_filled <= max_spots)
);

CREATE INDEX events_location_idx ON public.events USING GIST (location);
CREATE INDEX events_starts_at_idx ON public.events (starts_at);
CREATE INDEX events_status_idx ON public.events (status);
CREATE INDEX events_poster_id_idx ON public.events (poster_id);

-- Updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER events_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.raw_user_meta_data->>'full_name', 'New user'),
    NEW.raw_user_meta_data->>'avatar_url'
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- RLS: profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT USING (auth.uid() = id);

CREATE POLICY profiles_select_public ON public.profiles
  FOR SELECT USING (true);

-- Hide trust_score from direct profile reads (expose via get_queue_with_trust only)
CREATE OR REPLACE VIEW public.profiles_public AS
SELECT
  id,
  display_name,
  avatar_url,
  bio,
  interests,
  location,
  created_at,
  updated_at
FROM public.profiles;

GRANT SELECT ON public.profiles_public TO authenticated, anon;

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- RLS: events
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

CREATE POLICY events_select_all ON public.events
  FOR SELECT USING (true);

CREATE POLICY events_insert_own ON public.events
  FOR INSERT WITH CHECK (auth.uid() = poster_id);

CREATE POLICY events_update_own ON public.events
  FOR UPDATE USING (auth.uid() = poster_id)
  WITH CHECK (auth.uid() = poster_id);

CREATE POLICY events_delete_own ON public.events
  FOR DELETE USING (auth.uid() = poster_id);

-- Mark event full when spots filled
CREATE OR REPLACE FUNCTION public.check_event_full()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.spots_filled >= NEW.max_spots AND NEW.status = 'open' THEN
    NEW.status = 'full';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER events_check_full
  BEFORE UPDATE OF spots_filled ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.check_event_full();
