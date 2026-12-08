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

const ALLOWED_SERVICES = ["n8n", "whatsapp", "gmail"] as const;
type AllowedService = (typeof ALLOWED_SERVICES)[number];

const SERVICE_WEBHOOKS: Record<AllowedService, string | undefined> = {
  n8n: process.env.N8N_WEBHOOK_URL,
  whatsapp: process.env.WHATSAPP_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL,
  gmail: process.env.GMAIL_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL,
};

function normalizeService(rawService: string): AllowedService {
  const cleaned = rawService.trim().toLowerCase() as AllowedService;
  if (!ALLOWED_SERVICES.includes(cleaned)) {
    throw new Error(
      `Service non autorisé '${rawService}'. Services acceptés : ${ALLOWED_SERVICES.join(", ")}.`
    );
  }
  return cleaned;
}

export async function dispatchServiceAction(payload: ActionPayload) {
  if (!payload.userId?.trim() || !payload.targetService?.trim() || !payload.summary?.trim()) {
    throw new Error("Paramètres invalides : userId, service cible et résumé requis.");
  }

  const serviceKey = normalizeService(payload.targetService);
  validateSummaryLength(payload.summary);
  assertWriteConfirmed(payload.confirmed);

  const executionId = `exec_${Date.now()}`;
  const webhookUrl = SERVICE_WEBHOOKS[serviceKey];

  if (!webhookUrl) {
    return {
      status: "simulated_ok",
      mode: "dry_run",
      executionId,
      targetService: serviceKey,
      message:
        "Action exécutée en transit (mode simulation : configure l'URL du webhook dans .env pour l'envoi réel).",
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
        userId: payload.userId.trim(),
        service: serviceKey,
        summary: payload.summary.trim(),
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
      // Conserve le texte brut si la réponse n'est pas en JSON
    }

    return {
      status: "executed_ok",
      mode: "live",
      executionId,
      targetService: serviceKey,
      message:
        "Action transmise au connecteur externe sans stockage persistant.",
      remoteResponse,
    };
  } finally {
    clearTimeout(timeout);
  }
}
