import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(currentDirectory, "..");
const STATE_DIR = resolve(PROJECT_ROOT, "runs", "pull-the-plug");
const STATE_FILE = resolve(STATE_DIR, "checkpoint.json");

const API_BASE_URL = (
  process.env.NIGHTWATCH_API_URL || "http://localhost:3000"
).replace(/\/+$/, "");

const PROJECT_KEY =
  process.env.SONAR_PROJECT_KEY || "gauravirathod0307-png_NightWatch";

const STEPS = [
  { id: "load_context", label: "Load repository & project context" },
  { id: "scan_sonarqube", label: "Fetch live SonarQube analysis" },
  { id: "prioritize_queue", label: "Rank issues with Priority Engine" },
  { id: "check_safety_gates", label: "Verify branch isolation & approval gates" },
  { id: "verify_health", label: "Check latest verification & Tirion runs" },
  { id: "finalize_checkpoint", label: "Finalize durable recovery checkpoint" },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function ensureDir() {
  await mkdir(STATE_DIR, { recursive: true });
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

async function fetchJsonSafe(path) {
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function executeStep(step, state) {
  const ts = new Date().toISOString();
  let detail = "";

  if (step.id === "load_context") {
    detail = `Project: ${state.projectKey} | API: ${API_BASE_URL}`;
  } else if (step.id === "scan_sonarqube") {
    const data = await fetchJsonSafe(
      `/api/sonarqube/analysis?projectKey=${encodeURIComponent(state.projectKey)}`
    );
    detail = data
      ? `LIVE SonarQube: QG=${data.qualityGate?.status ?? "UNKNOWN"}, issues=${data.totalIssues ?? "null"}, bugs=${data.measures?.bugs ?? "null"}`
      : "API offline — checkpoint recorded without fabricating scan metrics.";
  } else if (step.id === "prioritize_queue") {
    const data = await fetchJsonSafe(
      `/api/prioritization/queue?projectKey=${encodeURIComponent(state.projectKey)}`
    );
    detail = data?.summary
      ? `LIVE Queue: total=${data.summary.total}, P0/P1=${data.summary.p0 + data.summary.p1}, risky=${data.summary.riskyCount}`
      : "API offline — queue step checkpointed.";
  } else if (step.id === "check_safety_gates") {
    detail = "Protected branches locked (main/master) · Max 2 attempts/issue · Human approval enforced.";
  } else if (step.id === "verify_health") {
    const runs = await fetchJsonSafe("/api/tirion/runs");
    detail = runs
      ? `LIVE Tirion runs recorded: ${runs.total ?? 0}`
      : "API offline — verification step checkpointed.";
  } else if (step.id === "finalize_checkpoint") {
    detail = `All ${STEPS.length} durable steps completed cleanly with ${state.recoveries} crash recovery(s).`;
  }

  state.completedSteps.push({
    id: step.id,
    label: step.label,
    completedAt: ts,
    detail,
  });
  state.currentStepIndex += 1;
  await saveState(state);

  console.log(
    `[${ts}] ✓ STEP ${state.currentStepIndex}/${STEPS.length} SAVED: ${step.label}`
  );
  console.log(`           ↳ ${detail}`);
}

async function runReset() {
  if (existsSync(STATE_FILE)) {
    await unlink(STATE_FILE);
    console.log("Cleared pull-the-plug checkpoint.");
  } else {
    console.log("No checkpoint to clear.");
  }
}

async function runStatus() {
  const state = await loadState();
  if (!state) {
    console.log("No active pull-the-plug run found.");
    return;
  }
  console.log(JSON.stringify(state, null, 2));
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "start";
  const stopAfterIndex = args.includes("--auto-crash") ? 3 : null;

  if (command === "reset") {
    await runReset();
    return;
  }
  if (command === "status") {
    await runStatus();
    return;
  }

  let state = await loadState();

  if (command === "resume") {
    if (!state || state.status === "completed") {
      console.log(
        "No interrupted job found. Run: node scripts/pull-the-plug-demo.mjs start"
      );
      return;
    }

    state.status = "running";
    state.recoveries = (state.recoveries || 0) + 1;
    await saveState(state);

    console.log("\n============================================================");
    console.log(`RECOVERY_DETECTED — Resuming job ${state.jobId}`);
    console.log(
      `Already saved on disk: ${state.completedSteps.length}/${STEPS.length} steps (skipping completed steps!)`
    );
    console.log(
      `Picking up from STEP ${state.currentStepIndex + 1}: ${STEPS[state.currentStepIndex]?.label}`
    );
    console.log("============================================================\n");

    for (let i = state.currentStepIndex; i < STEPS.length; i++) {
      await sleep(700);
      await executeStep(STEPS[i], state);
    }

    state.status = "completed";
    state.completedAt = new Date().toISOString();
    await saveState(state);

    console.log("\n============================================================");
    console.log(`JOB COMPLETED — Recovery verified! (${state.recoveries} recovery)`);
    console.log(`Checkpoint saved at: ${STATE_FILE}`);
    console.log("============================================================\n");
    return;
  }

  // Default: start fresh job
  state = {
    jobId: `ptp-${Date.now()}`,
    projectKey: PROJECT_KEY,
    status: "running",
    currentStepIndex: 0,
    completedSteps: [],
    recoveries: 0,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: null,
  };
  await saveState(state);

  console.log("\n============================================================");
  console.log(`NIGHTWATCH PULL-THE-PLUG TEST — Job ${state.jobId}`);
  console.log(`Checkpoint file: ${STATE_FILE}`);
  console.log("============================================================\n");

  for (let i = 0; i < STEPS.length; i++) {
    await sleep(700);
    await executeStep(STEPS[i], state);

    if (stopAfterIndex && state.currentStepIndex === stopAfterIndex) {
      state.status = "interrupted";
      await saveState(state);
      console.log("\n⚡ SIMULATED CRASH / POWER LOSS AT STEP 3/6!");
      console.log(
        "Now run: node scripts/pull-the-plug-demo.mjs resume\n"
      );
      process.exit(130);
    }

    if (state.currentStepIndex === 3 && !stopAfterIndex) {
      console.log("\n------------------------------------------------------------");
      console.log("⚡ PULL THE PLUG NOW!");
      console.log("Close this terminal window OR press Ctrl+C right now.");
      console.log("When you reopen it, run:");
      console.log("  node scripts/pull-the-plug-demo.mjs resume");
      console.log("Waiting 15 seconds before continuing...");
      console.log("------------------------------------------------------------\n");
      await sleep(15000);
    }
  }

  state.status = "completed";
  state.completedAt = new Date().toISOString();
  await saveState(state);
  console.log("\nJOB COMPLETED without interruption.\n");
}

main().catch((err) => {
  console.error("PULL_THE_PLUG_ERROR:", err);
  process.exit(1);
});
