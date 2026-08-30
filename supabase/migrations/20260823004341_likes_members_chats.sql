-- Migration 002: likes, members, chats, messages, push_tokens

CREATE TYPE public.like_status AS ENUM ('liked', 'invited', 'declined', 'confirmed');

CREATE TABLE public.event_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status public.like_status NOT NULL DEFAULT 'liked',
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);

CREATE INDEX event_likes_event_id_idx ON public.event_likes (event_id);
CREATE INDEX event_likes_user_id_idx ON public.event_likes (user_id);
CREATE INDEX event_likes_status_idx ON public.event_likes (status);

CREATE TRIGGER event_likes_updated_at
  BEFORE UPDATE ON public.event_likes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.event_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);

CREATE INDEX event_members_event_id_idx ON public.event_members (event_id);
CREATE INDEX event_members_user_id_idx ON public.event_members (user_id);

CREATE TABLE public.chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL UNIQUE REFERENCES public.events(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX messages_chat_id_idx ON public.messages (chat_id, created_at);

CREATE TABLE public.push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, token)
);

CREATE INDEX push_tokens_user_id_idx ON public.push_tokens (user_id);

CREATE TRIGGER push_tokens_updated_at
  BEFORE UPDATE ON public.push_tokens
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS: event_likes
ALTER TABLE public.event_likes ENABLE ROW LEVEL SECURITY;

CREATE POLICY event_likes_select_own ON public.event_likes
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY event_likes_select_poster ON public.event_likes
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_likes.event_id AND e.poster_id = auth.uid()
    )
  );

CREATE POLICY event_likes_insert_own ON public.event_likes
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY event_likes_update_own ON public.event_likes
  FOR UPDATE USING (auth.uid() = user_id);

-- RLS: event_members
ALTER TABLE public.event_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY event_members_select_participant ON public.event_members
  FOR SELECT USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_members.event_id AND e.poster_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.event_members em
      WHERE em.event_id = event_members.event_id AND em.user_id = auth.uid()
    )
  );

-- RLS: chats
ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY;

CREATE POLICY chats_select_member ON public.chats
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = chats.event_id AND e.poster_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.event_members em
      WHERE em.event_id = chats.event_id AND em.user_id = auth.uid()
    )
  );

-- RLS: messages
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY messages_select_member ON public.messages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.chats c
      JOIN public.events e ON e.id = c.event_id
      WHERE c.id = messages.chat_id AND e.poster_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.chats c
      JOIN public.event_members em ON em.event_id = c.event_id
      WHERE c.id = messages.chat_id AND em.user_id = auth.uid()
    )
  );

CREATE POLICY messages_insert_member ON public.messages
  FOR INSERT WITH CHECK (
    auth.uid() = sender_id
    AND (
      EXISTS (
        SELECT 1 FROM public.chats c
        JOIN public.events e ON e.id = c.event_id
        WHERE c.id = messages.chat_id AND e.poster_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.chats c
        JOIN public.event_members em ON em.event_id = c.event_id
        WHERE c.id = messages.chat_id AND em.user_id = auth.uid()
      )
    )
  );

-- RLS: push_tokens
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY push_tokens_select_own ON public.push_tokens
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY push_tokens_insert_own ON public.push_tokens
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY push_tokens_update_own ON public.push_tokens
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY push_tokens_delete_own ON public.push_tokens
  FOR DELETE USING (auth.uid() = user_id);

-- Enable Realtime for messages and event spot counter
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.events;
