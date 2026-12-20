import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createSonarQubeProject,
  getSonarQubeConfigStatus,
} from "./sonarqube.js";

const execFileAsync = promisify(execFile);

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(currentDirectory, "../../../..");
const SCANS_FILE = resolve(PROJECT_ROOT, "runs", "sonar-scans.json");

export interface SonarScanRecord {
  scanId: string;
  projectKey: string;
  name: string;
  repoUrl: string;
  durationMs: number;
  status: "completed" | "failed";
  message: string;
  error: string | null;
  scannedAt: string;
}

function validateGitHubRepoUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid repository URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only https://github.com/<owner>/<repo> URLs are allowed.");
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") {
    throw new Error("Only GitHub repository URLs are supported for scanning.");
  }

  const parts = parsed.pathname
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length < 2) {
    throw new Error("Repository URL must include both owner and repository name.");
  }

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  return `https://github.com/${owner}/${repo}.git`;
}

async function getScanHistory(): Promise<SonarScanRecord[]> {
  try {
    const raw = await readFile(SCANS_FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SonarScanRecord[]) : [];
  } catch {
    return [];
  }
}

async function saveScanRecord(record: SonarScanRecord): Promise<void> {
  const existing = await getScanHistory();
  existing.unshift(record);
  await mkdir(dirname(SCANS_FILE), { recursive: true });
  await writeFile(SCANS_FILE, JSON.stringify(existing.slice(0, 50), null, 2), "utf8");
}

export async function scanGitHubRepositoryWithSonarQube(params: {
  repoUrl: string;
  projectKey: string;
  name: string;
  visibility?: "public" | "private";
}): Promise<SonarScanRecord> {
  const status = getSonarQubeConfigStatus();
  const token = process.env.SONAR_TOKEN?.trim() || "";

  if (!token) {
    throw new Error(
      "SonarQube token is not configured. Add SONAR_TOKEN to your root .env file."
    );
  }

  const safeRepoUrl = validateGitHubRepoUrl(params.repoUrl);
  const projectKey = params.projectKey.trim();
  const name = params.name.trim();

  if (!projectKey || !name) {
    throw new Error("Both projectKey and name are required.");
  }

  const scanId = `scan-${Date.now()}`;
  const start = Date.now();

  // Ensure the project exists in SonarQube before uploading scan results.
  await createSonarQubeProject({
    projectKey,
    name,
    visibility: params.visibility,
  });

  const tempDir = await mkdtemp(join(tmpdir(), "nightwatch-scan-"));

  try {
    // Fast shallow clone of the target public repository.
    await execFileAsync(
      "git",
      ["clone", "--depth", "1", safeRepoUrl, tempDir],
      { timeout: 120000 }
    );

    const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
    const scannerArgs = [
      "--yes",
      "sonarqube-scanner",
      `-Dsonar.projectKey=${projectKey}`,
      `-Dsonar.projectName=${name}`,
      `-Dsonar.host.url=${status.hostUrl}`,
      "-Dsonar.sources=.",
      "-Dsonar.exclusions=**/node_modules/**,**/dist/**,**/build/**,**/.git/**,**/coverage/**,**/vendor/**",
    ];

    if (status.organization) {
      scannerArgs.push(`-Dsonar.organization=${status.organization}`);
    }

    // Pass SONAR_TOKEN via environment variable — never in CLI args or logs.
    await execFileAsync(npxCmd, scannerArgs, {
      cwd: tempDir,
      env: {
        ...process.env,
        SONAR_TOKEN: token,
      },
      timeout: 300000,
      maxBuffer: 8 * 1024 * 1024,
      shell: process.platform === "win32",
    });

    const record: SonarScanRecord = {
      scanId,
      projectKey,
      name,
      repoUrl: safeRepoUrl,
      durationMs: Date.now() - start,
      status: "completed",
      message:
        "SonarQube scan completed and uploaded. SonarQube Cloud typically finishes indexing in 5–15 seconds.",
      error: null,
      scannedAt: new Date().toISOString(),
    };

    await saveScanRecord(record);
    return record;
  } catch (error) {
    const err = error as {
      stderr?: string;
      stdout?: string;
      message?: string;
    };
    const detail = (
      err.stderr ||
      err.stdout ||
      err.message ||
      "SonarQube scan failed."
    )
      .trim()
      .slice(-800);

    const record: SonarScanRecord = {
      scanId,
      projectKey,
      name,
      repoUrl: safeRepoUrl,
      durationMs: Date.now() - start,
      status: "failed",
      message: "SonarQube scan failed.",
      error: detail,
      scannedAt: new Date().toISOString(),
    };

    await saveScanRecord(record);
    throw new Error(detail);
  } finally {
    // Always remove the temporary clone.
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
