import type { VercelRequest, VercelResponse } from "@vercel/node";
import { verifyCronSecret } from "../../lib/auth-middleware";
import { getSupabaseServer } from "../../lib/supabase-server";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!verifyCronSecret(req)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const supabase = getSupabaseServer();
  const { data: updated, error } = await supabase.rpc("apply_trust_decay");

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.status(200).json({ success: true, profiles_updated: updated });
}
