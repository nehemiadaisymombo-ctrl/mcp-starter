import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { canExecuteAction, consumeOneQuota } from "./billing/quota.ts";
import { checkRateLimit } from "./security/guard.ts";
import { dispatchServiceAction } from "./tools/connector.ts";

const PORT = Number(process.env.DASHBOARD_PORT || 3000);
const PUBLIC_DIR = join(process.cwd(), "public");

const supabaseUrl = process.env.SUPABASE_URL!;
const supabaseKey =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!;
const supabase = createClient(supabaseUrl, supabaseKey);

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/manifest+json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function sendJson(res: any, status: number, data: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readBody(req: any): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf-8");
  return raw ? JSON.parse(raw) : {};
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://localhost:${PORT}`);

  try {
    // 1. API : État des connecteurs et du quota utilisateur
    if (req.method === "GET" && url.pathname === "/api/status") {
      const userId = url.searchParams.get("userId") || "test-user-1";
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

    // 2. API : Exécuter une action confirmée depuis le Dashboard
    if (req.method === "POST" && url.pathname === "/api/execute") {
      const body = await readBody(req);
      const { userId, targetService, summary, confirmed } = body;

      if (!userId || !targetService || !summary) {
        return sendJson(res, 400, {
          error: "Champs requis : userId, targetService, summary.",
        });
      }

      if (!checkRateLimit(`dash_${userId}`)) {
        return sendJson(res, 429, {
          error: "Limite de requêtes atteinte. Patientez une minute.",
        });
      }

      const allowed = await canExecuteAction(userId);
      if (!allowed) {
        return sendJson(res, 403, {
          error: "Quota épuisé ou abonnement inactif.",
        });
      }

      const result = await dispatchServiceAction({
        userId,
        targetService,
        summary,
        confirmed: Boolean(confirmed),
      });

      await consumeOneQuota(userId);
      return sendJson(res, 200, result);
    }

    // 3. Fichiers statiques PWA (public/)
    let filePath =
      url.pathname === "/" ? "/index.html" : url.pathname.replace(/\.\./g, "");
    const fullPath = join(PUBLIC_DIR, filePath);
    const content = await readFile(fullPath);
    const mime = MIME_TYPES[extname(fullPath)] || "application/octet-stream";

    res.writeHead(200, { "Content-Type": mime });
    res.end(content);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erreur serveur";
    if (url.pathname.startsWith("/api/")) {
      return sendJson(res, 400, { error: message });
    }
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Ressource introuvable");
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Dashboard MCP Gateway actif sur http://localhost:${PORT}`);
});
