/**
 * Local stand-in for `vercel dev` — used only because `vercel dev` requires
 * logging into the developer's Vercel account (an OAuth flow), which isn't
 * something to do on their behalf. Mounts api/**\/*.ts handlers on plain
 * Node http, mirroring Vercel's file-based routing and the (req, res)
 * shape (`req.method`, `req.headers`, `req.body`, `res.status().json()`)
 * that every handler in this repo actually uses. Not a deploy target.
 */
import "dotenv/config";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const PORT = Number(process.env.PORT ?? 3000);

const routes: Record<string, () => Promise<{ default: Function }>> = {
  "POST /api/feed": () => import("../api/feed"),
  "POST /api/events/create": () => import("../api/events/create"),
  "POST /api/events/like": () => import("../api/events/like"),
  "POST /api/events/invite": () => import("../api/events/invite"),
  "POST /api/events/confirm": () => import("../api/events/confirm"),
  "POST /api/webhooks/supabase": () => import("../api/webhooks/supabase"),
  "GET /api/health": () => import("../api/health"),
  "GET /api/cron/reminders": () => import("../api/cron/reminders"),
  "GET /api/cron/ratings": () => import("../api/cron/ratings"),
  "GET /api/cron/trust-decay": () => import("../api/cron/trust-decay"),
  "GET /api/admin/reports": () => import("../api/admin/reports"),
};

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function withVercelShape(res: ServerResponse) {
  const shimmed = res as ServerResponse & {
    status: (code: number) => typeof shimmed;
    json: (body: unknown) => typeof shimmed;
  };
  shimmed.status = (code: number) => {
    shimmed.statusCode = code;
    return shimmed;
  };
  shimmed.json = (body: unknown) => {
    shimmed.setHeader("Content-Type", "application/json");
    shimmed.end(JSON.stringify(body));
    return shimmed;
  };
  return shimmed;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  const key = `${req.method} ${url.pathname}`;
  const loader = routes[key];
  const shimmedRes = withVercelShape(res);

  if (!loader) {
    shimmedRes.status(404).json({ error: `No local route for ${key}` });
    return;
  }

  try {
    const raw = await readBody(req);
    let body: unknown = undefined;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }

    const vercelReq = Object.assign(req, { body, query: Object.fromEntries(url.searchParams) });
    const { default: handler } = await loader();
    await handler(vercelReq, shimmedRes);
  } catch (err) {
    console.error(`[dev-server] ${key} threw:`, err);
    if (!res.headersSent) {
      shimmedRes.status(500).json({ error: err instanceof Error ? err.message : "Internal error" });
    }
  }
});

server.listen(PORT, () => {
  console.log(`[dev-server] local API stand-in listening on http://localhost:${PORT}`);
  console.log(`[dev-server] routes: ${Object.keys(routes).join(", ")}`);
});
