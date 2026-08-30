-- Close the remaining pre-existing (001) search_path warnings while we're
-- hardening this area. Does not edit the 001 file; applied as a later
-- migration per the "don't edit applied migrations" rule.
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
