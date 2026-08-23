import type { VercelRequest, VercelResponse } from "@vercel/node";
import { serve } from "inngest/node";
import { inngest } from "../inngest/client";
import { meetupComplete } from "../inngest/functions/meetup-complete";
import { pushSend } from "../inngest/functions/push";
import { reconnectWeekly } from "../inngest/functions/reconnect-weekly";

const inngestHandler = serve({
  client: inngest,
  functions: [pushSend, meetupComplete, reconnectWeekly],
});

export default function handler(req: VercelRequest, res: VercelResponse) {
  return inngestHandler(req, res);
}
