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
  status: "running" | "completed" | "failed";
  phase?: string | null;
  message: string;
  error: string | null;
  scannedAt: string;
}

const activeScans = new Map<string, SonarScanRecord>();

function redactSecrets(text: string): string {
  let result = text;
  const secrets = [process.env.SONAR_TOKEN, process.env.GITHUB_TOKEN]
    .map((s) => s?.trim())
    .filter((s): s is string => Boolean(s));
  for (const secret of secrets) {
    result = result.split(secret).join("[REDACTED]");
  }
  return result;
}

function sanitizeProjectKey(raw: string): string {
  return raw.trim().replace(/\s+/g, "_");
}

function quoteWinArg(arg: string): string {
  if (process.platform !== "win32") return arg;
  if (!/[\s"&|<>^]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

async function waitForComputeEngine(
  projectKey: string,
  hostUrl: string,
  token: string,
  maxWaitMs = 30000
): Promise<boolean> {
  const encoded = Buffer.from(`${token}:`).toString("base64");
  const url = new URL(`${hostUrl}/api/ce/component`);
  url.searchParams.set("component", projectKey);
  const deadline = Date.now() + maxWaitMs;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
          Authorization: `Basic ${encoded}`,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (response.ok) {
        const data = (await response.json()) as {
          queue?: Array<{ status?: string }>;
          current?: { status?: string };
        };
        const queued = data.queue ?? [];
        const hasPending = queued.some(
          (item) => item.status === "PENDING" || item.status === "IN_PROGRESS"
        );
        if (!hasPending) {
          return true;
        }
      }
    } catch {
      // Ignore transient network errors while polling CE status.
    }
    await new Promise((r) => setTimeout(r, 2500));
  }

  return false;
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

export async function getSonarScans(): Promise<SonarScanRecord[]> {
  const history = await getScanHistory();
  const running = Array.from(activeScans.values());
  const runningIds = new Set(running.map((r) => r.scanId));
  return [...running, ...history.filter((h) => !runningIds.has(h.scanId))].slice(
    0,
    50
  );
}

export async function getSonarScanStatus(
  projectKey: string
): Promise<SonarScanRecord | null> {
  const key = sanitizeProjectKey(projectKey);
  const active = activeScans.get(key);
  if (active) {
    return {
      ...active,
      durationMs: Date.now() - Number(active.scanId.replace("scan-", "") || Date.now()),
    };
  }
  const history = await getScanHistory();
  return history.find((item) => item.projectKey === key) ?? null;
}

async function runScanInternal(params: {
  scanId: string;
  start: number;
  safeRepoUrl: string;
  projectKey: string;
  name: string;
  visibility?: "public" | "private";
  hostUrl: string;
  organization: string | null;
  token: string;
}): Promise<SonarScanRecord> {
  const {
    scanId,
    start,
    safeRepoUrl,
    projectKey,
    name,
    visibility,
    hostUrl,
    organization,
    token,
  } = params;

  const setPhase = (phase: string, message: string) => {
    const current = activeScans.get(projectKey);
    if (current && current.scanId === scanId) {
      activeScans.set(projectKey, {
        ...current,
        durationMs: Date.now() - start,
        phase,
        message,
      });
    }
  };

  let tempDir: string | null = null;

  try {
    setPhase("creating_project", "Ensuring SonarQube project exists...");
    await createSonarQubeProject({
      projectKey,
      name,
      visibility,
    });

    tempDir = await mkdtemp(join(tmpdir(), "nightwatch-scan-"));

    setPhase("cloning", "Cloning repository from GitHub (shallow clone)...");
    const gitEnv: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
    };

    const githubToken = process.env.GITHUB_TOKEN?.trim();
    const cloneArgs: string[] = [];
    if (githubToken && visibility === "private") {
      const basicAuth = Buffer.from(`x-access-token:${githubToken}`).toString(
        "base64"
      );
      cloneArgs.push(
        "-c",
        `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basicAuth}`
      );
    }
    cloneArgs.push("clone", "--depth", "1", safeRepoUrl, tempDir);

    await execFileAsync("git", cloneArgs, {
      env: gitEnv,
      timeout: 120000,
    });

    setPhase("scanning", "Running SonarQube static analysis...");
    const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
    const scannerArgs = [
      "--yes",
      "sonarqube-scanner",
      quoteWinArg(`-Dsonar.projectKey=${projectKey}`),
      quoteWinArg(`-Dsonar.projectName=${name}`),
      quoteWinArg(`-Dsonar.host.url=${hostUrl}`),
      "-Dsonar.sources=.",
      "-Dsonar.scm.disabled=true",
      // Disable SCA dependency scanning so SonarQube Cloud never hangs installing Python venvs or uploading tarballs.
      "-Dsonar.sca.enabled=false",
      quoteWinArg(
        "-Dsonar.exclusions=**/node_modules/**,**/dist/**,**/build/**,**/.git/**,**/coverage/**,**/vendor/**,**/.venv/**,**/venv/**,**/__pycache__/**,**/*.min.js,**/*.min.css"
      ),
    ];

    if (organization) {
      scannerArgs.push(quoteWinArg(`-Dsonar.organization=${organization}`));
    }

    let analysisUploaded = false;
    try {
      const execResult = await execFileAsync(npxCmd, scannerArgs, {
        cwd: tempDir,
        env: {
          ...process.env,
          SONAR_TOKEN: token,
        },
        timeout: 300000,
        maxBuffer: 10 * 1024 * 1024,
        shell: process.platform === "win32",
      });
      const combined = `${execResult.stdout ?? ""}\n${execResult.stderr ?? ""}`;
      if (combined.includes("ANALYSIS SUCCESSFUL")) {
        analysisUploaded = true;
      }
    } catch (scanErr) {
      const e = scanErr as { stdout?: string; stderr?: string; message?: string };
      const combined = `${e.stdout ?? ""}\n${e.stderr ?? ""}\n${e.message ?? ""}`;
      if (combined.includes("ANALYSIS SUCCESSFUL")) {
        // The core analysis report was already uploaded successfully; ignore post-upload optional step failure/timeout.
        analysisUploaded = true;
      } else {
        throw scanErr;
      }
    }

    if (analysisUploaded) {
      setPhase(
        "indexing",
        "Analysis uploaded. Waiting for SonarQube to finish indexing..."
      );
      await waitForComputeEngine(projectKey, hostUrl, token, 30000);
    }

    const record: SonarScanRecord = {
      scanId,
      projectKey,
      name,
      repoUrl: safeRepoUrl,
      durationMs: Date.now() - start,
      status: "completed",
      phase: "done",
      message: "SonarQube analysis completed and results are ready.",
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
    const rawDetail = (
      err.stderr ||
      err.stdout ||
      err.message ||
      "SonarQube scan failed."
    )
      .trim()
      .slice(-800);
    const detail = redactSecrets(rawDetail);

    const record: SonarScanRecord = {
      scanId,
      projectKey,
      name,
      repoUrl: safeRepoUrl,
      durationMs: Date.now() - start,
      status: "failed",
      phase: "failed",
      message: "SonarQube scan failed.",
      error: detail,
      scannedAt: new Date().toISOString(),
    };

    await saveScanRecord(record);
    throw new Error(detail);
  } finally {
    activeScans.delete(projectKey);
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

export async function startGitHubRepositoryScan(params: {
  repoUrl: string;
  projectKey: string;
  name: string;
  visibility?: "public" | "private";
}): Promise<{ record: SonarScanRecord; alreadyRunning: boolean }> {
  const status = getSonarQubeConfigStatus();
  const token = process.env.SONAR_TOKEN?.trim() || "";

  if (!token) {
    throw new Error(
      "SonarQube token is not configured. Add SONAR_TOKEN to your root .env file."
    );
  }

  const safeRepoUrl = validateGitHubRepoUrl(params.repoUrl);
  const projectKey = sanitizeProjectKey(params.projectKey);
  const name = params.name.trim();

  if (!projectKey || !name) {
    throw new Error("Both projectKey and name are required.");
  }

  const existing = activeScans.get(projectKey);
  if (existing) {
    return { record: existing, alreadyRunning: true };
  }

  const scanId = `scan-${Date.now()}`;
  const start = Date.now();
  const initialRecord: SonarScanRecord = {
    scanId,
    projectKey,
    name,
    repoUrl: safeRepoUrl,
    durationMs: 0,
    status: "running",
    phase: "queued",
    message: "Starting automatic SonarQube analysis...",
    error: null,
    scannedAt: new Date().toISOString(),
  };

  activeScans.set(projectKey, initialRecord);

  void runScanInternal({
    scanId,
    start,
    safeRepoUrl,
    projectKey,
    name,
    visibility: params.visibility,
    hostUrl: status.hostUrl,
    organization: status.organization,
    token,
  }).catch(() => {
    // Error is persisted to runs/sonar-scans.json and exposed via getSonarScanStatus.
  });

  return { record: initialRecord, alreadyRunning: false };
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
  const projectKey = sanitizeProjectKey(params.projectKey);
  const name = params.name.trim();

  if (!projectKey || !name) {
    throw new Error("Both projectKey and name are required.");
  }

  const existing = activeScans.get(projectKey);
  if (existing) {
    return existing;
  }

  const scanId = `scan-${Date.now()}`;
  const start = Date.now();
  activeScans.set(projectKey, {
    scanId,
    projectKey,
    name,
    repoUrl: safeRepoUrl,
    durationMs: 0,
    status: "running",
    phase: "queued",
    message: "Starting SonarQube analysis...",
    error: null,
    scannedAt: new Date().toISOString(),
  });

  return runScanInternal({
    scanId,
    start,
    safeRepoUrl,
    projectKey,
    name,
    visibility: params.visibility,
    hostUrl: status.hostUrl,
    organization: status.organization,
    token,
  });
}
