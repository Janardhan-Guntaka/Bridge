import {
  apiPost,
  ApiError,
} from "./api";
import type {
  ConfirmRequest,
  ConfirmResponse,
  CreateEventRequest,
  CreateEventResponse,
  FeedRequest,
  FeedResponse,
  InviteRequest,
  InviteResponse,
  LikeRequest,
  LikeResponse,
} from "./types";

export { ApiError };

export function fetchFeed(body: FeedRequest, accessToken?: string | null) {
  return apiPost<FeedResponse, FeedRequest>("/api/feed", body, { accessToken });
}

export function createPing(body: CreateEventRequest, accessToken: string) {
  return apiPost<CreateEventResponse, CreateEventRequest>(
    "/api/events/create",
    body,
    { accessToken, idempotent: true }
  );
}

export function likePing(body: LikeRequest, accessToken: string) {
  return apiPost<LikeResponse, LikeRequest>("/api/events/like", body, {
    accessToken,
    idempotent: true,
  });
}

export function inviteJoiner(body: InviteRequest, accessToken: string) {
  return apiPost<InviteResponse, InviteRequest>("/api/events/invite", body, {
    accessToken,
    idempotent: true,
  });
}

export function confirmSpot(body: ConfirmRequest, accessToken: string) {
  return apiPost<ConfirmResponse, ConfirmRequest>("/api/events/confirm", body, {
    accessToken,
    idempotent: true,
  });
}
