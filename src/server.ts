import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { canExecuteAction, consumeOneQuota } from "./billing/quota.ts";
import { checkRateLimit } from "./security/guard.ts";
import { dispatchServiceAction } from "./tools/connector.ts";

const supabaseUrl = process.env.SUPABASE_URL!;
const supabaseKey =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!;
const supabase = createClient(supabaseUrl, supabaseKey);

const server = new McpServer({
  name: "mcp-gateway",
  version: "0.2.0",
});

// 1. OUTIL D'ENTRÉE (Lecture seule — pas de confirmation ni de crédit consommé)
server.registerTool(
  "check_account_status",
  {
    description:
      "Lit le solde de crédits restants, le plan actif et les connecteurs configurés pour un utilisateur.",
    inputSchema: {
      userId: z.string().min(1),
    },
  },
  async ({ userId }) => {
    const { data, error } = await supabase
      .from("user_quotas")
      .select("user_id, plan_name, remaining_actions, is_active, updated_at")
      .eq("user_id", userId.trim())
      .maybeSingle();

    if (error) {
      throw new Error(`Erreur lecture Supabase : ${error.message}`);
    }

    const statusPayload = {
      quota: data ?? {
        user_id: userId,
        plan_name: "inconnu",
        remaining_actions: 0,
        is_active: false,
      },
      configuredConnectors: {
        n8n: Boolean(process.env.N8N_WEBHOOK_URL),
        whatsapp: Boolean(
          process.env.WHATSAPP_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL
        ),
        gmail: Boolean(
          process.env.GMAIL_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL
        ),
        github: Boolean(
          process.env.GITHUB_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL
        ),
      },
    };

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(statusPayload),
        },
      ],
    };
  }
);

// 2. OUTIL DE SORTIE (Écriture — confirmation obligatoire + décrémentation quota)
server.registerTool(
  "run_confirmed_action",
  {
    description:
      "Exécute une action externe (whatsapp, gmail, github, n8n) après vérification du quota et confirmation explicite de l'utilisateur.",
    inputSchema: {
      userId: z.string().min(1),
      sessionId: z.string().min(1),
      targetService: z.enum(["whatsapp", "gmail", "github", "n8n"]),
      recipient: z
        .string()
        .optional()
        .describe("Numéro WhatsApp (+228...), adresse e-mail ou dépôt GitHub"),
      subject: z
        .string()
        .optional()
        .describe("Objet de l'e-mail ou titre de l'issue GitHub"),
      summary: z
        .string()
        .min(1)
        .max(2000)
        .describe("Contenu exact du message ou description de l'action"),
      confirmed: z.boolean(),
    },
  },
  async ({
    userId,
    sessionId,
    targetService,
    recipient,
    subject,
    summary,
    confirmed,
  }) => {
    if (!checkRateLimit(`${userId}:${sessionId}`)) {
      throw new Error("Limite de requêtes atteinte. Patientez une minute.");
    }

    const allowed = await canExecuteAction(userId);
    if (!allowed) {
      throw new Error("Quota épuisé ou abonnement inactif.");
    }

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
      content: [
        {
          type: "text",
          text: JSON.stringify(result),
        },
      ],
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
