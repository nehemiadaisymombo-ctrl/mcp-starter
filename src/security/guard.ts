import { APP_LIMITS } from "../config/limits.ts";

const requestBuckets = new Map<string, number[]>();

export function checkRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const timestamps = (requestBuckets.get(clientKey) ?? []).filter(
    (t) => now - t < windowMs
  );

  if (timestamps.length >= APP_LIMITS.maxRequestsPerMinute) {
    requestBuckets.set(clientKey, timestamps);
    return false;
  }

  timestamps.push(now);
  requestBuckets.set(clientKey, timestamps);
  return true;
}

export function assertWriteConfirmed(confirmed: boolean | undefined): void {
  if (!confirmed) {
    throw new Error(
      "Action bloquée : confirmation explicite de l'utilisateur requise pour toute modification ou envoi."
    );
  }
}

export function validateSummaryLength(text: string): void {
  if (text.length > APP_LIMITS.maxTextLength) {
    throw new Error("Texte trop long pour le traitement.");
  }
}
