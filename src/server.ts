import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { canExecuteAction, consumeOneQuota } from "./billing/quota.ts";
import { checkRateLimit } from "./security/guard.ts";
import { dispatchServiceAction } from "./tools/connector.ts";

const server = new McpServer({
  name: "mcp-gateway",
  version: "0.2.0",
});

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
  async ({ userId, sessionId, targetService, recipient, subject, summary, confirmed }) => {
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
