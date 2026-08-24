-- Inserted between 001 (20250630000001) and 002 (20250630000002) — supabase
-- CLI orders migrations by filename string, and this numeric prefix extends
-- 001's exactly, sorting immediately after it. Do not edit 001-010.
--
-- 001 installs postgis `WITH SCHEMA extensions`. Every function that uses
-- geography/ST_* (004's and later redefinitions of get_feed_candidates,
-- confirm_event_spot) pins `SET search_path = public`. Confirmed by direct
-- diagnostic: the connection's own search_path already includes `extensions`
-- ("$user", public, extensions) — the failure is that `SET search_path`
-- declared ON THE FUNCTION overrides resolution to public-only even during
-- the CREATE FUNCTION type-check itself, independent of the caller's
-- session. So this is not a hosted-vs-local session-default gap; it is a
-- genuine defect in the migration set that a truly fresh apply always hits.
-- It "works" on the hosted project only because postgis most likely already
-- lived in `public` there (Supabase's dashboard default) before migration
-- 001 ran, making its `WITH SCHEMA extensions` a silent no-op.
--
-- `ALTER EXTENSION postgis SET SCHEMA public` is not supported by this
-- packaged build ("extension postgis does not support SET SCHEMA"), so we
-- reinstall it into public directly. Safe here: this immediately follows
-- 001, before any row exists, and only two empty geography columns
-- (profiles.location, events.location) depend on it.
DROP VIEW public.profiles_public;
ALTER TABLE public.profiles DROP COLUMN location;
ALTER TABLE public.events DROP COLUMN location;

DROP EXTENSION postgis;
CREATE EXTENSION postgis WITH SCHEMA public;

ALTER TABLE public.profiles ADD COLUMN location geography(POINT, 4326);
ALTER TABLE public.events ADD COLUMN location geography(POINT, 4326) NOT NULL;

CREATE INDEX profiles_location_idx ON public.profiles USING GIST (location);
CREATE INDEX events_location_idx ON public.events USING GIST (location);

-- Recreate exactly as defined in 001 (view was dropped above to free the column).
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
