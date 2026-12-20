import { mkdir, readFile, writeFile, appendFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(currentDirectory, "..");
const OVERNIGHT_DIR = resolve(PROJECT_ROOT, "runs", "overnight");
const STATE_FILE = resolve(OVERNIGHT_DIR, "state.json");
const LOG_FILE = resolve(OVERNIGHT_DIR, "overnight-log.jsonl");

const API_BASE_URL = (
  process.env.NIGHTWATCH_API_URL || "http://localhost:3000"
).replace(/\/+$/, "");

function parseArgs(argv) {
  const args = {
    projectKey:
      process.env.SONAR_PROJECT_KEY || "gauravirathod0307-png_NightWatch",
    hours: 6,
    intervalSeconds: 300, // 5 minutes between cycles by default
    mode: "plan", // "plan" (safe) or "execute" (runs Tirion on isolated branches)
    resume: false,
    maxCycles: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--resume") {
      args.resume = true;
    } else if (token === "--project" && argv[i + 1]) {
      args.projectKey = argv[++i];
    } else if (token === "--hours" && argv[i + 1]) {
      args.hours = Math.max(0.01, Number(argv[++i]) || 6);
    } else if (token === "--interval-seconds" && argv[i + 1]) {
      args.intervalSeconds = Math.max(5, Number(argv[++i]) || 300);
    } else if (token === "--mode" && argv[i + 1]) {
      const m = argv[++i];
      args.mode = m === "execute" ? "execute" : "plan";
    } else if (token === "--max-cycles" && argv[i + 1]) {
      args.maxCycles = Math.max(1, Number(argv[++i]) || 1);
    }
  }

  return args;
}

async function ensureDir() {
  await mkdir(OVERNIGHT_DIR, { recursive: true });
}

async function logEvent(event, data = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    event,
    ...data,
  };
  await ensureDir();
  await appendFile(LOG_FILE, `${JSON.stringify(entry)}\n`, "utf8");
  console.log(`[${entry.timestamp}] ${event}`, data.message || "");
}

async function loadState() {
  try {
    const raw = await readFile(STATE_FILE, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function saveState(state) {
  state.updatedAt = new Date().toISOString();
  await ensureDir();
  await writeFile(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}

async function apiJson(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    signal: AbortSignal.timeout(300000),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!response.ok) {
    const message = json?.message || `HTTP ${response.status} on ${path}`;
    throw new Error(message);
  }
  return json;
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  await ensureDir();

  let state = null;
  if (options.resume) {
    const existing = await loadState();
    if (existing && existing.status !== "completed") {
      state = existing;
      state.status = "running";
      state.recoveries = (state.recoveries || 0) + 1;
      await saveState(state);
      await logEvent("RECOVERY_DETECTED", {
        runId: state.runId,
        recoveryCount: state.recoveries,
        completedCycles: state.completedCycles,
        lastWorkflowId: state.lastWorkflowId,
        message: `Resuming run ${state.runId} from cycle ${state.completedCycles + 1}`,
      });
    } else {
      await logEvent("RECOVERY_NONE", {
        message: "No incomplete overnight run found; starting a new run.",
      });
    }
  }

  if (!state) {
    const runId = `overnight-${Date.now()}`;
    const targetDurationMs = Math.round(options.hours * 60 * 60 * 1000);
    state = {
      runId,
      projectKey: options.projectKey,
      mode: options.mode,
      intervalSeconds: options.intervalSeconds,
      targetHours: options.hours,
      targetDurationMs,
      maxCycles: options.maxCycles,
      status: "running",
      recoveries: 0,
      completedCycles: 0,
      failedCycles: 0,
      lastWorkflowId: null,
      lastWorkflowStatus: null,
      lastReportId: null,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      completedAt: null,
      cycles: [],
    };
    await saveState(state);
    await logEvent("OVERNIGHT_START", {
      runId,
      projectKey: state.projectKey,
      mode: state.mode,
      targetHours: state.targetHours,
      intervalSeconds: state.intervalSeconds,
      message: `Started NightWatch overnight run ${runId} (${state.targetHours}h, mode=${state.mode})`,
    });
  }

  let stopRequested = false;
  const handleSignal = async (signal) => {
    stopRequested = true;
    state.status = "interrupted";
    await saveState(state);
    await logEvent("INTERRUPTED", {
      runId: state.runId,
      signal,
      completedCycles: state.completedCycles,
      message: `Interrupted by ${signal}. Run --resume to recover cleanly.`,
    });
    process.exit(130);
  };

  process.on("SIGINT", () => void handleSignal("SIGINT"));
  process.on("SIGTERM", () => void handleSignal("SIGTERM"));

  const startMs = Date.parse(state.startedAt);

  // If recovering from a failed/incomplete Omega workflow, attempt resume first.
  if (
    state.lastWorkflowId &&
    state.lastWorkflowStatus &&
    state.lastWorkflowStatus !== "completed"
  ) {
    try {
      const resumed = await apiJson(
        `/api/omega/workflows/${encodeURIComponent(state.lastWorkflowId)}/resume`,
        { method: "POST" }
      );
      state.lastWorkflowStatus = resumed.status;
      await saveState(state);
      await logEvent("WORKFLOW_RESUMED", {
        runId: state.runId,
        workflowId: resumed.workflowId,
        status: resumed.status,
        message: `Resumed previous workflow ${resumed.workflowId} -> ${resumed.status}`,
      });
    } catch (error) {
      await logEvent("WORKFLOW_RESUME_FAILED", {
        runId: state.runId,
        workflowId: state.lastWorkflowId,
        error: error instanceof Error ? error.message : String(error),
        message: "Could not resume previous workflow; continuing to next cycle.",
      });
    }
  }

  while (!stopRequested) {
    const elapsedMs = Date.now() - startMs;
    if (elapsedMs >= state.targetDurationMs) {
      break;
    }
    if (state.maxCycles !== null && state.completedCycles >= state.maxCycles) {
      break;
    }

    const cycleNumber = state.completedCycles + state.failedCycles + 1;
    const idempotencyKey = `${state.runId}:cycle-${cycleNumber}`;
    const cycleStart = new Date().toISOString();

    await logEvent("CYCLE_START", {
      runId: state.runId,
      cycleNumber,
      idempotencyKey,
      message: `Starting cycle ${cycleNumber} (${idempotencyKey})`,
    });

    try {
      const health = await apiJson("/health");
      const workflowResult = await apiJson("/api/omega/workflows/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectKey: state.projectKey,
          mode: state.mode,
          idempotencyKey,
        }),
      });

      const workflow = workflowResult.workflow;
      state.lastWorkflowId = workflow.workflowId;
      state.lastWorkflowStatus = workflow.status;
      state.completedCycles += 1;
      state.cycles.push({
        cycleNumber,
        idempotencyKey,
        workflowId: workflow.workflowId,
        deduplicated: Boolean(workflowResult.deduplicated),
        status: workflow.status,
        qualityGateStatus: workflow.qualityGateStatus,
        totalIssues: workflow.totalIssues,
        apiHealth: health.status,
        startedAt: cycleStart,
        completedAt: new Date().toISOString(),
      });
      await saveState(state);

      await logEvent("CYCLE_COMPLETED", {
        runId: state.runId,
        cycleNumber,
        workflowId: workflow.workflowId,
        deduplicated: Boolean(workflowResult.deduplicated),
        qualityGateStatus: workflow.qualityGateStatus,
        totalIssues: workflow.totalIssues,
        message: `Cycle ${cycleNumber} completed (workflow=${workflow.workflowId}, QG=${workflow.qualityGateStatus}, issues=${workflow.totalIssues})`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      state.failedCycles += 1;
      state.cycles.push({
        cycleNumber,
        idempotencyKey,
        status: "failed",
        error: message,
        startedAt: cycleStart,
        completedAt: new Date().toISOString(),
      });
      await saveState(state);

      await logEvent("CYCLE_FAILED", {
        runId: state.runId,
        cycleNumber,
        error: message,
        message: `Cycle ${cycleNumber} failed: ${message}`,
      });
    }

    const remainingMs = state.targetDurationMs - (Date.now() - startMs);
    if (
      remainingMs <= 0 ||
      (state.maxCycles !== null && state.completedCycles >= state.maxCycles)
    ) {
      break;
    }

    const waitMs = Math.min(state.intervalSeconds * 1000, remainingMs);
    await logEvent("CYCLE_WAIT", {
      runId: state.runId,
      waitSeconds: Math.round(waitMs / 1000),
      message: `Waiting ${Math.round(waitMs / 1000)}s before next cycle...`,
    });
    await sleep(waitMs);
  }

  // Generate final Morning Engineering Report
  try {
    const report = await apiJson("/api/reports/morning", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectKey: state.projectKey }),
    });
    state.lastReportId = report.reportId;
    await logEvent("MORNING_REPORT_GENERATED", {
      runId: state.runId,
      reportId: report.reportId,
      reportMarkdownPath: report.reportMarkdownPath,
      message: `Generated Morning Engineering Report ${report.reportId}`,
    });
  } catch (error) {
    await logEvent("MORNING_REPORT_FAILED", {
      runId: state.runId,
      error: error instanceof Error ? error.message : String(error),
      message: "Failed to generate final morning report.",
    });
  }

  state.status = "completed";
  state.completedAt = new Date().toISOString();
  await saveState(state);

  await logEvent("OVERNIGHT_COMPLETED", {
    runId: state.runId,
    completedCycles: state.completedCycles,
    failedCycles: state.failedCycles,
    recoveries: state.recoveries,
    lastReportId: state.lastReportId,
    message: `Finished overnight run ${state.runId} (${state.completedCycles} completed, ${state.failedCycles} failed, ${state.recoveries} recoveries).`,
  });
}

void main().catch(async (error) => {
  console.error("Overnight runner fatal error:", error);
  await logEvent("FATAL_ERROR", {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
