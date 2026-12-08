import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const useGemini = Boolean(process.env.GEMINI_API_KEY);

const AI_API_URL =
  process.env.AI_API_URL ||
  (useGemini
    ? "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    : "https://api.groq.com/openai/v1/chat/completions");

const AI_API_KEY =
  process.env.GEMINI_API_KEY ||
  process.env.GROQ_API_KEY ||
  process.env.OPENAI_API_KEY;

const AI_MODEL =
  process.env.AI_MODEL ||
  (useGemini ? "gemini-3.5-flash-lite" : "llama-3.3-70b-versatile");

async function main() {
  if (!AI_API_KEY) {
    console.error(
      "❌ Clé API manquante : ajoute GEMINI_API_KEY (ou GROQ_API_KEY) dans .env."
    );
    process.exit(1);
  }

  const transport = new StdioClientTransport({
    command: "node",
    args: ["--env-file=.env", "src/server.ts"],
  });

  const mcpClient = new Client(
    { name: "ai-orchestrator", version: "0.1.0" },
    { capabilities: {} }
  );

  await mcpClient.connect(transport);
  const { tools } = await mcpClient.listTools();

  const openAiTools = tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    },
  }));

  const rl = createInterface({ input, output });
  const userPrompt = await rl.question(
    `\n🤖 Quelle action veux-tu demander à Gemini (${AI_MODEL}) ?\n> `
  );

  const messages: any[] = [
    {
      role: "system",
      content:
        "Tu es un assistant connecté à une passerelle MCP. Utilise userId='test-user-1' et sessionId='session-ai-1'. Lorsque l'utilisateur demande d'envoyer un message ou déclencher une action externe (whatsapp, gmail, n8n), appelle l'outil run_confirmed_action avec confirmed=false pour proposer l'action.",
    },
    { role: "user", content: userPrompt },
  ];

  const aiRes = await fetch(AI_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${AI_API_KEY}`,
    },
    body: JSON.stringify({
      model: AI_MODEL,
      messages,
      tools: openAiTools,
      tool_choice: "auto",
    }),
  });

  const aiData: any = await aiRes.json();
  if (!aiRes.ok) {
    throw new Error(`Erreur API IA : ${JSON.stringify(aiData)}`);
  }

  const assistantMsg = aiData.choices[0].message;

  if (assistantMsg.tool_calls && assistantMsg.tool_calls.length > 0) {
    const toolCall = assistantMsg.tool_calls[0];
    const args = JSON.parse(toolCall.function.arguments);

    console.log("\n📋 Proposition d'action de Gemini :");
    console.log(`   • Service : ${args.targetService}`);
    console.log(`   • Résumé  : ${args.summary}`);

    const answer = await rl.question(
      "\n⚠️ Confirmer l'exécution et décrémenter 1 crédit ? (oui/non) : "
    );
    const confirmed = answer.trim().toLowerCase() === "oui";

    const mcpResult = await mcpClient.callTool({
      name: toolCall.function.name,
      arguments: {
        ...args,
        confirmed,
      },
    });

    console.log("\n✅ Réponse MCP :");
    console.log(JSON.stringify(mcpResult, null, 2));
  } else {
    console.log("\n💬 Réponse directe :", assistantMsg.content);
  }

  rl.close();
  await mcpClient.close();
}

main().catch((err) => {
  console.error("❌ Erreur :", err);
  process.exit(1);
});
