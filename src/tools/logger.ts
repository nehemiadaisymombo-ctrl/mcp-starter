import { appendFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const LOG_FILE = resolve(process.cwd(), "logs", "actions.jsonl");

export interface ActionLogEntry {
  loggedAt: string;
  status: string;
  mode: string;
  executionId: string;
  targetService?: string;
  recipient?: string;
  httpStatus?: number;
  message: string;
  payload?: unknown;
}

export async function logAction(entry: Omit<ActionLogEntry, "loggedAt">) {
  await mkdir(dirname(LOG_FILE), { recursive: true });
  const record: ActionLogEntry = {
    loggedAt: new Date().toISOString(),
    ...entry,
  };
  await appendFile(LOG_FILE, JSON.stringify(record) + "\n", "utf8");
  return LOG_FILE;
}
