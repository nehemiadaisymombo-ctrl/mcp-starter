import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";

const execFileAsync = promisify(execFile);
const SURVEY_FILE = path.resolve("data/apps-survey.json");

export interface AppSurveyEntry {
  id: string;
  label: string;
  packageName: string;
  installed: boolean;
  capabilities: ("read" | "open" | "send_prep")[];
}

const SPECIAL_APPS: Record<string, { label: string; capabilities: ("read" | "open" | "send_prep")[] }> = {
  "com.whatsapp": { label: "WhatsApp", capabilities: ["open", "send_prep"] },
  "com.whatsapp.w4b": { label: "WhatsApp Business", capabilities: ["open", "send_prep"] },
  "com.google.android.gm": { label: "Gmail", capabilities: ["open", "send_prep"] },
  "com.android.chrome": { label: "Google Chrome", capabilities: ["open"] },
  "com.google.android.youtube": { label: "YouTube", capabilities: ["open"] },
  "com.google.android.apps.docs": { label: "Google Drive", capabilities: ["open"] },
  "com.google.android.contacts": { label: "Contacts", capabilities: ["read", "open"] },
  "com.termux": { label: "Termux", capabilities: ["read", "open"] },
};

function formatPackageName(pkg: string): string {
  if (SPECIAL_APPS[pkg]) return SPECIAL_APPS[pkg].label;
  const parts = pkg.split(".");
  const raw = parts[parts.length - 1] || pkg;
  return raw.charAt(0).toUpperCase() + raw.slice(1).replace(/[_-]/g, " ");
}

async function listInstalledPackages(): Promise<string[]> {
  try {
    // -3 liste toutes les applications utilisateur installées sur le téléphone
    const { stdout } = await execFileAsync("cmd", ["package", "list", "packages", "-3"]);
    const userPkgs = stdout
      .split("\n")
      .map((l) => l.trim().replace(/^package:/, ""))
      .filter(Boolean);

    // Ajoute aussi les apps Google/système utiles (Gmail, Chrome, Contacts, Drive...)
    const corePkgs = Object.keys(SPECIAL_APPS);
    const { stdout: allStdout } = await execFileAsync("cmd", ["package", "list", "packages"]);
    const allSet = new Set(
      allStdout.split("\n").map((l) => l.trim().replace(/^package:/, "")).filter(Boolean)
    );

    const detectedCore = corePkgs.filter((p) => allSet.has(p));
    return Array.from(new Set([...detectedCore, ...userPkgs])).sort();
  } catch {
    return Object.keys(SPECIAL_APPS);
  }
}

export async function runDeviceAppSurvey() {
  const packages = await listInstalledPackages();

  const apps: AppSurveyEntry[] = packages.map((pkg) => {
    const special = SPECIAL_APPS[pkg];
    return {
      id: pkg.split(".").pop() || pkg,
      label: formatPackageName(pkg),
      packageName: pkg,
      installed: true,
      capabilities: special ? special.capabilities : ["open"],
    };
  });

  await fs.mkdir(path.dirname(SURVEY_FILE), { recursive: true });
  const payload = {
    scannedAt: new Date().toISOString(),
    totalDetected: apps.length,
    apps,
  };

  await fs.writeFile(SURVEY_FILE, JSON.stringify(payload, null, 2), "utf8");
  return payload;
}
