-- A Joiner liking a ping is a request to join, but there was no notification
-- type for it and api/events/like.ts sent nothing at all -- so the Host was
-- never told anyone wanted in, and the queue only got looked at by accident.
--
-- 'general' would have worked but carries no meaning for the client, which
-- routes on `type` to decide where a tap should land (the Host queue, here).
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'join_request';
