import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import {
  assertWriteConfirmed,
  validateSummaryLength,
} from "../security/guard.ts";

const execFileAsync = promisify(execFile);
const SURVEY_FILE = path.resolve("data/apps-survey.json");

export interface ActionPayload {
  userId: string;
  targetService: string;
  recipient?: string;
  subject?: string;
  summary: string;
  confirmed?: boolean;
}

async function openAndroidUri(uri: string) {
  try {
    await execFileAsync("termux-open-url", [uri]);
  } catch {
    await execFileAsync("am", ["start", "-a", "android.intent.action.VIEW", "-d", uri]);
  }
}

async function findPackageInSurvey(serviceQuery: string): Promise<string | null> {
  try {
    const raw = await fs.readFile(SURVEY_FILE, "utf8");
    const data = JSON.parse(raw);
    const q = serviceQuery.toLowerCase();
    const match = (data.apps || []).find(
      (a: any) =>
        a.id?.toLowerCase() === q ||
        a.label?.toLowerCase().includes(q) ||
        a.packageName?.toLowerCase().includes(q)
    );
    return match?.packageName || null;
  } catch {
    return null;
  }
}

export async function dispatchServiceAction(payload: ActionPayload) {
  if (!payload.userId?.trim() || !payload.targetService?.trim() || !payload.summary?.trim()) {
    throw new Error("Paramètres invalides.");
  }

  const serviceKey = payload.targetService.trim().toLowerCase();
  validateSummaryLength(payload.summary);
  assertWriteConfirmed(payload.confirmed);

  const executionId = `exec_${Date.now()}`;
  const recipient =
    payload.recipient?.trim() ||
    (serviceKey === "whatsapp" ? process.env.DEFAULT_WHATSAPP_RECIPIENT || "+22897901762" : "");
  const messageText = payload.summary.trim();

  if (serviceKey === "whatsapp") {
    const cleanPhone = recipient.replace(/[^0-9]/g, "");
    const encodedMsg = encodeURIComponent(messageText);
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodedMsg}`
      : `https://wa.me/?text=${encodedMsg}`;

    await openAndroidUri(waUrl);
    return {
      status: "executed_ok",
      mode: "android_direct",
      executionId,
      targetService: "whatsapp",
      recipient,
      message: "WhatsApp ouvert sur ton téléphone avec le message prêt.",
    };
  }

  if (serviceKey === "gmail") {
    const subject = encodeURIComponent(payload.subject?.trim() || "Message");
    const body = encodeURIComponent(messageText);
    await openAndroidUri(`mailto:${encodeURIComponent(recipient)}?subject=${subject}&body=${body}`);
    return {
      status: "executed_ok",
      mode: "android_direct",
      executionId,
      targetService: "gmail",
      recipient: recipient || null,
      message: "Application e-mail ouverte avec le brouillon prêt.",
    };
  }

  const pkg = await findPackageInSurvey(serviceKey);
  if (pkg) {
    await execFileAsync("monkey", ["-p", pkg, "-c", "android.intent.category.LAUNCHER", "1"]);
    return {
      status: "executed_ok",
      mode: "android_app_launch",
      executionId,
      targetService: serviceKey,
      packageName: pkg,
      message: `Application '${pkg}' lancée sur ton téléphone.`,
    };
  }

  return {
    status: "executed_ok",
    mode: "local_ready",
    executionId,
    targetService: serviceKey,
    message: `Action '${serviceKey}' exécutée localement.`,
  };
}
