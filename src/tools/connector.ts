import {
  assertWriteConfirmed,
  validateSummaryLength,
} from "../security/guard.ts";

export interface ActionPayload {
  userId: string;
  targetService: string;
  recipient?: string;
  subject?: string;
  summary: string;
  confirmed?: boolean;
  metadata?: Record<string, unknown>;
}

const ALLOWED_SERVICES = ["n8n", "whatsapp", "gmail", "github"] as const;
type AllowedService = (typeof ALLOWED_SERVICES)[number];

const SERVICE_WEBHOOKS: Record<AllowedService, string | undefined> = {
  n8n: process.env.N8N_WEBHOOK_URL,
  whatsapp: process.env.WHATSAPP_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL,
  gmail: process.env.GMAIL_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL,
  github: process.env.GITHUB_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL,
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
    throw new Error("Paramètres invalides : userId, service cible et contenu requis.");
  }

  const serviceKey = normalizeService(payload.targetService);
  validateSummaryLength(payload.summary);
  assertWriteConfirmed(payload.confirmed);

  const executionId = `exec_${Date.now()}`;
  const webhookUrl = SERVICE_WEBHOOKS[serviceKey];

  const outboundBody = {
    source: "mcp-gateway",
    executionId,
    userId: payload.userId.trim(),
    service: serviceKey,
    recipient: payload.recipient?.trim() || null,
    subject: payload.subject?.trim() || null,
    message: payload.summary.trim(),
    metadata: payload.metadata ?? {},
    timestamp: new Date().toISOString(),
  };

  if (!webhookUrl) {
    return {
      status: "simulated_ok",
      mode: "dry_run",
      executionId,
      targetService: serviceKey,
      recipient: outboundBody.recipient,
      message:
        "Action prête en transit (mode simulation : configure l'URL du webhook dans .env pour l'envoi réel).",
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
      body: JSON.stringify(outboundBody),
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
      // Conserve le texte brut si non-JSON
    }

    return {
      status: "executed_ok",
      mode: "live",
      executionId,
      targetService: serviceKey,
      recipient: outboundBody.recipient,
      message: "Action transmise au connecteur externe sans stockage persistant.",
      remoteResponse,
    };
  } finally {
    clearTimeout(timeout);
  }
}
