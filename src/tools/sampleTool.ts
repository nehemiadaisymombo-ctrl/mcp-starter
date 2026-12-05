import { assertWriteConfirmed, validateSummaryLength } from "../security/guard.ts";

export interface DraftActionInput {
  targetService: string;
  summary: string;
  confirmed?: boolean;
}

export async function executeDraftAction(input: DraftActionInput) {
  if (!input.targetService.trim() || !input.summary.trim()) {
    throw new Error("Paramètres invalides : service cible et résumé requis.");
  }

  validateSummaryLength(input.summary);
  assertWriteConfirmed(input.confirmed);

  const executionId = `exec_${Date.now()}`;

  return {
    status: "executed",
    executionId,
    targetService: input.targetService,
    message: "Action exécutée en transit sans stockage des données.",
  };
}
