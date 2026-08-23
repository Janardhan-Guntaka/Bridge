import type { VercelRequest, VercelResponse } from "@vercel/node";
import { verifyBasicAuth } from "../../lib/auth-middleware";
import { getSupabaseServer } from "../../lib/supabase-server";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!verifyBasicAuth(req)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const supabase = getSupabaseServer();
  const { data: reports, error } = await supabase
    .from("reports")
    .select("id, reason, status, created_at, event_id, reporter_id, reported_id")
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.status(200).json({ reports: reports ?? [] });
}
