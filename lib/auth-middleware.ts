import { getSupabaseWithAuth } from "./supabase-server";

export interface AuthResult {
  userId: string;
  accessToken: string;
  /** auth.users.phone_confirmed_at -- see requirePhoneVerified. */
  phoneVerified: boolean;
}

export interface AuthError {
  error: string;
  status: 401 | 403;
}

export async function requireAuth(
  req: { headers: { authorization?: string } }
): Promise<AuthResult | AuthError> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return { error: "Missing or invalid Authorization header", status: 401 };
  }

  const accessToken = header.slice(7);
  const supabase = getSupabaseWithAuth(accessToken);
  const { data, error } = await supabase.auth.getUser(accessToken);

  if (error || !data.user) {
    return { error: "Invalid or expired token", status: 401 };
  }

  return {
    userId: data.user.id,
    accessToken,
    phoneVerified: Boolean(data.user.phone_confirmed_at),
  };
}

/**
 * Every account must verify a phone number, and auth.users.phone is UNIQUE, so
 * this is what limits a person to one account. Gating it only in the app would
 * be theatre -- anyone with a valid JWT could call these routes directly -- so
 * mutating routes check it here as well.
 */
export function requirePhoneVerified(auth: AuthResult): AuthError | null {
  if (auth.phoneVerified) return null;
  return { error: "phone_verification_required", status: 403 };
}

export function isAuthError(
  result: AuthResult | AuthError
): result is AuthError {
  return "error" in result;
}

export async function optionalAuth(
  req: { headers: { authorization?: string } }
): Promise<AuthResult | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;

  const result = await requireAuth(req);
  if (isAuthError(result)) return null;
  return result;
}

export function verifyCronSecret(req: { headers: { authorization?: string } }): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.authorization === `Bearer ${secret}`;
}

export function verifyBasicAuth(req: { headers: { authorization?: string } }): boolean {
  const expected = process.env.ADMIN_BASIC_AUTH;
  if (!expected) return false;

  const header = req.headers.authorization;
  if (!header?.startsWith("Basic ")) return false;

  const decoded = Buffer.from(header.slice(6), "base64").toString("utf-8");
  return decoded === expected;
}

export function verifyWebhookSecret(req: {
  headers: { [key: string]: string | string[] | undefined };
}): boolean {
  const secret = process.env.SUPABASE_WEBHOOK_SECRET;
  if (!secret) return false;
  const header = req.headers["x-webhook-secret"];
  const value = Array.isArray(header) ? header[0] : header;
  return value === secret;
}
