import type { Database } from "../../types/supabase";

export type EventRow = Database["public"]["Tables"]["events"]["Row"];
export type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];
export type PublicProfile = Database["public"]["Views"]["profiles_public"]["Row"];
export type LikeRow = Database["public"]["Tables"]["event_likes"]["Row"];
export type MessageRow = Database["public"]["Tables"]["messages"]["Row"];
export type NotificationRow = Database["public"]["Tables"]["notifications"]["Row"];
export type ChatRow = Database["public"]["Tables"]["chats"]["Row"];
export type QueueRow = Database["public"]["Functions"]["get_queue_with_trust"]["Returns"][number];

/** Mirrors `schemas/api.ts` feed request — do not invent extra fields. */
export type FeedRequest = {
  lat: number;
  lng: number;
  radius_km?: number;
  category?: string | null;
};

export type RankedEvent = {
  id: string;
  poster_id: string;
  title: string;
  description: string | null;
  category: string;
  activity_emoji: string;
  place_name: string;
  starts_at: string;
  expires_at: string;
  max_spots: number;
  spots_filled: number;
  distance_km: number;
  poster_interests: string[];
  created_at: string;
  score: number;
  score_breakdown: {
    ttl: number;
    distance: number;
    interests: number;
    spots: number;
  };
};

export type FeedResponse = {
  events: RankedEvent[];
  cached: boolean;
};

/** Mirrors `schemas/api.ts` createEventRequestSchema. */
export type CreateEventRequest = {
  lat: number;
  lng: number;
  activity_emoji: string;
  category: string;
  duration_minutes: number;
  title?: string;
  description?: string | null;
  place_name?: string;
  max_spots?: number;
};

export type CreateEventResponse = {
  success: true;
  duplicate?: boolean;
  event?: EventRow;
  role?: "host";
  expires_at?: string;
};

export type LikeRequest = { event_id: string };
export type LikeResponse = { success: true; duplicate?: boolean; like?: LikeRow };

export type InviteRequest = { event_id: string; user_id: string };
export type InviteResponse = {
  success: true;
  duplicate?: boolean;
  like?: LikeRow;
  role?: "joiner";
};

export type ConfirmRequest = { event_id: string };
export type ConfirmResponse = {
  success: boolean;
  chat_id?: string;
  is_first?: boolean;
  role?: "host" | "joiner";
  error?: string;
  duplicate?: boolean;
};

export type WarningTier = "none" | "caution" | "low";
