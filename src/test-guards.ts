import { executeDraftAction } from "./tools/sampleTool.ts";
import { checkRateLimit } from "./security/guard.ts";

async function runTests() {
  try {
    await executeDraftAction({
      targetService: "whatsapp",
      summary: "Envoyer un rappel",
      confirmed: false,
    });
    console.error("ÉCHEC : l'action non confirmée aurait dû être bloquée.");
  } catch (err) {
    console.log("OK (blocage confirmation) :", (err as Error).message);
  }

  const okAction = await executeDraftAction({
    targetService: "whatsapp",
    summary: "Envoyer un rappel",
    confirmed: true,
  });
  console.log("OK (action confirmée) :", okAction);

  let rateLimited = false;
  for (let i = 0; i < 25; i++) {
    if (!checkRateLimit("session-test-1")) {
      rateLimited = true;
      break;
    }
  }
  console.log("OK (rate limit déclenché) :", rateLimited);
}

runTests();
