import { color } from "./theme";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export function remainingMs(expiresAt: string, now = Date.now()): number {
  return new Date(expiresAt).getTime() - now;
}

export function isExpired(expiresAt: string, now = Date.now()): boolean {
  return remainingMs(expiresAt, now) <= 0;
}

export function formatTtl(expiresAt: string, now = Date.now()): string {
  const ms = remainingMs(expiresAt, now);
  if (ms <= 0) return "expired";
  if (ms < MINUTE) return "<1m";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`;
  const hours = Math.floor(ms / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

export function fuseFraction(
  startsAt: string,
  expiresAt: string,
  now = Date.now()
): number {
  const start = new Date(startsAt).getTime();
  const end = new Date(expiresAt).getTime();
  const span = Math.max(end - start, 1);
  return Math.max(0, Math.min(1, (end - now) / span));
}

export function fuseColor(expiresAt: string, now = Date.now()): string {
  const ms = remainingMs(expiresAt, now);
  if (ms <= 0) return color.inkMuted;
  if (ms < 30 * MINUTE) return color.flare;
  if (ms < 60 * MINUTE) return color.sodium;
  return color.radio;
}

export function formatDistanceKm(km: number): string {
  if (km < 0.1) return "nearby";
  if (km < 1) return `${Math.round(km * 10) / 10} km`;
  return `${Math.round(km * 10) / 10} km`;
}

export function spotsLabel(filled: number, max: number): string {
  const open = Math.max(0, max - filled);
  if (open === 0) return "full";
  return `${open} of ${max} open`;
}
