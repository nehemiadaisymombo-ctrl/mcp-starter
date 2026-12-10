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

async function askModel(messages: any[], tools: any[]) {
  const res = await fetch(AI_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${AI_API_KEY}`,
    },
    body: JSON.stringify({
      model: AI_MODEL,
      messages,
      tools,
      tool_choice: "auto",
    }),
  });
  const data: any = await res.json();
  if (!res.ok) {
    throw new Error(`Erreur API IA : ${JSON.stringify(data)}`);
  }
  return data.choices[0].message;
}

async function main() {
  if (!AI_API_KEY) {
    console.error("❌ Clé API manquante dans .env.");
    process.exit(1);
  }

  const transport = new StdioClientTransport({
    command: "node",
    args: ["--env-file=.env", "src/server.ts"],
  });

  const mcpClient = new Client(
    { name: "ai-orchestrator", version: "0.2.0" },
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
    `\n🤖 Que veux-tu demander à Gemini (${AI_MODEL}) ?\n> `
  );

  const messages: any[] = [
    {
      role: "system",
      content:
        "Tu es un assistant connecté à une passerelle MCP. Utilise userId='test-user-1' et sessionId='session-ai-1'. Pour consulter les crédits ou connecteurs, appelle check_account_status. Pour exécuter une action externe (whatsapp, gmail, github, n8n), appelle run_confirmed_action avec confirmed=false et extrait le destinataire (recipient) et l'objet (subject) si mentionnés.",
    },
    { role: "user", content: userPrompt },
  ];

  let assistantMsg = await askModel(messages, openAiTools);

  while (assistantMsg.tool_calls && assistantMsg.tool_calls.length > 0) {
    const toolCall = assistantMsg.tool_calls[0];
    const toolName = toolCall.function.name;
    const args = JSON.parse(toolCall.function.arguments);

    if (toolName === "check_account_status") {
      console.log("\n🔍 Lecture du statut du compte via MCP...");
      const readResult = await mcpClient.callTool({
        name: toolName,
        arguments: args,
      });

      messages.push(assistantMsg);
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(readResult.content),
      });

      assistantMsg = await askModel(messages, openAiTools);
      continue;
    }

    if (toolName === "run_confirmed_action") {
      console.log("\n📋 Proposition d'action de Gemini :");
      console.log(`   • Service      : ${args.targetService}`);
      if (args.recipient) console.log(`   • Destinataire : ${args.recipient}`);
      if (args.subject) console.log(`   • Objet        : ${args.subject}`);
      console.log(`   • Contenu      : ${args.summary}`);

      const answer = await rl.question(
        "\n⚠️ Confirmer l'exécution et décrémenter 1 crédit ? (oui/non) : "
      );
      const confirmed = answer.trim().toLowerCase() === "oui";

      const mcpResult = await mcpClient.callTool({
        name: toolName,
        arguments: { ...args, confirmed },
      });

      console.log("\n✅ Réponse MCP :");
      console.log(JSON.stringify(mcpResult, null, 2));
      break;
    }
  }

  if (!assistantMsg.tool_calls || assistantMsg.tool_calls.length === 0) {
    console.log("\n💬 Réponse Gemini :", assistantMsg.content);
  }

  rl.close();
  await mcpClient.close();
}

main().catch((err) => {
  console.error("❌ Erreur :", err);
  process.exit(1);
});
