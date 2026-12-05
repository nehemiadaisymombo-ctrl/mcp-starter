import {
  assertWriteConfirmed,
  validateSummaryLength,
} from "../security/guard.ts";

export interface ActionPayload {
  userId: string;
  targetService: string;
  summary: string;
  confirmed?: boolean;
  metadata?: Record<string, unknown>;
}

const SERVICE_WEBHOOKS: Record<string, string | undefined> = {
  n8n: process.env.N8N_WEBHOOK_URL,
  whatsapp: process.env.WHATSAPP_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL,
  gmail: process.env.GMAIL_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL,
};

export async function dispatchServiceAction(payload: ActionPayload) {
  if (!payload.targetService.trim() || !payload.summary.trim()) {
    throw new Error("Paramètres invalides : service cible et résumé requis.");
  }

  validateSummaryLength(payload.summary);
  assertWriteConfirmed(payload.confirmed);

  const executionId = `exec_${Date.now()}`;
  const serviceKey = payload.targetService.trim().toLowerCase();
  const webhookUrl = SERVICE_WEBHOOKS[serviceKey];

  // Mode simulation en transit tant que l'URL du webhook n'est pas configurée dans .env
  if (!webhookUrl) {
    return {
      status: "simulated_ok",
      mode: "dry_run",
      executionId,
      targetService: serviceKey,
      message: "Action exécutée en transit (mode simulation : configure N8N_WEBHOOK_URL ou WHATSAPP_WEBHOOK_URL dans .env pour l'envoi réel).",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.WEBHOOK_SECRET
          ? { "X-Webhook-Secret": process.env.WEBHOOK_SECRET }
          : {}),
      },
      body: JSON.stringify({
        source: "mcp-gateway",
        executionId,
        userId: payload.userId,
        service: serviceKey,
        summary: payload.summary,
        metadata: payload.metadata ?? {},
        timestamp: new Date().toISOString(),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(
        `Échec du connecteur '${serviceKey}' (HTTP ${response.status})`
      );
    }

    const responseText = await response.text();
    let remoteResponse: unknown = responseText;
    try {
      remoteResponse = JSON.parse(responseText);
    } catch {
      // Conserve la réponse texte si le serveur distant ne renvoie pas de JSON
    }

    return {
      status: "executed_ok",
      mode: "live",
      executionId,
      targetService: serviceKey,
      message: "Action transmise au connecteur externe sans stockage persistant.",
      remoteResponse,
    };
  } finally {
    clearTimeout(timeout);
  }
}
