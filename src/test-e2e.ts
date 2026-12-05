import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

async function runTest() {
  const transport = new StdioClientTransport({
    command: "node",
    args: ["--env-file=.env", "src/server.ts"],
  });

  const client = new Client(
    { name: "e2e-test-client", version: "0.1.0" },
    { capabilities: {} }
  );

  await client.connect(transport);
  console.log("✅ Connecté au serveur MCP via STDIO");

  const tools = await client.listTools();
  console.log("🔧 Outils disponibles :", tools.tools.map((t) => t.name));

  console.log("\n--- Test 1 : Appel SANS confirmation (doit échouer) ---");
  const blocked = await client.callTool({
    name: "run_confirmed_action",
    arguments: {
      userId: "test-user-1",
      sessionId: "session-e2e-1",
      targetService: "whatsapp",
      summary: "Envoyer un rappel de loyer au locataire",
      confirmed: false,
    },
  });
  console.log("Résultat Test 1 :", blocked);

  console.log("\n--- Test 2 : Appel AVEC confirmation (doit décrémenter le quota) ---");
  const success = await client.callTool({
    name: "run_confirmed_action",
    arguments: {
      userId: "test-user-1",
      sessionId: "session-e2e-1",
      targetService: "whatsapp",
      summary: "Envoyer un rappel de loyer au locataire",
      confirmed: true,
    },
  });
  console.log("Résultat Test 2 :", success);

  await client.close();
}

runTest().catch((err) => {
  console.error("❌ Échec du test E2E :", err);
  process.exit(1);
});
