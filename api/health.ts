import type { VercelRequest, VercelResponse } from "@vercel/node";
import { pingRedis } from "../lib/redis";
import { getSupabaseServer } from "../lib/supabase-server";

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  const version = process.env.APP_VERSION ?? "0.1.0";

  let db = false;
  let cache = false;
  let queue = true; // Inngest is event-driven; assume ok if env is set

  try {
    const supabase = getSupabaseServer();
    const { error } = await supabase.from("profiles").select("id").limit(1);
    db = !error;
  } catch {
    db = false;
  }

  try {
    cache = await pingRedis();
  } catch {
    cache = false;
  }

  if (!process.env.INNGEST_EVENT_KEY) {
    queue = false;
  }

  const status = db && cache ? "ok" : db || cache ? "degraded" : "error";

  const statusCode = status === "error" ? 503 : 200;

  return res.status(statusCode).json({
    status,
    db,
    cache,
    queue,
    version,
  });
}
