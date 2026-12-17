import { dispatchAction } from "./tools/connector.ts";

async function main() {
  const result = await dispatchAction({
    targetService: "whatsapp",
    recipient: "+22897901762",
    subject: "Test rapide webhook",
    message: "Ping de vérification depuis src/test-webhook.ts",
  });

  console.log("Résultat du test :");
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error("Erreur lors du test :", err);
  process.exit(1);
});
