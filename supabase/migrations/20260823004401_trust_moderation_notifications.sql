-- Migration 003: reactions, reports, blocks, reconnect, notifications, audit

CREATE TYPE public.reaction_type AS ENUM ('attended', 'no_show', 'great');
CREATE TYPE public.report_status AS ENUM ('pending', 'confirmed', 'dismissed');
CREATE TYPE public.notification_type AS ENUM (
  'invite',
  'spot_confirmed',
  'event_reminder',
  'rating_prompt',
  'reconnect',
  'report_update',
  'general'
);

CREATE TABLE public.meetup_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  from_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  to_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction public.reaction_type NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, from_user_id, to_user_id)
);

CREATE INDEX meetup_reactions_event_id_idx ON public.meetup_reactions (event_id);
CREATE INDEX meetup_reactions_to_user_id_idx ON public.meetup_reactions (to_user_id);

CREATE TABLE public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reported_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
  reason text NOT NULL,
  status public.report_status NOT NULL DEFAULT 'pending',
  admin_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

CREATE INDEX reports_status_idx ON public.reports (status);
CREATE INDEX reports_reported_id_idx ON public.reports (reported_id);

CREATE TABLE public.user_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE INDEX user_blocks_blocker_id_idx ON public.user_blocks (blocker_id);

CREATE TABLE public.reconnect_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  suggested_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, suggested_user_id, event_id)
);

CREATE INDEX reconnect_suggestions_user_id_idx ON public.reconnect_suggestions (user_id);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type public.notification_type NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notifications_user_id_idx ON public.notifications (user_id, created_at DESC);

CREATE TABLE public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_log_created_at_idx ON public.audit_log (created_at DESC);

-- RLS: meetup_reactions
ALTER TABLE public.meetup_reactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY meetup_reactions_select_participant ON public.meetup_reactions
  FOR SELECT USING (
    auth.uid() = from_user_id
    OR auth.uid() = to_user_id
    OR EXISTS (
      SELECT 1 FROM public.event_members em
      WHERE em.event_id = meetup_reactions.event_id AND em.user_id = auth.uid()
    )
  );

CREATE POLICY meetup_reactions_insert_own ON public.meetup_reactions
  FOR INSERT WITH CHECK (
    auth.uid() = from_user_id
    AND EXISTS (
      SELECT 1 FROM public.event_members em
      WHERE em.event_id = meetup_reactions.event_id AND em.user_id = auth.uid()
    )
  );

-- RLS: reports (insert only — no auto trust change)
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY reports_insert_own ON public.reports
  FOR INSERT WITH CHECK (auth.uid() = reporter_id);

CREATE POLICY reports_select_own ON public.reports
  FOR SELECT USING (auth.uid() = reporter_id);

-- RLS: user_blocks
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_blocks_select_own ON public.user_blocks
  FOR SELECT USING (auth.uid() = blocker_id);

CREATE POLICY user_blocks_insert_own ON public.user_blocks
  FOR INSERT WITH CHECK (auth.uid() = blocker_id);

CREATE POLICY user_blocks_delete_own ON public.user_blocks
  FOR DELETE USING (auth.uid() = blocker_id);

-- RLS: reconnect_suggestions
ALTER TABLE public.reconnect_suggestions ENABLE ROW LEVEL SECURITY;

CREATE POLICY reconnect_suggestions_select_own ON public.reconnect_suggestions
  FOR SELECT USING (auth.uid() = user_id);

-- RLS: notifications
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE USING (auth.uid() = user_id);

-- audit_log: service role only (no user policies);
