import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { canExecuteAction, consumeOneQuota } from "./billing/quota.ts";
import { checkRateLimit } from "./security/guard.ts";
import { dispatchServiceAction } from "./tools/connector.ts";
import { runDeviceAppSurvey } from "./tools/device-survey.ts";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const server = new McpServer({ name: "mcp-gateway", version: "0.3.0" });

// 1. SONDAGE DES APPS DU TÉLÉPHONE (Entrée — gratuit, sans crédit)
server.registerTool(
  "scan_device_apps",
  {
    description:
      "Effectue un sondage des applications installées et disponibles sur le téléphone de l'utilisateur et enregistre l'inventaire.",
    inputSchema: {},
  },
  async () => {
    const survey = await runDeviceAppSurvey();
    return {
      content: [{ type: "text", text: JSON.stringify(survey) }],
    };
  }
);

// 2. LECTURE STATUT & QUOTA (Entrée — gratuit, sans crédit)
server.registerTool(
  "check_account_status",
  {
    description: "Lit le solde de crédits restants et le plan actif pour un utilisateur.",
    inputSchema: { userId: z.string().min(1) },
  },
  async ({ userId }) => {
    const { data, error } = await supabase
      .from("user_quotas")
      .select("user_id, plan_name, remaining_actions, is_active")
      .eq("user_id", userId.trim())
      .maybeSingle();

    if (error) throw new Error(`Erreur Supabase : ${error.message}`);
    return {
      content: [{ type: "text", text: JSON.stringify(data ?? { remaining_actions: 0 }) }],
    };
  }
);

// 3. ACTION SUR UNE APP DU TÉLÉPHONE (Sortie — confirmation + 1 crédit)
server.registerTool(
  "run_confirmed_action",
  {
    description:
      "Exécute une action vers une application (whatsapp, gmail, github, n8n) après confirmation explicite.",
    inputSchema: {
      userId: z.string().min(1),
      sessionId: z.string().min(1),
      targetService: z.string().min(1),
      recipient: z.string().optional(),
      subject: z.string().optional(),
      summary: z.string().min(1).max(2000),
      confirmed: z.boolean(),
    },
  },
  async ({ userId, sessionId, targetService, recipient, subject, summary, confirmed }) => {
    if (!checkRateLimit(`${userId}:${sessionId}`)) {
      throw new Error("Limite de requêtes atteinte.");
    }
    const allowed = await canExecuteAction(userId);
    if (!allowed) throw new Error("Quota épuisé ou abonnement inactif.");

    const result = await dispatchServiceAction({
      userId,
      targetService,
      recipient,
      subject,
      summary,
      confirmed,
    });

    await consumeOneQuota(userId);
    return {
      content: [{ type: "text", text: JSON.stringify(result) }],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Erreur serveur MCP :", err);
  process.exit(1);
});
