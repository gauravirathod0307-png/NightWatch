import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  prioritizeIssues,
  setTrackedIssueStatus,
  type PrioritizedIssue,
} from "./prioritization.js";
import { fetchSonarQubeAnalysis } from "./sonarqube.js";

const execFileAsync = promisify(execFile);

const currentDirectory = dirname(fileURLToPath(import.meta.url));
// Project root (apps/api/src/services -> 4 levels up)
const PROJECT_ROOT = resolve(currentDirectory, "../../../..");
const RUNS_DIR = resolve(PROJECT_ROOT, "runs", "tirion");
const RUNS_INDEX_FILE = resolve(PROJECT_ROOT, "runs", "tirion-runs.json");

export const MAX_ATTEMPTS_PER_ISSUE = 2;

export interface TirionStatus {
  installed: boolean;
  version: string | null;
  executable: string;
  maxAttemptsPerIssue: number;
  message: string;
}

export interface TirionRunRecord {
  runId: string;
  issueKey: string;
  projectKey: string;
  file: string;
  line: number | null;
  rule: string;
  branchName: string;
  attemptNumber: number;
  maxAttempts: number;
  status: "running" | "awaiting_verification" | "failed" | "blocked";
  exitCode: number | null;
  startedAt: string;
  completedAt: string | null;
  resultFile: string;
  summary: string;
  error: string | null;
}

function getTirionExecutable(): string {
  return process.env.TIRION_PATH?.trim() || "tirion";
}

function sanitizeBranchSuffix(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 48);
}

async function ensureRunsDir(): Promise<void> {
  await mkdir(RUNS_DIR, { recursive: true });
}

export async function getTirionRuns(): Promise<TirionRunRecord[]> {
  try {
    const raw = await readFile(RUNS_INDEX_FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as TirionRunRecord[]) : [];
  } catch {
    return [];
  }
}

async function saveTirionRuns(runs: TirionRunRecord[]): Promise<void> {
  await ensureRunsDir();
  await writeFile(RUNS_INDEX_FILE, JSON.stringify(runs, null, 2), "utf8");
}

export async function getTirionStatus(): Promise<TirionStatus> {
  const executable = getTirionExecutable();
  try {
    const { stdout } = await execFileAsync(executable, ["--version"], {
      timeout: 15000,
    });
    const version = stdout.trim() || "unknown";
    return {
      installed: true,
      version,
      executable,
      maxAttemptsPerIssue: MAX_ATTEMPTS_PER_ISSUE,
      message: `Tirion CLI detected (${version}).`,
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Tirion CLI not found on PATH.";
    return {
      installed: false,
      version: null,
      executable,
      maxAttemptsPerIssue: MAX_ATTEMPTS_PER_ISSUE,
      message: `Tirion CLI is not available: ${message}`,
    };
  }
}

async function getCurrentBranch(cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("git", ["branch", "--show-current"], {
    cwd,
    timeout: 10000,
  });
  return stdout.trim();
}

async function createIsolatedBranch(
  cwd: string,
  branchName: string
): Promise<string> {
  // Never run automated fixes directly on main/master.
  try {
    await execFileAsync("git", ["checkout", "-B", branchName], {
      cwd,
      timeout: 15000,
    });
  } catch (error) {
    throw new Error(
      `Failed to create isolated branch "${branchName}": ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  const activeBranch = await getCurrentBranch(cwd);
  if (activeBranch === "main" || activeBranch === "master" || !activeBranch) {
    throw new Error(
      `Safety stop: refusing to run Tirion on protected branch "${activeBranch || "detached HEAD"}".`
    );
  }

  return activeBranch;
}

function buildFixPrompt(issue: PrioritizedIssue, branchName: string): string {
  return [
    "You are NightWatch's automated code maintenance agent working on an isolated git branch.",
    `Active branch: ${branchName} (never push or merge to main).`,
    "",
    "Fix ONLY the following SonarQube issue with the smallest safe change:",
    `- Rule: ${issue.rule}`,
    `- Type: ${issue.type}`,
    `- Severity: ${issue.severity}`,
    `- File: ${issue.file}${issue.line ? ` (line ${issue.line})` : ""}`,
    `- Message: ${issue.message}`,
    "",
    "Rules:",
    "1. Do not weaken any SonarQube rules or Quality Gate thresholds.",
    "2. Do not modify unrelated files.",
    "3. Keep existing behavior and tests intact.",
    "4. NEVER run git checkout, git restore, git reset, or git clean on any file.",
    "5. On Windows PowerShell, always use npm.cmd (not npm) to run builds or tests.",
    "6. Summarize the exact change made in one concise paragraph.",
  ].join("\n");
}

export async function runTirionFixForIssue(params: {
  projectKey: string;
  issueKey: string;
}): Promise<TirionRunRecord> {
  const { projectKey, issueKey } = params;

  const tirionStatus = await getTirionStatus();
  if (!tirionStatus.installed) {
    throw new Error(tirionStatus.message);
  }

  // Fetch real issue details from SonarQube + Phase 3 prioritization rules
  const analysis = await fetchSonarQubeAnalysis(projectKey);
  const { queue } = prioritizeIssues(analysis.issues);
  const issue = queue.find((item) => item.key === issueKey);

  if (!issue) {
    throw new Error(
      `Issue "${issueKey}" was not found in SonarQube project "${projectKey}".`
    );
  }

  // Safety gate 1: human approval required for risky issues
  if (issue.requiresHumanApproval && issue.trackedStatus !== "approved") {
    throw new Error(
      `Safety block: issue "${issueKey}" requires human approval before Tirion may run (${issue.riskReasons.join(
        "; "
      )}). Set status to "approved" first.`
    );
  }

  // Safety gate 2: maximum 2 attempts per issue
  const existingRuns = await getTirionRuns();
  const previousAttempts = existingRuns.filter(
    (run) => run.issueKey === issueKey && run.projectKey === projectKey
  ).length;

  if (previousAttempts >= MAX_ATTEMPTS_PER_ISSUE) {
    throw new Error(
      `Attempt limit reached: issue "${issueKey}" already used ${previousAttempts}/${MAX_ATTEMPTS_PER_ISSUE} attempts.`
    );
  }

  const attemptNumber = previousAttempts + 1;
  const runId = `run-${Date.now()}-${sanitizeBranchSuffix(issueKey)}`;
  const branchName = `nightwatch/fix-${sanitizeBranchSuffix(issueKey)}-a${attemptNumber}`;
  const resultFile = resolve(RUNS_DIR, `${runId}.result.json`);

  await ensureRunsDir();

  // Safety gate 3: isolate work on a dedicated branch (never main)
  const verifiedBranch = await createIsolatedBranch(PROJECT_ROOT, branchName);

  const record: TirionRunRecord = {
    runId,
    issueKey,
    projectKey,
    file: issue.file,
    line: issue.line,
    rule: issue.rule,
    branchName: verifiedBranch,
    attemptNumber,
    maxAttempts: MAX_ATTEMPTS_PER_ISSUE,
    status: "running",
    exitCode: null,
    startedAt: new Date().toISOString(),
    completedAt: null,
    resultFile,
    summary: `Running Tirion attempt ${attemptNumber}/${MAX_ATTEMPTS_PER_ISSUE} on branch ${verifiedBranch}.`,
    error: null,
  };

  existingRuns.unshift(record);
  await saveTirionRuns(existingRuns);
  setTrackedIssueStatus(issueKey, "in_progress");

  const prompt = buildFixPrompt(issue, verifiedBranch);
  const tirionArgs = [
    "--cd",
    PROJECT_ROOT,
    "--mode",
    "build",
    "--prompt",
    prompt,
    "--prompt-permission-mode",
    "allow-and-record",
    "--timeout",
    "300",
    "--result-file",
    resultFile,
  ];

  const baseModelOverride = process.env.TIRION_BUILD_BASE_MODEL?.trim();
  if (baseModelOverride) {
    tirionArgs.push("--build-base-model", baseModelOverride);
  }

  try {
    const { stdout } = await execFileAsync(tirionStatus.executable, tirionArgs, {
        cwd: PROJECT_ROOT,
        timeout: 320000,
        maxBuffer: 4 * 1024 * 1024,
      }
    );

    record.status = "awaiting_verification";
    record.exitCode = 0;
    record.completedAt = new Date().toISOString();
    record.summary =
      stdout.trim().slice(0, 600) ||
      `Tirion completed attempt ${attemptNumber}/${MAX_ATTEMPTS_PER_ISSUE} on branch ${verifiedBranch}. Run tests and SonarQube to verify.`;
    // Never mark "fixed" until Phase 7 verification passes!
  } catch (error) {
    const err = error as { code?: number | string; message?: string; stderr?: string };
    record.status = "failed";
    record.exitCode = typeof err.code === "number" ? err.code : 1;
    record.completedAt = new Date().toISOString();
    record.error =
      err.stderr?.trim().slice(0, 500) ||
      err.message ||
      "Tirion execution failed.";
    record.summary = `Tirion attempt ${attemptNumber}/${MAX_ATTEMPTS_PER_ISSUE} failed on branch ${verifiedBranch}.`;
    setTrackedIssueStatus(issueKey, "failed");
  }

  await saveTirionRuns(existingRuns);
  return record;
}

export interface CompanionAskResult {
  answer: string;
  source: "tirion";
  model: string | null;
  answeredAt: string;
}

export async function askTirionCompanion(params: {
  question: string;
  context?: string;
}): Promise<CompanionAskResult> {
  const question = params.question.trim();
  if (!question) {
    throw new Error("Question cannot be empty.");
  }

  const tirionStatus = await getTirionStatus();
  if (!tirionStatus.installed) {
    throw new Error(tirionStatus.message);
  }

  const promptParts = [
    "You are the NightWatch AI Companion inside an autonomous software maintenance dashboard.",
    "Answer the user's question directly, accurately, and concisely in plain English.",
    "Do NOT modify any files or run destructive commands. Only read/answer using the provided live NightWatch context and repository files if needed.",
    "Never invent fake bug counts, fake test results, or fake fixes.",
  ];

  if (params.context && params.context.trim()) {
    promptParts.push("", "Live NightWatch Dashboard Context:", params.context.trim());
  }

  promptParts.push("", `User Question: ${question}`);

  const tirionArgs = [
    "--cd",
    PROJECT_ROOT,
    "--mode",
    "ask",
    "--prompt",
    promptParts.join("\n"),
    "--prompt-permission-mode",
    "allow-and-record",
    "--timeout",
    "90",
    "--quiet",
  ];

  const baseModelOverride = process.env.TIRION_BUILD_BASE_MODEL?.trim();

  try {
    const { stdout } = await execFileAsync(tirionStatus.executable, tirionArgs, {
      cwd: PROJECT_ROOT,
      timeout: 95000,
      maxBuffer: 4 * 1024 * 1024,
    });

    const answer = stdout.trim();
    if (!answer) {
      throw new Error("Tirion returned an empty response.");
    }

    return {
      answer,
      source: "tirion",
      model: baseModelOverride || null,
      answeredAt: new Date().toISOString(),
    };
  } catch (error) {
    const err = error as { stderr?: string; message?: string };
    const details =
      err.stderr?.trim().slice(0, 600) ||
      err.message ||
      "Tirion AI request failed.";
    throw new Error(details);
  }
}

export interface MergeApprovedResult {
  merged: boolean;
  branchName: string | null;
  message: string;
}

export async function mergeApprovedIssueBranch(
  issueKey: string
): Promise<MergeApprovedResult> {
  const runs = await getTirionRuns();
  const matchingRun = runs.find(
    (r) =>
      r.issueKey === issueKey &&
      r.branchName &&
      r.branchName !== "main" &&
      r.branchName !== "master" &&
      (r.exitCode === 0 || r.status === "awaiting_verification")
  );

  if (!matchingRun) {
    return {
      merged: false,
      branchName: null,
      message: "Approved (no completed Tirion fix branch found to merge).",
    };
  }

  const branchName = matchingRun.branchName;

  try {
    await execFileAsync("git", ["rev-parse", "--verify", branchName], {
      cwd: PROJECT_ROOT,
      timeout: 10000,
    });
  } catch {
    return {
      merged: false,
      branchName,
      message: `Approved — branch "${branchName}" does not exist locally.`,
    };
  }

  try {
    const { stdout: dirty } = await execFileAsync(
      "git",
      ["status", "--porcelain"],
      { cwd: PROJECT_ROOT, timeout: 10000 }
    );
    if (dirty.trim().length > 0) {
      return {
        merged: false,
        branchName,
        message: `Approved — skipped auto-merge of "${branchName}" because the working tree has uncommitted changes. Commit or stash first.`,
      };
    }
  } catch (error) {
    return {
      merged: false,
      branchName,
      message: `Approved — could not verify git working tree: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }

  try {
    const { stdout: ahead } = await execFileAsync(
      "git",
      ["rev-list", "--count", `main..${branchName}`],
      { cwd: PROJECT_ROOT, timeout: 10000 }
    );
    if (Number(ahead.trim()) === 0) {
      return {
        merged: false,
        branchName,
        message: `Approved — "${branchName}" has no new commits ahead of main.`,
      };
    }
  } catch {
    // Continue to merge attempt
  }

  const originalBranch = await getCurrentBranch(PROJECT_ROOT).catch(() => "");
  try {
    await execFileAsync("git", ["checkout", "main"], {
      cwd: PROJECT_ROOT,
      timeout: 15000,
    });
    await execFileAsync(
      "git",
      [
        "merge",
        "--no-ff",
        branchName,
        "-m",
        `Merge approved NightWatch fix (${issueKey}) from ${branchName}`,
      ],
      { cwd: PROJECT_ROOT, timeout: 30000 }
    );
    return {
      merged: true,
      branchName,
      message: `Merged approved branch "${branchName}" into main.`,
    };
  } catch (error) {
    await execFileAsync("git", ["merge", "--abort"], {
      cwd: PROJECT_ROOT,
      timeout: 10000,
    }).catch(() => {});
    if (originalBranch && originalBranch !== "main") {
      await execFileAsync("git", ["checkout", originalBranch], {
        cwd: PROJECT_ROOT,
        timeout: 10000,
      }).catch(() => {});
    }
    return {
      merged: false,
      branchName,
      message: `Approved — auto-merge aborted cleanly due to conflict/error: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}
