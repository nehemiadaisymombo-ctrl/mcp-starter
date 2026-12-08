import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { canExecuteAction, consumeOneQuota } from "./billing/quota.ts";
import { checkRateLimit } from "./security/guard.ts";
import { dispatchServiceAction } from "./tools/connector.ts";

const PORT = Number(process.env.DASHBOARD_PORT || 3000);
const MAX_BODY_BYTES = 16 * 1024; // 16 Ko max par requête JSON
const PUBLIC_DIR = join(process.cwd(), "public");

const supabaseUrl = process.env.SUPABASE_URL!;
const supabaseKey =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!;
const supabase = createClient(supabaseUrl, supabaseKey);

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
};

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/manifest+json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function sendJson(res: any, status: number, data: unknown) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
  });
  res.end(JSON.stringify(data));
}

async function readBody(req: any): Promise<any> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error("Requête trop volumineuse (limite 16 Ko dépassée).");
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf-8");
  return raw ? JSON.parse(raw) : {};
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://localhost:${PORT}`);

  try {
    if (req.method === "GET" && url.pathname === "/api/status") {
      const userId = (url.searchParams.get("userId") || "test-user-1").trim();
      const { data, error } = await supabase
        .from("user_quotas")
        .select("user_id, plan_name, remaining_actions, is_active")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        return sendJson(res, 500, { error: error.message });
      }

      return sendJson(res, 200, {
        quota: data ?? {
          user_id: userId,
          plan_name: "non_configure",
          remaining_actions: 0,
          is_active: false,
        },
        connectors: {
          n8n: Boolean(process.env.N8N_WEBHOOK_URL),
          whatsapp: Boolean(
            process.env.WHATSAPP_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL
          ),
          gmail: Boolean(
            process.env.GMAIL_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL
          ),
        },
      });
    }

    if (req.method === "POST" && url.pathname === "/api/execute") {
      const body = await readBody(req);
      const { userId, targetService, summary, confirmed } = body;

      if (!userId || !targetService || !summary) {
        return sendJson(res, 400, {
          error: "Champs requis : userId, targetService, summary.",
        });
      }

      if (!checkRateLimit(`dash_${String(userId).trim()}`)) {
        return sendJson(res, 429, {
          error: "Limite de requêtes atteinte. Patientez une minute.",
        });
      }

      const allowed = await canExecuteAction(String(userId).trim());
      if (!allowed) {
        return sendJson(res, 403, {
          error: "Quota épuisé ou abonnement inactif.",
        });
      }

      const result = await dispatchServiceAction({
        userId: String(userId).trim(),
        targetService: String(targetService),
        summary: String(summary),
        confirmed: Boolean(confirmed),
      });

      await consumeOneQuota(String(userId).trim());
      return sendJson(res, 200, result);
    }

    const cleanPath =
      url.pathname === "/" ? "/index.html" : url.pathname.replace(/\.\./g, "");
    const fullPath = join(PUBLIC_DIR, cleanPath);
    const content = await readFile(fullPath);
    const mime = MIME_TYPES[extname(fullPath)] || "application/octet-stream";

    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "Content-Type": mime,
    });
    res.end(content);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erreur serveur";
    if (url.pathname.startsWith("/api/")) {
      return sendJson(res, 400, { error: message });
    }
    res.writeHead(404, {
      ...SECURITY_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
    });
    res.end("Ressource introuvable");
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Dashboard MCP Gateway actif sur http://localhost:${PORT}`);
});
