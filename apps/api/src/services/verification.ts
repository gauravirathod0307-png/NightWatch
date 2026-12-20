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

async function getGitDiffForBranch(branchName: string): Promise<string | null> {
  if (!branchName || branchName === "main" || branchName === "master") {
    return null;
  }
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["diff", "--no-color", `main...${branchName}`, "--"],
      { cwd: PROJECT_ROOT, timeout: 10000, maxBuffer: 512 * 1024 }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return null;
    return trimmed.length > 1800
      ? `${trimmed.slice(0, 1800)}\n... (diff truncated)`
      : trimmed;
  } catch {
    return null;
  }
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

export interface MorningReport {
  reportId: string;
  projectKey: string;
  generatedAt: string;
  reportMarkdownPath: string;
  reportJsonPath: string;
  qualityGateStatus: string;
  totalIssues: number | null;
  bugs: number | null;
  vulnerabilities: number | null;
  codeSmells: number | null;
  riskyCount: number;
  tirionRunsTotal: number;
  tirionRunsFailed: number;
  tirionRunsAwaitingVerification: number;
  omegaWorkflowsTotal: number;
  omegaWorkflowsCompleted: number;
  verificationPassed: boolean | null;
  verifiedFixedCount: number;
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

  const verifiedFixedCount =
    verification && verification.projectKey === analysis.projectKey
      ? verification.resolvedIssueKeys.length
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

  const topIssuesLines =
    queue.length === 0
      ? ["- No unresolved issues reported by SonarQube."]
      : queue.slice(0, 10).map(
          (i, idx) =>
            `${idx + 1}. **[${i.priorityLevel} · ${i.priorityScore}]** \`${i.file}${
              i.line ? `:${i.line}` : ""
            }\` — ${i.message} (${i.type}, ${i.severity}${
              i.requiresHumanApproval ? ", **HUMAN APPROVAL REQUIRED**" : ""
            })`
        );

  // Gather real git diffs for every Tirion fix branch (never fabricated).
  const fixedRunsWithDiffs = await Promise.all(
    projectTirionRuns
      .filter((r) => r.status === "awaiting_verification" || r.exitCode === 0)
      .slice(0, 10)
      .map(async (run) => {
        const diff = await getGitDiffForBranch(run.branchName);
        return { run, diff };
      })
  );

  const plainEnglishSummary = [
    analysis.analyzed
      ? `Good morning! NightWatch checked **${analysis.projectKey}** on SonarQube. Right now the Quality Gate is **${analysis.qualityGate.status}** with **${analysis.totalIssues ?? 0}** open issues (**${analysis.measures.bugs ?? 0}** bugs, **${analysis.measures.vulnerabilities ?? 0}** security vulnerabilities, and **${analysis.measures.codeSmells ?? 0}** code smells).`
      : `Good morning! NightWatch checked **${analysis.projectKey}**, and it is waiting for its first SonarQube code scan.`,
    projectTirionRuns.length > 0
      ? `Your coding agent (**Tirion**) made **${projectTirionRuns.length}** fix attempt(s) on isolated Git branches (never touching \`main\` directly). **${tirionAwaiting}** completed cleanly and are waiting for your review/merge, and **${tirionFailed}** failed and were safely logged.`
      : `Tirion has not run any fix attempts for this repository yet.`,
    overnightState
      ? `During the latest overnight run (\`${overnightState.runId}\`), NightWatch completed **${overnightState.completedCycles}** cycle(s), recorded **${overnightState.failedCycles}** failed cycle(s), and recovered from interruptions **${overnightState.recoveries}** time(s).`
      : `No unattended overnight runner log was found yet.`,
    verification && verification.projectKey === analysis.projectKey
      ? `The latest automated build check reported: **API Build ${verification.apiBuild.passed ? "PASSED" : "FAILED"}**, **Web Build ${verification.webBuild.passed ? "PASSED" : "FAILED"}**, and Quality Gate **${verification.before.qualityGateStatus} → ${verification.after.qualityGateStatus}**.`
      : `No automated build verification run has been executed yet.`,
  ].join("\n\n");

  const fixDetailsSection =
    fixedRunsWithDiffs.length === 0
      ? [
          `- No completed Tirion fixes with committed changes yet.`,
          `  Once Tirion fixes a bug on an isolated branch, the exact explanation and \`git diff\` code will appear here automatically.`,
        ]
      : fixedRunsWithDiffs.flatMap(({ run, diff }, idx) => [
          `### ${idx + 1}. \`${run.file}${run.line ? `:${run.line}` : ""}\` (${run.rule})`,
          `- **Branch:** \`${run.branchName}\` (Attempt ${run.attemptNumber}/${run.maxAttempts})`,
          `- **Status:** \`${run.status}\``,
          `- **What NightWatch changed (in simple words):** ${run.summary}`,
          ...(diff
            ? [
                `- **Actual Code Diff (\`main...${run.branchName}\`):**`,
                `\`\`\`diff`,
                diff,
                `\`\`\``,
              ]
            : [
                `- **Code Diff:** No committed diff found between \`main\` and \`${run.branchName}\` yet.`,
              ]),
          ``,
        ]);

  const markdown = [
    `# NightWatch Morning Engineering Report`,
    ``,
    `- **Report ID:** \`${reportId}\``,
    `- **Generated:** ${generatedAt}`,
    `- **Project Key:** \`${analysis.projectKey}\``,
    `- **SonarQube Host:** ${analysis.hostUrl}`,
    ``,
    `## Plain-English Overnight Summary`,
    ``,
    plainEnglishSummary,
    ``,
    `## 1. Code Fixes Applied by Tirion (With Real Code Diffs)`,
    ``,
    ...fixDetailsSection,
    ``,
    `## 2. Quality Gate & Code Health`,
    ``,
    `- **Analyzed:** ${analysis.analyzed ? "Yes" : "No (awaiting first scan)"}`,
    `- **Quality Gate:** **${analysis.qualityGate.status}**`,
    `- **Total Unresolved Issues:** ${analysis.totalIssues ?? "N/A"}`,
    `- **Bugs:** ${analysis.measures.bugs ?? "N/A"}`,
    `- **Vulnerabilities:** ${analysis.measures.vulnerabilities ?? "N/A"}`,
    `- **Code Smells:** ${analysis.measures.codeSmells ?? "N/A"}`,
    `- **Security Hotspots:** ${analysis.measures.securityHotspots ?? "N/A"}`,
    `- **Coverage:** ${
      analysis.measures.coverage !== null
        ? `${analysis.measures.coverage}%`
        : "N/A"
    }`,
    `- **Duplications:** ${
      analysis.measures.duplications !== null
        ? `${analysis.measures.duplications}%`
        : "N/A"
    }`,
    ``,
    `## 3. Prioritized Issue Queue`,
    ``,
    `- **Total Ranked:** ${summary.total} (P0: ${summary.p0}, P1: ${summary.p1}, P2: ${summary.p2}, P3: ${summary.p3})`,
    `- **Human Approval Required:** ${summary.riskyCount}`,
    `- **Auto-Fix Eligible:** ${summary.autoFixEligibleCount}`,
    `- **Estimated Total Effort:** ${summary.totalEffortMinutes} min`,
    ``,
    ...topIssuesLines,
    ``,
    `## 4. Overnight Runner & Omega Workflows`,
    ``,
    `- **Tirion Runs Recorded:** ${projectTirionRuns.length} (Awaiting Verification: ${tirionAwaiting}, Failed: ${tirionFailed})`,
    `- **Omega Durable Workflows:** ${projectWorkflows.length} (Completed: ${omegaCompleted})`,
    ...(overnightState
      ? [
          `- **Overnight Run ID:** \`${overnightState.runId}\` (status: \`${overnightState.status}\`, mode: \`${overnightState.mode}\`)`,
          `- **Completed Cycles:** ${overnightState.completedCycles} · **Failed Cycles:** ${overnightState.failedCycles} · **Crash Recoveries:** ${overnightState.recoveries}`,
        ]
      : [`- **Overnight Run:** Not recorded yet.`]),
    ``,
    `## 5. Automated Verification`,
    ``,
    verification && verification.projectKey === analysis.projectKey
      ? [
          `- **Overall:** ${verification.passed ? "PASSED" : "NOT PASSED"}`,
          `- **API Build:** ${verification.apiBuild.passed ? "PASS" : "FAIL"} (${verification.apiBuild.durationMs} ms)`,
          `- **Web Build:** ${verification.webBuild.passed ? "PASS" : "FAIL"} (${verification.webBuild.durationMs} ms)`,
          `- **Quality Gate Before → After:** ${verification.before.qualityGateStatus} → ${verification.after.qualityGateStatus}`,
          `- **Verified Resolved Issues:** ${verification.resolvedIssueKeys.length}`,
          `- **New Issues:** ${verification.newIssueKeys.length}`,
        ].join("\n")
      : `- No automated verification run recorded yet for \`${analysis.projectKey}\`. Run \`POST /api/verification/run\`.`,
    ``,
    `---`,
    `*Generated strictly from real NightWatch execution logs, live SonarQube analysis, and actual Git diffs. No fabricated results.*`,
  ].join("\n");

  const report: MorningReport = {
    reportId,
    projectKey: analysis.projectKey,
    generatedAt,
    reportMarkdownPath,
    reportJsonPath,
    qualityGateStatus: analysis.qualityGate.status,
    totalIssues: analysis.totalIssues,
    bugs: analysis.measures.bugs,
    vulnerabilities: analysis.measures.vulnerabilities,
    codeSmells: analysis.measures.codeSmells,
    riskyCount: summary.riskyCount,
    tirionRunsTotal: projectTirionRuns.length,
    tirionRunsFailed: tirionFailed,
    tirionRunsAwaitingVerification: tirionAwaiting,
    omegaWorkflowsTotal: projectWorkflows.length,
    omegaWorkflowsCompleted: omegaCompleted,
    verificationPassed:
      verification && verification.projectKey === analysis.projectKey
        ? verification.passed
        : null,
    verifiedFixedCount,
    markdown,
  };

  await Promise.all([
    writeFile(reportMarkdownPath, markdown, "utf8"),
    writeFile(reportJsonPath, JSON.stringify(report, null, 2), "utf8"),
    writeFile(LATEST_REPORT_FILE, JSON.stringify(report, null, 2), "utf8"),
  ]);

  return report;
}
