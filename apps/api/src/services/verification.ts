import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchSonarQubeAnalysis } from "./sonarqube.js";
import { prioritizeIssues } from "./prioritization.js";
import { getTirionRuns } from "./tirion.js";
import { getOmegaWorkflows } from "./omega.js";

const execFileAsync = promisify(execFile);

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(currentDirectory, "../../../..");
const REPORTS_DIR = resolve(PROJECT_ROOT, "runs", "reports");
const LATEST_VERIFICATION_FILE = resolve(
  PROJECT_ROOT,
  "runs",
  "verification-latest.json"
);
const BASELINE_FILE = resolve(
  PROJECT_ROOT,
  "runs",
  "verification-baseline.json"
);
const LATEST_REPORT_FILE = resolve(REPORTS_DIR, "morning-report-latest.json");
const OVERNIGHT_STATE_FILE = resolve(
  PROJECT_ROOT,
  "runs",
  "overnight",
  "state.json"
);

function looksLikeNoChangesSummary(summary: string): boolean {
  const s = summary.toLowerCase();
  return (
    s.includes("do not exist in this repository") ||
    s.includes("does not exist in this repository") ||
    s.includes("no such file") ||
    s.includes("no changes can or need to be made") ||
    s.includes("no changes were made")
  );
}

async function getGitDiffForBranch(
  branchName: string,
  targetFile?: string
): Promise<{ diff: string | null; matchesTargetFile: boolean; changedFiles: string[] }> {
  if (!branchName || branchName === "main" || branchName === "master") {
    return { diff: null, matchesTargetFile: false, changedFiles: [] };
  }
  try {
    const { stdout: filesStdout } = await execFileAsync(
      "git",
      ["diff", "--name-only", `main...${branchName}`, "--"],
      { cwd: PROJECT_ROOT, timeout: 10000 }
    );
    const changedFiles = filesStdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const normalizedTarget = targetFile?.replace(/\\/g, "/").trim() ?? "";
    const matchesTargetFile = normalizedTarget
      ? changedFiles.some(
          (f) => f === normalizedTarget || f.endsWith(`/${normalizedTarget}`)
        )
      : changedFiles.length > 0;

    // If a target file was specified and the branch only touches unrelated files,
    // don't attach a misleading unrelated diff.
    if (normalizedTarget && !matchesTargetFile) {
      return { diff: null, matchesTargetFile: false, changedFiles };
    }

    const diffArgs = normalizedTarget
      ? ["diff", "--no-color", `main...${branchName}`, "--", normalizedTarget]
      : ["diff", "--no-color", `main...${branchName}`, "--"];

    const { stdout } = await execFileAsync("git", diffArgs, {
      cwd: PROJECT_ROOT,
      timeout: 10000,
      maxBuffer: 512 * 1024,
    });
    const trimmed = stdout.trim();
    if (!trimmed) {
      return { diff: null, matchesTargetFile, changedFiles };
    }
    const diff =
      trimmed.length > 2400
        ? `${trimmed.slice(0, 2400)}\n... (diff truncated)`
        : trimmed;
    return { diff, matchesTargetFile, changedFiles };
  } catch {
    return { diff: null, matchesTargetFile: false, changedFiles: [] };
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatEffort(minutes: number | null): string {
  if (minutes === null || minutes <= 0) return "0 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
}

function explainQualityGate(status: string, analyzed: boolean): string {
  if (!analyzed) {
    return "No code scan has completed yet, so the Quality Gate has not been evaluated.";
  }
  switch (status.toUpperCase()) {
    case "OK":
      return "All configured Quality Gate conditions are passing.";
    case "ERROR":
      return "One or more Quality Gate conditions are failing and require attention before release.";
    case "WARN":
      return "Quality Gate passed with warnings that should be reviewed.";
    case "NONE":
    default:
      return "No Quality Gate conditions are configured/evaluated for this project yet in SonarQube.";
  }
}

function computeReadinessVerdict(params: {
  analyzed: boolean;
  qualityGateStatus: string;
  vulnerabilities: number | null;
  bugs: number | null;
  p0Count: number;
  verificationPassed: boolean | null;
}): { level: "healthy" | "attention" | "action_required" | "awaiting_scan"; label: string; reason: string } {
  if (!params.analyzed) {
    return {
      level: "awaiting_scan",
      label: "Awaiting First Scan",
      reason: "Connect and scan this repository to generate baseline metrics.",
    };
  }
  if (
    params.qualityGateStatus === "ERROR" ||
    params.verificationPassed === false ||
    params.p0Count > 0 ||
    (params.vulnerabilities ?? 0) > 0
  ) {
    const reasons: string[] = [];
    if (params.qualityGateStatus === "ERROR") reasons.push("Quality Gate failing");
    if (params.p0Count > 0) reasons.push(`${params.p0Count} P0 critical issue(s)`);
    if ((params.vulnerabilities ?? 0) > 0)
      reasons.push(`${params.vulnerabilities} security vulnerability(ies)`);
    if (params.verificationPassed === false) reasons.push("build verification failed");
    return {
      level: "action_required",
      label: "Action Required",
      reason: reasons.join(" · "),
    };
  }
  if ((params.bugs ?? 0) > 0) {
    return {
      level: "attention",
      label: "Needs Attention",
      reason: `${params.bugs} open bug(s) remain to review.`,
    };
  }
  return {
    level: "healthy",
    label: "Healthy",
    reason: "No blocking vulnerabilities, bugs, or P0 issues detected.",
  };
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

interface OvernightStateSummary {
  runId: string;
  status: string;
  mode: string;
  completedCycles: number;
  failedCycles: number;
  recoveries: number;
  startedAt: string;
  completedAt: string | null;
}

export interface CommandCheckResult {
  name: string;
  command: string;
  passed: boolean;
  exitCode: number;
  durationMs: number;
  output: string;
}

export interface SonarSnapshot {
  projectKey: string;
  analyzed: boolean;
  qualityGateStatus: string;
  totalIssues: number | null;
  bugs: number | null;
  vulnerabilities: number | null;
  codeSmells: number | null;
  securityHotspots: number | null;
  issueKeys: string[];
  capturedAt: string;
}

export interface VerificationResult {
  verificationId: string;
  projectKey: string;
  passed: boolean;
  apiBuild: CommandCheckResult;
  webBuild: CommandCheckResult;
  before: SonarSnapshot;
  after: SonarSnapshot;
  resolvedIssueKeys: string[];
  newIssueKeys: string[];
  summary: string;
  verifiedAt: string;
}

export interface MorningReportFixItem {
  runId: string;
  issueKey: string;
  file: string;
  line: number | null;
  rule: string;
  branchName: string;
  attemptNumber: number;
  maxAttempts: number;
  status: string;
  explanation: string;
  diff: string | null;
  noChangesApplied?: boolean;
  mismatchReason?: string | null;
}

export interface MorningReportHotspotFile {
  file: string;
  issueCount: number;
  p0Count: number;
  highestPriority: string;
}

export interface MorningReportApprovedIssue {
  issueKey: string;
  file: string;
  line: number | null;
  rule: string;
  type: string;
  severity: string;
  priorityLevel: string;
  priorityScore: number;
  message: string;
  effortMinutes: number | null;
  tirionRunId: string | null;
  tirionStatus: string | null;
  branchName: string | null;
  explanation: string | null;
  diff: string | null;
  noChangesApplied?: boolean;
  mismatchReason?: string | null;
}

export interface MorningReport {
  reportId: string;
  projectKey: string;
  generatedAt: string;
  reportMarkdownPath: string;
  reportJsonPath: string;
  readinessLabel?: string;
  readinessReason?: string;
  qualityGateStatus: string;
  qualityGateExplanation?: string;
  totalIssues: number | null;
  bugs: number | null;
  vulnerabilities: number | null;
  codeSmells: number | null;
  securityHotspots?: number | null;
  coverage?: number | null;
  duplications?: number | null;
  linesOfCode?: number | null;
  technicalDebtMinutes?: number | null;
  p0Count?: number;
  p1Count?: number;
  p2Count?: number;
  p3Count?: number;
  autoFixEligibleCount?: number;
  riskyCount: number;
  approvedIssuesCount?: number;
  approvedIssues?: MorningReportApprovedIssue[];
  topHotspotFiles?: MorningReportHotspotFile[];
  recommendedActions?: string[];
  tirionRunsTotal: number;
  tirionRunsFailed: number;
  tirionRunsAwaitingVerification: number;
  omegaWorkflowsTotal: number;
  omegaWorkflowsCompleted: number;
  verificationPassed: boolean | null;
  verifiedFixedCount: number;
  fixedFixes: MorningReportFixItem[];
  markdown: string;
}

async function ensureReportsDir(): Promise<void> {
  await mkdir(REPORTS_DIR, { recursive: true });
}

async function runNpmBuild(
  name: string,
  workspace: string
): Promise<CommandCheckResult> {
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const args = ["--workspace", workspace, "run", "build"];
  const start = Date.now();

  try {
    const { stdout, stderr } = await execFileAsync(npmCmd, args, {
      cwd: PROJECT_ROOT,
      timeout: 120000,
      shell: process.platform === "win32",
    });

    return {
      name,
      command: `${npmCmd} ${args.join(" ")}`,
      passed: true,
      exitCode: 0,
      durationMs: Date.now() - start,
      output: (stdout || stderr || "Build succeeded.").trim().slice(-800),
    };
  } catch (error) {
    const err = error as {
      code?: number | string;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    return {
      name,
      command: `${npmCmd} ${args.join(" ")}`,
      passed: false,
      exitCode: typeof err.code === "number" ? err.code : 1,
      durationMs: Date.now() - start,
      output: (err.stderr || err.stdout || err.message || "Build failed.")
        .trim()
        .slice(-800),
    };
  }
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function toSnapshot(
  analysis: Awaited<ReturnType<typeof fetchSonarQubeAnalysis>>
): SonarSnapshot {
  return {
    projectKey: analysis.projectKey,
    analyzed: analysis.analyzed,
    qualityGateStatus: analysis.qualityGate.status,
    totalIssues: analysis.totalIssues,
    bugs: analysis.measures.bugs,
    vulnerabilities: analysis.measures.vulnerabilities,
    codeSmells: analysis.measures.codeSmells,
    securityHotspots: analysis.measures.securityHotspots,
    issueKeys: analysis.issues.map((i) => i.key),
    capturedAt: analysis.fetchedAt,
  };
}

export async function getLatestVerification(): Promise<VerificationResult | null> {
  return readJsonFile<VerificationResult>(LATEST_VERIFICATION_FILE);
}

export async function runAutomatedVerification(
  projectKeyOverride?: string
): Promise<VerificationResult> {
  const analysis = await fetchSonarQubeAnalysis(projectKeyOverride);
  const after = toSnapshot(analysis);

  // Load baseline snapshot for this project, or record the first genuine baseline.
  const existingBaseline = await readJsonFile<SonarSnapshot>(BASELINE_FILE);
  const before: SonarSnapshot =
    existingBaseline && existingBaseline.projectKey === after.projectKey
      ? existingBaseline
      : after;

  if (!existingBaseline || existingBaseline.projectKey !== after.projectKey) {
    await ensureReportsDir();
    await writeFile(BASELINE_FILE, JSON.stringify(before, null, 2), "utf8");
  }

  // Run genuine production builds sequentially to avoid file contention.
  const apiBuild = await runNpmBuild("API Build", "apps/api");
  const webBuild = await runNpmBuild("Web Build", "apps/web");

  const beforeSet = new Set(before.issueKeys);
  const afterSet = new Set(after.issueKeys);

  const resolvedIssueKeys = before.issueKeys.filter((k) => !afterSet.has(k));
  const newIssueKeys = after.issueKeys.filter((k) => !beforeSet.has(k));

  const passed =
    apiBuild.passed &&
    webBuild.passed &&
    after.analyzed &&
    after.qualityGateStatus === "OK";

  const result: VerificationResult = {
    verificationId: `verify-${Date.now()}`,
    projectKey: after.projectKey,
    passed,
    apiBuild,
    webBuild,
    before,
    after,
    resolvedIssueKeys,
    newIssueKeys,
    summary: passed
      ? `Verification PASSED: API build, Web build, and SonarQube Quality Gate OK (${resolvedIssueKeys.length} resolved).`
      : `Verification incomplete/failed: API build ${
          apiBuild.passed ? "PASS" : "FAIL"
        }, Web build ${webBuild.passed ? "PASS" : "FAIL"}, Quality Gate ${
          after.qualityGateStatus
        }.`,
    verifiedAt: new Date().toISOString(),
  };

  await ensureReportsDir();
  await writeFile(
    LATEST_VERIFICATION_FILE,
    JSON.stringify(result, null, 2),
    "utf8"
  );

  return result;
}

export async function getLatestMorningReport(): Promise<MorningReport | null> {
  return readJsonFile<MorningReport>(LATEST_REPORT_FILE);
}

export async function generateMorningReport(
  projectKeyOverride?: string
): Promise<MorningReport> {
  await ensureReportsDir();

  const [analysis, tirionRuns, omegaWorkflows, verification, overnightState] =
    await Promise.all([
      fetchSonarQubeAnalysis(projectKeyOverride),
      getTirionRuns(),
      getOmegaWorkflows(),
      getLatestVerification(),
      readJsonFile<OvernightStateSummary>(OVERNIGHT_STATE_FILE),
    ]);

  const { queue, summary } = prioritizeIssues(analysis.issues);

  const projectTirionRuns = tirionRuns.filter(
    (r) => r.projectKey === analysis.projectKey
  );
  const projectWorkflows = omegaWorkflows.filter(
    (w) => w.projectKey === analysis.projectKey
  );

  const reportId = `morning-${Date.now()}`;
  const generatedAt = new Date().toISOString();
  const reportMarkdownPath = resolve(REPORTS_DIR, `${reportId}.md`);
  const reportJsonPath = resolve(REPORTS_DIR, `${reportId}.json`);

  const projectVerification =
    verification && verification.projectKey === analysis.projectKey
      ? verification
      : null;

  const verifiedFixedCount = projectVerification
    ? projectVerification.resolvedIssueKeys.length
    : 0;

  const tirionFailed = projectTirionRuns.filter(
    (r) => r.status === "failed"
  ).length;
  const tirionAwaiting = projectTirionRuns.filter(
    (r) => r.status === "awaiting_verification"
  ).length;
  const omegaCompleted = projectWorkflows.filter(
    (w) => w.status === "completed"
  ).length;

  const qualityGateExplanation = explainQualityGate(
    analysis.qualityGate.status,
    analysis.analyzed
  );

  const readiness = computeReadinessVerdict({
    analyzed: analysis.analyzed,
    qualityGateStatus: analysis.qualityGate.status,
    vulnerabilities: analysis.measures.vulnerabilities,
    bugs: analysis.measures.bugs,
    p0Count: summary.p0,
    verificationPassed: projectVerification ? projectVerification.passed : null,
  });

  // Group prioritized issues by file to surface top hotspot files.
  const fileStats = new Map<
    string,
    { issueCount: number; p0Count: number; bestRank: number; highestPriority: string }
  >();
  const rankMap: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
  for (const item of queue) {
    const existing = fileStats.get(item.file) ?? {
      issueCount: 0,
      p0Count: 0,
      bestRank: 4,
      highestPriority: "P3",
    };
    existing.issueCount += 1;
    if (item.priorityLevel === "P0") existing.p0Count += 1;
    const itemRank = rankMap[item.priorityLevel] ?? 4;
    if (itemRank < existing.bestRank) {
      existing.bestRank = itemRank;
      existing.highestPriority = item.priorityLevel;
    }
    fileStats.set(item.file, existing);
  }
  const topHotspotFiles: MorningReportHotspotFile[] = Array.from(
    fileStats.entries()
  )
    .map(([file, stats]) => ({
      file,
      issueCount: stats.issueCount,
      p0Count: stats.p0Count,
      highestPriority: stats.highestPriority,
    }))
    .sort((a, b) => b.p0Count - a.p0Count || b.issueCount - a.issueCount)
    .slice(0, 5);

  const topIssuesTableRows =
    queue.length === 0
      ? ["| — | — | No unresolved issues reported by SonarQube. | — | — | — |"]
      : queue.slice(0, 12).map((i, idx) => {
          const location = `\`${i.file}${i.line ? `:${i.line}` : ""}\``;
          const gate = i.requiresHumanApproval ? "Human Approval" : "Auto-Fix OK";
          const effort = i.effortMinutes !== null ? `${i.effortMinutes}m` : "—";
          return `| ${idx + 1} | **${i.priorityLevel} · ${i.priorityScore}** | ${location} | ${i.type} (${i.severity}) | ${effort} · ${gate} | ${escapeMarkdownCell(i.message)} |`;
        });

  // Gather real git diffs for every Tirion fix branch, filtering out unrelated diffs.
  const fixedRunsWithDiffs = await Promise.all(
    projectTirionRuns
      .filter((r) => r.status === "awaiting_verification" || r.exitCode === 0)
      .slice(0, 10)
      .map(async (run) => {
        const noChangesInSummary = looksLikeNoChangesSummary(run.summary);
        const diffInfo = await getGitDiffForBranch(run.branchName, run.file);
        const noChangesApplied =
          noChangesInSummary || !diffInfo.matchesTargetFile || !diffInfo.diff;
        let mismatchReason: string | null = null;
        if (noChangesInSummary) {
          mismatchReason =
            "Tirion reported that the target file was not present in the local workspace, so no fix was applied.";
        } else if (!diffInfo.matchesTargetFile) {
          mismatchReason =
            diffInfo.changedFiles.length > 0
              ? `Branch did not modify ${run.file} (unrelated files omitted to keep this report accurate).`
              : `No committed changes found for ${run.file} on ${run.branchName}.`;
        }
        return {
          run,
          diff: noChangesApplied ? null : diffInfo.diff,
          noChangesApplied,
          mismatchReason,
        };
      })
  );

  const appliedFixes = fixedRunsWithDiffs.filter((f) => !f.noChangesApplied);
  const skippedFixes = fixedRunsWithDiffs.filter((f) => f.noChangesApplied);

  // Collect ALL approved bugs/issues for this project and link each to its latest Tirion run & diff.
  const latestRunByIssue = new Map<string, (typeof projectTirionRuns)[number]>();
  for (const run of projectTirionRuns) {
    if (!latestRunByIssue.has(run.issueKey)) {
      latestRunByIssue.set(run.issueKey, run);
    }
  }
  const diffByRunId = new Map(
    fixedRunsWithDiffs.map((entry) => [entry.run.runId, entry])
  );

  const approvedQueueIssues = queue.filter((i) => i.trackedStatus === "approved");
  const approvedIssues: MorningReportApprovedIssue[] = await Promise.all(
    approvedQueueIssues.map(async (issue) => {
      const run = latestRunByIssue.get(issue.key) ?? null;
      if (!run) {
        return {
          issueKey: issue.key,
          file: issue.file,
          line: issue.line,
          rule: issue.rule,
          type: issue.type,
          severity: issue.severity,
          priorityLevel: issue.priorityLevel,
          priorityScore: issue.priorityScore,
          message: issue.message,
          effortMinutes: issue.effortMinutes,
          tirionRunId: null,
          tirionStatus: "awaiting_fix",
          branchName: null,
          explanation: null,
          diff: null,
          noChangesApplied: false,
          mismatchReason: null,
        };
      }

      const cached = diffByRunId.get(run.runId);
      if (cached) {
        return {
          issueKey: issue.key,
          file: issue.file,
          line: issue.line,
          rule: issue.rule,
          type: issue.type,
          severity: issue.severity,
          priorityLevel: issue.priorityLevel,
          priorityScore: issue.priorityScore,
          message: issue.message,
          effortMinutes: issue.effortMinutes,
          tirionRunId: run.runId,
          tirionStatus: run.status,
          branchName: run.branchName,
          explanation: run.summary,
          diff: cached.diff,
          noChangesApplied: cached.noChangesApplied,
          mismatchReason: cached.mismatchReason,
        };
      }

      const noChangesInSummary = looksLikeNoChangesSummary(run.summary);
      const diffInfo = await getGitDiffForBranch(run.branchName, run.file);
      const noChangesApplied =
        noChangesInSummary || !diffInfo.matchesTargetFile || !diffInfo.diff;
      const mismatchReason = noChangesInSummary
        ? "Tirion reported that the target file was not present in the local workspace, so no fix was applied."
        : !diffInfo.matchesTargetFile
        ? diffInfo.changedFiles.length > 0
          ? `Branch did not modify ${run.file} (unrelated files omitted to keep this report accurate).`
          : `No committed changes found for ${run.file} on ${run.branchName}.`
        : null;

      return {
        issueKey: issue.key,
        file: issue.file,
        line: issue.line,
        rule: issue.rule,
        type: issue.type,
        severity: issue.severity,
        priorityLevel: issue.priorityLevel,
        priorityScore: issue.priorityScore,
        message: issue.message,
        effortMinutes: issue.effortMinutes,
        tirionRunId: run.runId,
        tirionStatus: run.status,
        branchName: run.branchName,
        explanation: run.summary,
        diff: noChangesApplied ? null : diffInfo.diff,
        noChangesApplied,
        mismatchReason,
      };
    })
  );

  const approvedAwaitingFixCount = approvedIssues.filter(
    (i) => i.tirionStatus === "awaiting_fix"
  ).length;

  // Build actionable next steps strictly from real findings.
  const recommendedActions: string[] = [];
  if (!analysis.analyzed) {
    recommendedActions.push(
      `Run an initial SonarQube scan for \`${analysis.projectKey}\` to establish a code health baseline.`
    );
  }
  if (approvedAwaitingFixCount > 0) {
    recommendedActions.push(
      `Run Tirion on the ${approvedAwaitingFixCount} approved bug(s)/issue(s) that are still awaiting a fix.`
    );
  }
  if (appliedFixes.length > 0) {
    recommendedActions.push(
      `Review and approve/merge the ${appliedFixes.length} real code fix(es) on isolated Tirion branches.`
    );
  }
  if (skippedFixes.length > 0) {
    recommendedActions.push(
      `Ensure \`${analysis.projectKey}\` is checked out as the Tirion target workspace before retrying fixes (${skippedFixes.length} attempt(s) could not find the target file locally).`
    );
  }
  if (topHotspotFiles.length > 0) {
    const top = topHotspotFiles[0];
    recommendedActions.push(
      `Prioritize \`${top.file}\` first — highest concentration with ${top.issueCount} open issue(s) (${top.p0Count} P0).`
    );
  }
  if (summary.riskyCount > 0) {
    recommendedActions.push(
      `Triage ${summary.riskyCount} high-risk issue(s) requiring explicit human approval (e.g., security vulnerabilities and injection paths).`
    );
  }
  if (analysis.analyzed && analysis.qualityGate.status === "NONE") {
    recommendedActions.push(
      `Configure Quality Gate conditions for \`${analysis.projectKey}\` in SonarQube so future reports show PASS/FAIL status.`
    );
  }
  if (!projectVerification) {
    recommendedActions.push(
      `Run automated verification (\`POST /api/verification/run\`) to verify API/Web production builds and capture before/after snapshots.`
    );
  } else if (!projectVerification.passed) {
    recommendedActions.push(
      `Investigate the failing verification step (API Build: ${projectVerification.apiBuild.passed ? "PASS" : "FAIL"}, Web Build: ${projectVerification.webBuild.passed ? "PASS" : "FAIL"}).`
    );
  }
  if (recommendedActions.length === 0) {
    recommendedActions.push(
      "Everything looks healthy — monitor the next scheduled SonarQube scan."
    );
  }

  const plainEnglishSummary = [
    analysis.analyzed
      ? `**Status: ${readiness.label}** — ${readiness.reason}`
      : `**Status: ${readiness.label}** — ${readiness.reason}`,
    analysis.analyzed
      ? `NightForge analyzed **${analysis.projectKey}** on SonarQube. Quality Gate is **${analysis.qualityGate.status}** (${qualityGateExplanation}) with **${analysis.totalIssues ?? 0}** open issues (**${analysis.measures.bugs ?? 0}** bugs, **${analysis.measures.vulnerabilities ?? 0}** vulnerabilities, and **${analysis.measures.codeSmells ?? 0}** code smells). Estimated remediation effort: **${formatEffort(analysis.measures.technicalDebtMinutes ?? summary.totalEffortMinutes)}**.`
      : `NightForge checked **${analysis.projectKey}**, and it is awaiting its first SonarQube code scan.`,
    projectTirionRuns.length > 0 || approvedIssues.length > 0
      ? `Approved bugs/issues for this repo: **${approvedIssues.length}** (**${approvedAwaitingFixCount}** awaiting Tirion fix). Tirion recorded **${projectTirionRuns.length}** fix attempt(s): **${appliedFixes.length}** with verified code diffs ready for review, **${skippedFixes.length}** with no changes applied, and **${tirionFailed}** failed.`
      : `No issues have been approved and Tirion has not run any fix attempts for this repository yet.`,
    projectVerification
      ? `Latest build verification: **API Build ${projectVerification.apiBuild.passed ? "PASSED" : "FAILED"}** (${formatDuration(projectVerification.apiBuild.durationMs)}), **Web Build ${projectVerification.webBuild.passed ? "PASSED" : "FAILED"}** (${formatDuration(projectVerification.webBuild.durationMs)}), Quality Gate **${projectVerification.before.qualityGateStatus} → ${projectVerification.after.qualityGateStatus}**.`
      : `No automated build verification run has been executed yet for \`${analysis.projectKey}\`.`,
  ].join("\n\n");

  const fixDetailsSection =
    fixedRunsWithDiffs.length === 0
      ? [
          `- No completed Tirion fixes recorded yet for \`${analysis.projectKey}\`.`,
          `  Once Tirion fixes an issue on an isolated branch, the exact explanation and \`git diff\` will appear here.`,
        ]
      : [
          ...(appliedFixes.length > 0
            ? appliedFixes.flatMap(({ run, diff }, idx) => [
                `### ${idx + 1}. \`${run.file}${run.line ? `:${run.line}` : ""}\` (${run.rule})`,
                `- **Branch:** \`${run.branchName}\` (Attempt ${run.attemptNumber}/${run.maxAttempts})`,
                `- **Status:** \`${run.status}\``,
                `- **Summary:** ${run.summary}`,
                `- **Code Diff (\`main...${run.branchName}\`):**`,
                `\`\`\`diff`,
                diff ?? "",
                `\`\`\``,
                ``,
              ])
            : []),
          ...(skippedFixes.length > 0
            ? [
                `### Attempts With No Code Changes Applied (${skippedFixes.length})`,
                ``,
                ...skippedFixes.map(
                  ({ run, mismatchReason }) =>
                    `- **\`${run.file}${run.line ? `:${run.line}` : ""}\`** (${run.rule}, branch \`${run.branchName}\`): ${mismatchReason ?? run.summary}`
                ),
              ]
            : []),
        ];

  const hotspotLines =
    topHotspotFiles.length === 0
      ? ["- No hotspot files identified."]
      : topHotspotFiles.map(
          (h, idx) =>
            `${idx + 1}. \`${h.file}\` — **${h.issueCount}** issue(s)${
              h.p0Count > 0 ? ` (**${h.p0Count} P0**)` : ""
            } · highest priority **${h.highestPriority}**`
        );

  const approvedTableRows =
    approvedIssues.length === 0
      ? ["| — | — | No approved bugs/issues for this repository yet. | — | — | — |"]
      : approvedIssues.map((item, idx) => {
          const location = `\`${item.file}${item.line ? `:${item.line}` : ""}\``;
          const statusLabel = item.noChangesApplied
            ? `No changes (${item.tirionStatus ?? "attempted"})`
            : item.tirionStatus === "awaiting_fix"
            ? "Approved — awaiting fix"
            : item.tirionStatus ?? "approved";
          return `| ${idx + 1} | **${item.priorityLevel} · ${item.priorityScore}** | ${location} | ${item.type} (${item.severity}) | \`${statusLabel}\` | ${escapeMarkdownCell(item.message)} |`;
        });

  const approvedDiffBlocks = approvedIssues
    .filter((i) => i.diff && !i.noChangesApplied)
    .flatMap((item, idx) => [
      `#### ${idx + 1}. \`${item.file}${item.line ? `:${item.line}` : ""}\` (${item.rule})`,
      `- **Branch:** \`${item.branchName}\``,
      ...(item.explanation ? [`- **Summary:** ${item.explanation}`] : []),
      `\`\`\`diff`,
      item.diff ?? "",
      `\`\`\``,
      ``,
    ]);

  const markdown = [
    `# NightForge Morning Engineering Report`,
    ``,
    `| Field | Value |`,
    `| --- | --- |`,
    `| **Report ID** | \`${reportId}\` |`,
    `| **Generated** | ${generatedAt} |`,
    `| **Project Key** | \`${analysis.projectKey}\` |`,
    `| **Readiness** | **${readiness.label}** |`,
    `| **SonarQube Host** | ${analysis.hostUrl} |`,
    ``,
    `## Executive Summary`,
    ``,
    plainEnglishSummary,
    ``,
    `## Recommended Next Steps`,
    ``,
    ...recommendedActions.map((action) => `- [ ] ${action}`),
    ``,
    `## 1. Approved Bugs & Issues (${approvedIssues.length})`,
    ``,
    `| # | Priority | Location | Type & Severity | Status | Summary |`,
    `| --- | --- | --- | --- | --- | --- |`,
    ...approvedTableRows,
    ...(approvedDiffBlocks.length > 0
      ? [``, `### Code Diffs for Approved Bugs`, ``, ...approvedDiffBlocks]
      : []),
    ``,
    `## 2. Code Health & Quality Gate`,
    ``,
    `| Metric | Value |`,
    `| --- | --- |`,
    `| **Analyzed** | ${analysis.analyzed ? "Yes" : "No (awaiting first scan)"} |`,
    `| **Quality Gate** | **${analysis.qualityGate.status}** |`,
    `| **Total Unresolved Issues** | ${analysis.totalIssues ?? "N/A"} |`,
    `| **Bugs** | ${analysis.measures.bugs ?? "N/A"} |`,
    `| **Vulnerabilities** | ${analysis.measures.vulnerabilities ?? "N/A"} |`,
    `| **Code Smells** | ${analysis.measures.codeSmells ?? "N/A"} |`,
    `| **Security Hotspots** | ${analysis.measures.securityHotspots ?? "N/A"} |`,
    `| **Lines of Code** | ${analysis.measures.linesOfCode ?? "N/A"} |`,
    `| **Coverage** | ${analysis.measures.coverage !== null ? `${analysis.measures.coverage}%` : "N/A"} |`,
    `| **Duplications** | ${analysis.measures.duplications !== null ? `${analysis.measures.duplications}%` : "N/A"} |`,
    `| **Technical Debt** | ${formatEffort(analysis.measures.technicalDebtMinutes ?? summary.totalEffortMinutes)} |`,
    ``,
    `> ${qualityGateExplanation}`,
    ``,
    `## 3. Priority Breakdown & Top Hotspot Files`,
    ``,
    `| Priority | Count | Share | Notes |`,
    `| --- | --- | --- | --- |`,
    `| **P0 (Critical)** | ${summary.p0} | ${summary.total ? Math.round((summary.p0 / summary.total) * 100) : 0}% | Fix immediately |`,
    `| **P1 (High)** | ${summary.p1} | ${summary.total ? Math.round((summary.p1 / summary.total) * 100) : 0}% | High impact bugs/risks |`,
    `| **P2 (Medium)** | ${summary.p2} | ${summary.total ? Math.round((summary.p2 / summary.total) * 100) : 0}% | Maintainability & smells |`,
    `| **P3 (Low)** | ${summary.p3} | ${summary.total ? Math.round((summary.p3 / summary.total) * 100) : 0}% | Low-risk cleanup |`,
    ``,
    `- **Human Approval Required:** ${summary.riskyCount} · **Auto-Fix Eligible:** ${summary.autoFixEligibleCount} · **Ranked Sample:** ${summary.total} issue(s)`,
    ``,
    `### Top Hotspot Files`,
    ``,
    ...hotspotLines,
    ``,
    `## 4. Top Prioritized Issues`,
    ``,
    `| # | Priority | Location | Type & Severity | Effort & Gate | Summary |`,
    `| --- | --- | --- | --- | --- | --- |`,
    ...topIssuesTableRows,
    ``,
    `## 5. Code Fixes Applied by Tirion`,
    ``,
    ...fixDetailsSection,
    ``,
    `## 6. Overnight Runner & Omega Workflows`,
    ``,
    `- **Tirion Runs Recorded:** ${projectTirionRuns.length} (Applied Diffs: ${appliedFixes.length}, No-Change Attempts: ${skippedFixes.length}, Failed: ${tirionFailed})`,
    `- **Omega Durable Workflows:** ${projectWorkflows.length} (Completed: ${omegaCompleted})`,
    ...(overnightState
      ? [
          `- **Overnight Run ID:** \`${overnightState.runId}\` (status: \`${overnightState.status}\`, mode: \`${overnightState.mode}\`)`,
          `- **Completed Cycles:** ${overnightState.completedCycles} · **Failed Cycles:** ${overnightState.failedCycles} · **Crash Recoveries:** ${overnightState.recoveries}`,
        ]
      : [`- **Overnight Run:** Not recorded yet.`]),
    ``,
    `## 7. Automated Verification`,
    ``,
    projectVerification
      ? [
          `- **Overall:** ${projectVerification.passed ? "PASSED" : "NOT PASSED"}`,
          `- **API Build:** ${projectVerification.apiBuild.passed ? "PASS" : "FAIL"} (${formatDuration(projectVerification.apiBuild.durationMs)})`,
          `- **Web Build:** ${projectVerification.webBuild.passed ? "PASS" : "FAIL"} (${formatDuration(projectVerification.webBuild.durationMs)})`,
          `- **Quality Gate Before → After:** ${projectVerification.before.qualityGateStatus} → ${projectVerification.after.qualityGateStatus}`,
          `- **Verified Resolved Issues:** ${projectVerification.resolvedIssueKeys.length} · **New Issues:** ${projectVerification.newIssueKeys.length}`,
        ].join("\n")
      : `- No automated verification run recorded yet for \`${analysis.projectKey}\`. Run \`POST /api/verification/run\`.`,
    ``,
    `---`,
    `*Generated strictly from real NightForge execution logs, live SonarQube analysis, and verified Git diffs. No fabricated or unrelated results.*`,
  ].join("\n");

  const report: MorningReport = {
    reportId,
    projectKey: analysis.projectKey,
    generatedAt,
    reportMarkdownPath,
    reportJsonPath,
    readinessLabel: readiness.label,
    readinessReason: readiness.reason,
    qualityGateStatus: analysis.qualityGate.status,
    qualityGateExplanation,
    totalIssues: analysis.totalIssues,
    bugs: analysis.measures.bugs,
    vulnerabilities: analysis.measures.vulnerabilities,
    codeSmells: analysis.measures.codeSmells,
    securityHotspots: analysis.measures.securityHotspots,
    coverage: analysis.measures.coverage,
    duplications: analysis.measures.duplications,
    linesOfCode: analysis.measures.linesOfCode,
    technicalDebtMinutes: analysis.measures.technicalDebtMinutes ?? summary.totalEffortMinutes,
    p0Count: summary.p0,
    p1Count: summary.p1,
    p2Count: summary.p2,
    p3Count: summary.p3,
    autoFixEligibleCount: summary.autoFixEligibleCount,
    riskyCount: summary.riskyCount,
    approvedIssuesCount: approvedIssues.length,
    approvedIssues,
    topHotspotFiles,
    recommendedActions,
    tirionRunsTotal: projectTirionRuns.length,
    tirionRunsFailed: tirionFailed,
    tirionRunsAwaitingVerification: tirionAwaiting,
    omegaWorkflowsTotal: projectWorkflows.length,
    omegaWorkflowsCompleted: omegaCompleted,
    verificationPassed: projectVerification ? projectVerification.passed : null,
    verifiedFixedCount,
    fixedFixes: fixedRunsWithDiffs.map(
      ({ run, diff, noChangesApplied, mismatchReason }) => ({
        runId: run.runId,
        issueKey: run.issueKey,
        file: run.file,
        line: run.line,
        rule: run.rule,
        branchName: run.branchName,
        attemptNumber: run.attemptNumber,
        maxAttempts: run.maxAttempts,
        status: run.status,
        explanation: run.summary,
        diff,
        noChangesApplied,
        mismatchReason,
      })
    ),
    markdown,
  };

  await Promise.all([
    writeFile(reportMarkdownPath, markdown, "utf8"),
    writeFile(reportJsonPath, JSON.stringify(report, null, 2), "utf8"),
    writeFile(LATEST_REPORT_FILE, JSON.stringify(report, null, 2), "utf8"),
  ]);

  return report;
}
