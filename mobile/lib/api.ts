import * as Crypto from "expo-crypto";
import { Platform } from "react-native";

function defaultApiUrl(): string {
  if (Platform.OS === "android") return "http://10.0.2.2:3000";
  return "http://localhost:3000";
}

export function getApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  return fromEnv || defaultApiUrl();
}

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(message: string, status: number, payload: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

function errorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    const err = (payload as { error: unknown }).error;
    if (typeof err === "string") return err;
    if (err && typeof err === "object") return fallback;
  }
  return fallback;
}

export async function apiPost<TResponse, TBody>(
  path: string,
  body: TBody,
  options: { accessToken?: string | null; idempotent?: boolean } = {}
): Promise<TResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  if (options.idempotent) {
    headers["Idempotency-Key"] = Crypto.randomUUID();
  }

  const res = await fetch(`${getApiUrl()}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const payload: unknown = await res.json().catch(() => null);

  if (!res.ok) {
    throw new ApiError(
      errorMessage(payload, `Request failed (${res.status})`),
      res.status,
      payload
    );
  }

  return payload as TResponse;
}
