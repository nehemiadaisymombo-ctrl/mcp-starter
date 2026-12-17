import { logAction } from "./logger.ts";

export type TargetService = "whatsapp" | "gmail" | "calendar" | "generic";

export interface ConnectorInput {
  targetService: TargetService | string;
  recipient: string;
  subject?: string;
  message: string;
  executionId?: string;
}

export interface WebhookPayload {
  executionId: string;
  timestamp: string;
  source: "mcp-hub-termux";
  mode: "make_webhook" | "local_fallback";
  targetService: string;
  recipient: string;
  subject: string;
  message: string;
}

export function buildPayload(
  input: ConnectorInput,
  mode: "make_webhook" | "local_fallback"
): WebhookPayload {
  return {
    executionId:
      input.executionId ??
      `exec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    source: "mcp-hub-termux",
    mode,
    targetService: (input.targetService || "generic").toLowerCase(),
    recipient: input.recipient.trim(),
    subject: (input.subject || `Action ${input.targetService}`).trim(),
    message: input.message.trim(),
  };
}

export async function dispatchAction(input: ConnectorInput) {
  const webhookUrl = process.env.MAKE_WEBHOOK_URL?.trim();

  if (!webhookUrl) {
    const payload = buildPayload(input, "local_fallback");
    const result = {
      status: "executed_local",
      mode: "local_fallback" as const,
      executionId: payload.executionId,
      targetService: payload.targetService,
      recipient: payload.recipient,
      payload,
      message: "Aucun MAKE_WEBHOOK_URL : action préparée en repli local.",
    };
    await logAction(result);
    return result;
  }

  const payload = buildPayload(input, "make_webhook");
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    const result = {
      status: "error",
      mode: "make_webhook" as const,
      executionId: payload.executionId,
      targetService: payload.targetService,
      recipient: payload.recipient,
      httpStatus: response.status,
      payload,
      message: `Erreur Make HTTP ${response.status}${text ? ` : ${text}` : ""}`,
    };
    await logAction(result);
    return result;
  }

  const result = {
    status: "executed_ok",
    mode: "make_webhook" as const,
    executionId: payload.executionId,
    targetService: payload.targetService,
    recipient: payload.recipient,
    payload,
    message: "Action transmise au scénario Make avec succès.",
  };
  await logAction(result);
  return result;
}
