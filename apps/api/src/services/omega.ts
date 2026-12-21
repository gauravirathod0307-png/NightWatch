import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { fetchSonarQubeAnalysis } from "./sonarqube.js";
import { prioritizeIssues } from "./prioritization.js";
import {
  getTirionRuns,
  MAX_ATTEMPTS_PER_ISSUE,
  runTirionFixForIssue,
} from "./tirion.js";

const require = createRequire(import.meta.url);
const currentDirectory = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(currentDirectory, "../../../..");
const OMEGA_DIR = resolve(PROJECT_ROOT, "runs", "omega");
const WORKFLOWS_FILE = resolve(PROJECT_ROOT, "runs", "omega-workflows.json");

export type WorkflowMode = "plan" | "execute";

export type WorkflowStepStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "skipped";

export type WorkflowStatus =
  | "pending"
  | "running"
  | "completed"
  | "interrupted"
  | "failed";

export interface OmegaWorkflowStep {
  id:
    | "verify_sonarqube"
    | "analyze_codebase"
    | "prioritize_issues"
    | "select_candidate"
    | "tirion_fix"
    | "save_receipt";
  label: string;
  status: WorkflowStepStatus;
  attempts: number;
  maxAttempts: number;
  startedAt: string | null;
  completedAt: string | null;
  detail: string | null;
  error: string | null;
}

export interface OmegaWorkflow {
  workflowId: string;
  idempotencyKey: string;
  projectKey: string;
  mode: WorkflowMode;
  status: WorkflowStatus;
  selectedIssueKey: string | null;
  selectedIssueFile: string | null;
  selectedIssueMessage: string | null;
  qualityGateStatus: string | null;
  totalIssues: number | null;
  riskyIssuesCount: number | null;
  receiptFile: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  steps: OmegaWorkflowStep[];
}

export interface OmegaStatus {
  available: boolean;
  coreVersion: string | null;
  memoryVersion: string | null;
  sdkVersion: string | null;
  workflowsCount: number;
  storageFile: string;
  message: string;
}

async function getPackageVersion(pkgName: string): Promise<string | null> {
  // Read package.json directly from workspace node_modules so packages with
  // strict "exports" maps (which block require("<pkg>/package.json")) still resolve.
  const directPath = resolve(PROJECT_ROOT, "node_modules", pkgName, "package.json");
  try {
    const raw = await readFile(directPath, "utf8");
    const pkg = JSON.parse(raw) as { version?: string };
    if (pkg.version) return pkg.version;
  } catch {
    // Fall back to Node resolution below.
  }
  try {
    const pkg = require(`${pkgName}/package.json`) as { version?: string };
    return pkg.version ?? null;
  } catch {
    return null;
  }
}

async function ensureOmegaDir(): Promise<void> {
  await mkdir(OMEGA_DIR, { recursive: true });
}

export async function getOmegaWorkflows(): Promise<OmegaWorkflow[]> {
  try {
    const raw = await readFile(WORKFLOWS_FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OmegaWorkflow[]) : [];
  } catch {
    return [];
  }
}

async function saveWorkflows(workflows: OmegaWorkflow[]): Promise<void> {
  await ensureOmegaDir();
  await writeFile(WORKFLOWS_FILE, JSON.stringify(workflows, null, 2), "utf8");
}

async function upsertWorkflow(workflow: OmegaWorkflow): Promise<void> {
  const workflows = await getOmegaWorkflows();
  const idx = workflows.findIndex((w) => w.workflowId === workflow.workflowId);
  workflow.updatedAt = new Date().toISOString();
  if (idx >= 0) {
    workflows[idx] = workflow;
  } else {
    workflows.unshift(workflow);
  }
  await saveWorkflows(workflows);
}

export async function getOmegaStatus(): Promise<OmegaStatus> {
  const [coreVersion, memoryVersion, sdkVersion, workflows] = await Promise.all([
    getPackageVersion("@future-agi/omega-core"),
    getPackageVersion("@future-agi/omega-memory"),
    getPackageVersion("@future-agi/omega-sdk"),
    getOmegaWorkflows(),
  ]);
  const available = Boolean(coreVersion);

  return {
    available,
    coreVersion,
    memoryVersion,
    sdkVersion,
    workflowsCount: workflows.length,
    storageFile: WORKFLOWS_FILE,
    message: available
      ? `Omega orchestrator ready (core v${coreVersion}).`
      : "Omega packages are not installed.",
  };
}

function createInitialSteps(): OmegaWorkflowStep[] {
  return [
    {
      id: "verify_sonarqube",
      label: "Verify SonarQube project",
      status: "pending",
      attempts: 0,
      maxAttempts: 2,
      startedAt: null,
      completedAt: null,
      detail: null,
      error: null,
    },
    {
      id: "analyze_codebase",
      label: "Fetch SonarQube analysis",
      status: "pending",
      attempts: 0,
      maxAttempts: 2,
      startedAt: null,
      completedAt: null,
      detail: null,
      error: null,
    },
    {
      id: "prioritize_issues",
      label: "Prioritize & flag risky issues",
      status: "pending",
      attempts: 0,
      maxAttempts: 2,
      startedAt: null,
      completedAt: null,
      detail: null,
      error: null,
    },
    {
      id: "select_candidate",
      label: "Select next safe issue",
      status: "pending",
      attempts: 0,
      maxAttempts: 2,
      startedAt: null,
      completedAt: null,
      detail: null,
      error: null,
    },
    {
      id: "tirion_fix",
      label: "Run Tirion fix on isolated branch",
      status: "pending",
      attempts: 0,
      maxAttempts: 2,
      startedAt: null,
      completedAt: null,
      detail: null,
      error: null,
    },
    {
      id: "save_receipt",
      label: "Persist workflow receipt",
      status: "pending",
      attempts: 0,
      maxAttempts: 2,
      startedAt: null,
      completedAt: null,
      detail: null,
      error: null,
    },
  ];
}

async function runWorkflowSteps(workflow: OmegaWorkflow): Promise<OmegaWorkflow> {
  workflow.status = "running";
  await upsertWorkflow(workflow);

  let latestAnalysis: Awaited<ReturnType<typeof fetchSonarQubeAnalysis>> | null =
    null;
  let latestQueue: ReturnType<typeof prioritizeIssues> | null = null;

  for (const step of workflow.steps) {
    if (step.status === "completed" || step.status === "skipped") {
      continue;
    }

    if (step.attempts >= step.maxAttempts) {
      step.status = "failed";
      workflow.status = "failed";
      await upsertWorkflow(workflow);
      return workflow;
    }

    step.status = "running";
    step.attempts += 1;
    step.startedAt = new Date().toISOString();
    step.error = null;
    await upsertWorkflow(workflow);

    try {
      if (step.id === "verify_sonarqube") {
        latestAnalysis = await fetchSonarQubeAnalysis(workflow.projectKey);
        workflow.qualityGateStatus = latestAnalysis.qualityGate.status;
        step.detail = latestAnalysis.analyzed
          ? `Project ${workflow.projectKey} connected (Quality Gate: ${latestAnalysis.qualityGate.status}).`
          : `Project ${workflow.projectKey} exists, not scanned yet.`;
      } else if (step.id === "analyze_codebase") {
        latestAnalysis =
          latestAnalysis ?? (await fetchSonarQubeAnalysis(workflow.projectKey));
        workflow.totalIssues = latestAnalysis.totalIssues ?? 0;
        workflow.qualityGateStatus = latestAnalysis.qualityGate.status;
        step.detail = latestAnalysis.analyzed
          ? `Loaded ${latestAnalysis.totalIssues ?? 0} unresolved issues (${latestAnalysis.measures.bugs ?? 0} bugs, ${latestAnalysis.measures.vulnerabilities ?? 0} vulnerabilities).`
          : latestAnalysis.message;
      } else if (step.id === "prioritize_issues") {
        latestAnalysis =
          latestAnalysis ?? (await fetchSonarQubeAnalysis(workflow.projectKey));
        latestQueue = prioritizeIssues(latestAnalysis.issues);
        workflow.riskyIssuesCount = latestQueue.summary.riskyCount;
        step.detail = `Ranked ${latestQueue.summary.total} issues (${latestQueue.summary.autoFixEligibleCount} auto-fix eligible, ${latestQueue.summary.riskyCount} require human approval).`;
      } else if (step.id === "select_candidate") {
        if (!latestQueue) {
          latestAnalysis =
            latestAnalysis ??
            (await fetchSonarQubeAnalysis(workflow.projectKey));
          latestQueue = prioritizeIssues(latestAnalysis.issues);
        }

        const existingRuns = await getTirionRuns();
        const candidate = latestQueue.queue.find((issue) => {
          if (issue.requiresHumanApproval && issue.trackedStatus !== "approved") {
            return false;
          }
          if (issue.trackedStatus === "skipped") return false;
          const attempts = existingRuns.filter(
            (r) => r.issueKey === issue.key && r.projectKey === workflow.projectKey
          ).length;
          return attempts < MAX_ATTEMPTS_PER_ISSUE;
        });

        if (candidate) {
          workflow.selectedIssueKey = candidate.key;
          workflow.selectedIssueFile = candidate.file;
          workflow.selectedIssueMessage = candidate.message;
          step.detail = `Selected ${candidate.priorityLevel} (${candidate.priorityScore}/100): ${candidate.file}${candidate.line ? `:${candidate.line}` : ""} — ${candidate.message}`;
        } else {
          workflow.selectedIssueKey = null;
          step.detail =
            "No eligible issue available (either clean, awaiting human approval, or max attempts reached).";
        }
      } else if (step.id === "tirion_fix") {
        if (!workflow.selectedIssueKey) {
          step.status = "skipped";
          step.completedAt = new Date().toISOString();
          step.detail = "Skipped — no eligible issue selected.";
          await upsertWorkflow(workflow);
          continue;
        }

        if (workflow.mode === "plan") {
          step.status = "skipped";
          step.completedAt = new Date().toISOString();
          step.detail = `Plan mode: verified candidate ${workflow.selectedIssueKey} without modifying git branches.`;
          await upsertWorkflow(workflow);
          continue;
        }

        const run = await runTirionFixForIssue({
          projectKey: workflow.projectKey,
          issueKey: workflow.selectedIssueKey,
        });

        if (run.status === "failed") {
          throw new Error(run.error || run.summary);
        }

        step.detail = `Tirion completed attempt ${run.attemptNumber}/${run.maxAttempts} on branch ${run.branchName} (${run.status}).`;
      } else if (step.id === "save_receipt") {
        await ensureOmegaDir();
        const receiptFile = resolve(OMEGA_DIR, `${workflow.workflowId}.json`);
        workflow.receiptFile = receiptFile;
        await writeFile(
          receiptFile,
          JSON.stringify(
            {
              workflowId: workflow.workflowId,
              idempotencyKey: workflow.idempotencyKey,
              projectKey: workflow.projectKey,
              mode: workflow.mode,
              qualityGateStatus: workflow.qualityGateStatus,
              totalIssues: workflow.totalIssues,
              riskyIssuesCount: workflow.riskyIssuesCount,
              selectedIssueKey: workflow.selectedIssueKey,
              generatedAt: new Date().toISOString(),
            },
            null,
            2
          ),
          "utf8"
        );
        step.detail = `Saved durable receipt to runs/omega/${workflow.workflowId}.json.`;
      }

      step.status = "completed";
      step.completedAt = new Date().toISOString();
      await upsertWorkflow(workflow);
    } catch (error) {
      step.status = "failed";
      step.error =
        error instanceof Error ? error.message : "Workflow step failed.";
      workflow.status = "failed";
      await upsertWorkflow(workflow);
      return workflow;
    }
  }

  workflow.status = "completed";
  workflow.completedAt = new Date().toISOString();
  await upsertWorkflow(workflow);
  return workflow;
}

export async function startOmegaWorkflow(params: {
  projectKey: string;
  mode?: WorkflowMode;
  idempotencyKey?: string;
}): Promise<{ workflow: OmegaWorkflow; deduplicated: boolean }> {
  const projectKey = params.projectKey.trim();
  const mode: WorkflowMode = params.mode === "execute" ? "execute" : "plan";

  if (!projectKey) {
    throw new Error("projectKey is required to start an Omega workflow.");
  }

  // Idempotency key: callers can supply their own, or we generate one per minute bucket
  const defaultBucket = new Date().toISOString().slice(0, 16);
  const idempotencyKey =
    params.idempotencyKey?.trim() || `${projectKey}:${mode}:${defaultBucket}`;

  const workflows = await getOmegaWorkflows();
  const existing = workflows.find((w) => w.idempotencyKey === idempotencyKey);
  if (existing) {
    return { workflow: existing, deduplicated: true };
  }

  const workflow: OmegaWorkflow = {
    workflowId: `wf-${Date.now()}`,
    idempotencyKey,
    projectKey,
    mode,
    status: "pending",
    selectedIssueKey: null,
    selectedIssueFile: null,
    selectedIssueMessage: null,
    qualityGateStatus: null,
    totalIssues: null,
    riskyIssuesCount: null,
    receiptFile: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: null,
    steps: createInitialSteps(),
  };

  await upsertWorkflow(workflow);
  const finished = await runWorkflowSteps(workflow);
  return { workflow: finished, deduplicated: false };
}

export async function resumeOmegaWorkflow(
  workflowId: string
): Promise<OmegaWorkflow> {
  const workflows = await getOmegaWorkflows();
  const workflow = workflows.find((w) => w.workflowId === workflowId.trim());

  if (!workflow) {
    throw new Error(`Workflow "${workflowId}" not found.`);
  }

  if (workflow.status === "completed") {
    return workflow;
  }

  return runWorkflowSteps(workflow);
}
