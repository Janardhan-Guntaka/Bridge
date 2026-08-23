import { z } from "zod";

export const feedRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radius_km: z.number().min(1).max(100).optional().default(25),
  category: z.string().optional().nullable(),
});

export const createEventRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  activity_emoji: z.string().min(1).max(16),
  category: z.string().min(1).max(64),
  duration_minutes: z.number().int().min(15).max(480),
  title: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).optional().nullable(),
  place_name: z.string().min(1).max(200).optional(),
  max_spots: z.number().int().min(1).max(20).optional().default(4),
});

export const likeRequestSchema = z.object({
  event_id: z.string().uuid(),
});

export const inviteRequestSchema = z.object({
  event_id: z.string().uuid(),
  user_id: z.string().uuid(),
});

export const confirmRequestSchema = z.object({
  event_id: z.string().uuid(),
});

export const confirmResponseSchema = z.object({
  success: z.boolean(),
  chat_id: z.string().uuid().optional(),
  is_first: z.boolean().optional(),
  role: z.enum(["host", "joiner"]).optional(),
  error: z.string().optional(),
});

export const pushSendEventSchema = z.object({
  user_ids: z.array(z.string().uuid()),
  title: z.string(),
  body: z.string(),
  data: z.record(z.unknown()).optional(),
});

export const webhookPayloadSchema = z.object({
  type: z.enum(["INSERT", "UPDATE", "DELETE"]),
  table: z.string(),
  schema: z.string(),
  record: z.record(z.unknown()).nullable(),
  old_record: z.record(z.unknown()).nullable(),
});

export const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded", "error"]),
  db: z.boolean(),
  cache: z.boolean(),
  queue: z.boolean(),
  version: z.string(),
});

export type FeedRequest = z.infer<typeof feedRequestSchema>;
export type CreateEventRequest = z.infer<typeof createEventRequestSchema>;
export type LikeRequest = z.infer<typeof likeRequestSchema>;
export type InviteRequest = z.infer<typeof inviteRequestSchema>;
export type ConfirmRequest = z.infer<typeof confirmRequestSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
