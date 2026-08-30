import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { supabase } from "./supabase";

// Lets the browser sheet hand control back to the app when it redirects.
WebBrowser.maybeCompleteAuthSession();

export type OAuthProvider = "google" | "apple";

/**
 * Which sign-in methods the UI offers. Every method below is fully implemented;
 * these flags control what is *shown*, so enabling one is a one-line change
 * once its provider is configured in the Supabase dashboard.
 *
 *   google — live
 *   phone  — planned for v1, needs a paid SMS provider (see AUTH_SETUP.md)
 *   apple  — deferred to v2; also needs the native button before iOS release
 */
export const AUTH_METHODS = {
  google: true,
  /**
   * Phone is NOT a sign-in method. It is a mandatory verification step that
   * every account completes after signing in, whatever method they used --
   * see startPhoneVerification below. auth.users.phone carries a UNIQUE
   * constraint, so one number can only ever hold one account, which is the
   * whole point: it stops one person spinning up several.
   */
  phoneSignIn: false,
  apple: false,
} as const;

/**
 * Where the provider sends the user back to.
 *
 * Must NOT hardcode the `bridge://` scheme: that scheme only exists in a
 * standalone build. Inside Expo Go the app is hosted by Expo Go itself, which
 * only answers to `exp://`, so a `bridge://` redirect makes Safari report
 * "the address is invalid" and the round trip dies before it starts.
 *
 * Linking.createURL picks the right one for whichever runtime we are in:
 *   Expo Go    -> exp://<lan-ip>:8081/--/auth/callback
 *   standalone -> bridge://auth/callback
 *
 * Whatever it produces must be listed under Authentication → URL Configuration
 * → Redirect URLs in the Supabase dashboard.
 */
export const authRedirectUri = Linking.createURL("auth/callback");

if (__DEV__) {
  // Printed so you can copy the exact value into the Supabase allow-list.
  console.log("[auth] redirect URI:", authRedirectUri);
}

export type AuthOutcome =
  | { ok: true }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled?: false; message: string };

const PROVIDER_LABEL: Record<OAuthProvider, string> = {
  google: "Google",
  apple: "Apple",
};

/**
 * Supabase surfaces "provider is not enabled" as a raw API string. Anything a
 * user sees should tell them what to do, so translate the cases we expect.
 */
function readableError(raw: string, provider?: OAuthProvider): string {
  const msg = raw.toLowerCase();
  const who = provider ? PROVIDER_LABEL[provider] : "This sign-in method";

  if (msg.includes("not enabled") || msg.includes("unsupported provider")) {
    return `${who} sign-in isn't switched on for this project yet.`;
  }
  if (msg.includes("redirect") && msg.includes("not allowed")) {
    return "This device's return address isn't on the allow-list yet.";
  }
  if (msg.includes("sms") || msg.includes("phone provider")) {
    return "Text-message verification isn't switched on for this project yet.";
  }
  // The UNIQUE constraint on auth.users.phone surfacing -- this is the
  // duplicate-account block doing its job, so say so plainly.
  if (
    msg.includes("already registered") ||
    msg.includes("already been registered") ||
    msg.includes("already exists") ||
    msg.includes("duplicate")
  ) {
    return "That number is already on another Bridge account. Each number can only be used once.";
  }
  if (msg.includes("invalid token") || msg.includes("expired")) {
    return "That code didn't work. Request a new one.";
  }
  if (msg.includes("rate limit") || msg.includes("too many")) {
    return "Too many attempts. Wait a minute and try again.";
  }
  return raw;
}

/**
 * Browser-based OAuth. Works in Expo Go — no native module, no dev build.
 *
 * Note this is NOT the native "Sign in with Apple" sheet. Apple requires the
 * native button before an iOS app that offers other social logins can ship,
 * so this path is for development; shipping to the App Store needs
 * expo-apple-authentication and a development build.
 */
export async function signInWithProvider(
  provider: OAuthProvider
): Promise<AuthOutcome> {
  const log = (...args: unknown[]) => {
    if (__DEV__) console.log("[auth]", ...args);
  };

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: authRedirectUri,
      // We drive the browser ourselves so we can await the redirect.
      skipBrowserRedirect: true,
    },
  });

  if (error) return { ok: false, message: readableError(error.message, provider) };
  if (!data?.url) {
    return { ok: false, message: `Couldn't start ${PROVIDER_LABEL[provider]} sign-in.` };
  }

  log("opening browser ->", data.url.slice(0, 90));

  // openAuthSessionAsync resolves when the browser hits a URL starting with
  // authRedirectUri -- but in Expo Go that hand-off is unreliable and the promise
  // can hang forever, leaving the button spinning. Race it against a Linking
  // listener so whichever observes the redirect first wins.
  let removeListener: (() => void) | undefined;
  const viaLinking = new Promise<string | null>((resolve) => {
    const sub = Linking.addEventListener("url", (event) => {
      log("deep link received ->", event.url.slice(0, 90));
      resolve(event.url);
    });
    removeListener = () => sub.remove();
  });

  let redirectUrl: string | null = null;
  try {
    const viaBrowser = WebBrowser.openAuthSessionAsync(data.url, authRedirectUri).then(
      (result) => {
        log("browser result ->", result.type);
        return result.type === "success" ? result.url : null;
      }
    );
    redirectUrl = await Promise.race([viaBrowser, viaLinking]);
  } finally {
    removeListener?.();
    // If the sheet is still up (Linking won the race), close it.
    WebBrowser.dismissBrowser?.();
  }

  if (!redirectUrl) {
    log("no redirect url - treating as cancelled");
    return { ok: false, cancelled: true };
  }

  const parsed = Linking.parse(redirectUrl);
  const queryParams = parsed.queryParams ?? {};

  const providerError = queryParams.error_description ?? queryParams.error;
  if (typeof providerError === "string" && providerError) {
    return { ok: false, message: readableError(providerError, provider) };
  }

  // PKCE returns ?code=...; the implicit flow returns tokens in the # fragment.
  // Accept either, so a project configured for either one works.
  const code = queryParams.code;
  if (typeof code === "string" && code) {
    log("exchanging code for session");
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) {
      log("exchange failed ->", exchangeError.message);
      return { ok: false, message: readableError(exchangeError.message, provider) };
    }
    log("signed in via code exchange");
    return { ok: true };
  }

  const fragment = redirectUrl.includes("#") ? redirectUrl.split("#")[1] : "";
  if (fragment) {
    const frag = new URLSearchParams(fragment);
    const access_token = frag.get("access_token");
    const refresh_token = frag.get("refresh_token");
    if (access_token && refresh_token) {
      log("setting session from url fragment");
      const { error: setError } = await supabase.auth.setSession({
        access_token,
        refresh_token,
      });
      if (setError) {
        return { ok: false, message: readableError(setError.message, provider) };
      }
      log("signed in via fragment tokens");
      return { ok: true };
    }
  }

  log("redirect had neither code nor tokens ->", redirectUrl.slice(0, 120));
  return { ok: false, message: "Sign-in came back without a session. Check the redirect URL allow-list." };
}

/** Normalises to E.164, which is the only shape Supabase accepts. */
export function toE164(raw: string, defaultCountryCode = "1"): string {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (trimmed.startsWith("+")) return `+${digits}`;
  return `+${defaultCountryCode}${digits}`;
}

export function isPlausiblePhone(raw: string): boolean {
  const digits = toE164(raw).replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

export async function sendPhoneOtp(phone: string): Promise<AuthOutcome> {
  const { error } = await supabase.auth.signInWithOtp({ phone: toE164(phone) });
  if (error) return { ok: false, message: readableError(error.message) };
  return { ok: true };
}

export async function verifyPhoneOtp(
  phone: string,
  token: string
): Promise<AuthOutcome> {
  const { error } = await supabase.auth.verifyOtp({
    phone: toE164(phone),
    token: token.trim(),
    type: "sms",
  });
  if (error) return { ok: false, message: readableError(error.message) };
  return { ok: true };
}


// ---------------------------------------------------------------------------
// Mandatory phone verification (post-auth)
//
// Attaches a phone number to the CURRENT signed-in user, rather than creating
// an account from a number. Runs after email or Google sign-in alike.
// ---------------------------------------------------------------------------

/** Sends a code and stages the number on the signed-in user. */
export async function startPhoneVerification(phone: string): Promise<AuthOutcome> {
  const { error } = await supabase.auth.updateUser({ phone: toE164(phone) });
  if (error) return { ok: false, message: readableError(error.message) };
  return { ok: true };
}

/**
 * Confirms the code. Note the OTP type is "phone_change", not "sms" -- we are
 * attaching a number to an existing session, not signing in with one.
 */
export async function confirmPhoneVerification(
  phone: string,
  token: string
): Promise<AuthOutcome> {
  const { error } = await supabase.auth.verifyOtp({
    phone: toE164(phone),
    token: token.trim(),
    type: "phone_change",
  });
  if (error) return { ok: false, message: readableError(error.message) };
  return { ok: true };
}
