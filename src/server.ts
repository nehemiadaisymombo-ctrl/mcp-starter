import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { canExecuteAction, consumeOneQuota } from "./billing/quota.ts";
import { checkRateLimit } from "./security/guard.ts";
import { dispatchServiceAction } from "./tools/connector.ts";

const server = new McpServer({
  name: "mcp-gateway-mvp",
  version: "0.1.0",
});

server.registerTool(
  "run_confirmed_action",
  {
    description:
      "Exécute une action sur un outil connecté uniquement après confirmation explicite de l'utilisateur et vérification du quota.",
    inputSchema: {
      userId: z.string().min(1),
      sessionId: z.string().min(1),
      targetService: z.string().min(1),
      summary: z.string().min(1),
      confirmed: z.boolean().optional(),
      metadata: z.record(z.unknown()).optional(),
    },
  },
  async ({ userId, sessionId, targetService, summary, confirmed, metadata }) => {
    if (!checkRateLimit(sessionId)) {
      return {
        content: [
          {
            type: "text",
            text: "Limite de requêtes atteinte. Veuillez patienter avant de réessayer.",
          },
        ],
        isError: true,
      };
    }

    const allowed = await canExecuteAction(userId);
    if (!allowed) {
      return {
        content: [
          {
            type: "text",
            text: "Quota épuisé ou abonnement inactif.",
          },
        ],
        isError: true,
      };
    }

    try {
      const result = await dispatchServiceAction({
        userId,
        targetService,
        summary,
        confirmed,
        metadata,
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
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Erreur inattendue.";
      return {
        content: [{ type: "text", text: message }],
        isError: true,
      };
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Erreur fatale du serveur MCP :", err);
  process.exit(1);
});
