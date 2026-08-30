-- Correction: 008 accidentally re-granted `authenticated` EXECUTE on
-- confirm_event_spot, undoing 006's SEC-06 fix (service_role-only; direct
-- client RPC calls must go through Vercel, which does its own JWT check).
REVOKE EXECUTE ON FUNCTION public.confirm_event_spot(uuid, uuid) FROM authenticated;
