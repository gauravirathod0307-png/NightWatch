const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL?.trim() || "http://localhost:3000"
).replace(/\/+$/, "");

export interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
}

export interface SystemResponse {
  name: string;
  version: string;
  environment: string;
  status: string;
  uptimeSeconds: number;
  nodeVersion: string;
  integrations: {
    github: string;
    sonarQube: string;
    tirion: string;
    omega: string;
    database: string;
  };
  timestamp: string;
}

export interface Repository {
  id: number;
  name: string;
  fullName: string;
  description: string | null;
  visibility: "public" | "private";
  url: string;
  language: string | null;
  updatedAt: string;
  defaultBranch: string;
  stars: number;
  forks: number;
  owner: string;
}

export interface RepositoryResponse {
  total: number;
  repositories: Repository[];
  message: string;
}

export interface RepositoryLookupResponse {
  repository: Repository;
  message: string;
}

export interface SonarQubeStatusResponse {
  connected: boolean;
  validToken: boolean;
  hostUrl: string;
  organization: string | null;
  defaultProjectKey: string | null;
  message: string;
}

export interface SonarQubeQualityCondition {
  metricKey: string;
  status: string;
  actualValue: string | null;
  errorThreshold: string | null;
  comparator: string | null;
}

export interface SonarQubeIssue {
  key: string;
  rule: string;
  severity: string;
  type: string;
  component: string;
  file: string;
  line: number | null;
  message: string;
  effort: string | null;
  debt: string | null;
  status: string;
}

export interface SonarQubeMeasures {
  bugs: number | null;
  vulnerabilities: number | null;
  codeSmells: number | null;
  securityHotspots: number | null;
  technicalDebtMinutes: number | null;
  coverage: number | null;
  duplications: number | null;
  linesOfCode: number | null;
}

export interface SonarQubeAnalysisResponse {
  projectKey: string;
  hostUrl: string;
  organization: string | null;
  analyzed: boolean;
  message: string;
  qualityGate: {
    status: string;
    conditions: SonarQubeQualityCondition[];
  };
  measures: SonarQubeMeasures;
  totalIssues: number | null;
  issues: SonarQubeIssue[];
  fetchedAt: string;
}

export interface CreateSonarQubeProjectResponse {
  projectKey: string;
  name: string;
  organization: string | null;
  alreadyExists: boolean;
  message: string;
}

export type PriorityLevel = "P0" | "P1" | "P2" | "P3";

export type TrackedIssueStatus =
  | "pending"
  | "awaiting_approval"
  | "approved"
  | "in_progress"
  | "skipped"
  | "failed";

export interface PrioritizedIssue extends SonarQubeIssue {
  priorityScore: number;
  priorityLevel: PriorityLevel;
  effortMinutes: number | null;
  risky: boolean;
  requiresHumanApproval: boolean;
  autoFixAllowed: boolean;
  riskReasons: string[];
  trackedStatus: TrackedIssueStatus;
  rationale: string;
  scoreBreakdown: {
    severity: number;
    type: number;
    quickWin: number;
  };
}

export interface PriorityQueueSummary {
  total: number;
  p0: number;
  p1: number;
  p2: number;
  p3: number;
  riskyCount: number;
  autoFixEligibleCount: number;
  totalEffortMinutes: number;
}

export interface PriorityQueueResponse {
  projectKey: string;
  analyzed: boolean;
  message: string;
  qualityGateStatus: string;
  summary: PriorityQueueSummary;
  queue: PrioritizedIssue[];
  fetchedAt: string;
}

export interface TirionStatusResponse {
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

export interface TirionRunsResponse {
  total: number;
  runs: TirionRunRecord[];
}

export interface OmegaStatusResponse {
  available: boolean;
  coreVersion: string | null;
  memoryVersion: string | null;
  sdkVersion: string | null;
  workflowsCount: number;
  storageFile: string;
  message: string;
}

export interface OmegaWorkflowStep {
  id: string;
  label: string;
  status: "pending" | "running" | "completed" | "failed" | "skipped";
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
  mode: "plan" | "execute";
  status: "pending" | "running" | "completed" | "interrupted" | "failed";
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

export interface OmegaWorkflowsResponse {
  total: number;
  workflows: OmegaWorkflow[];
}

async function apiRequest<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init);
  } catch {
    throw new Error(
      `Cannot reach the NightForge API at ${API_BASE_URL}. Check that the API is running and that VITE_API_BASE_URL points to an address reachable by this browser.`
    );
  }

  if (!response.ok) {
    let message = `API request failed (${response.status})`;
    try {
      const errorBody = (await response.json()) as { message?: unknown };
      if (typeof errorBody.message === "string" && errorBody.message.trim()) {
        message = errorBody.message;
      }
    } catch {
      // Response body was not JSON; keep default status message.
    }
    throw new Error(message);
  }

  return response.json() as Promise<T>;
}

export const checkApiHealth = () =>
  apiRequest<HealthResponse>("/health");

export const getSystemInfo = () =>
  apiRequest<SystemResponse>("/api/system");

export const getRepositories = () =>
  apiRequest<RepositoryResponse>("/api/repositories");

export const lookupRepositoryByUrl = (url: string) =>
  apiRequest<RepositoryLookupResponse>(
    `/api/repositories/lookup?url=${encodeURIComponent(url.trim())}`
  );

export const getSonarQubeStatus = () =>
  apiRequest<SonarQubeStatusResponse>("/api/sonarqube/status");

export const getSonarQubeAnalysis = (projectKey?: string) => {
  const query = projectKey?.trim()
    ? `?projectKey=${encodeURIComponent(projectKey.trim())}`
    : "";
  return apiRequest<SonarQubeAnalysisResponse>(
    `/api/sonarqube/analysis${query}`
  );
};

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

export const scanRepositoryWithSonarQube = (payload: {
  repoUrl: string;
  projectKey: string;
  name: string;
  visibility?: "public" | "private";
  async?: boolean;
}) =>
  apiRequest<SonarScanRecord>("/api/sonarqube/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const getSonarScanStatus = (projectKey: string) =>
  apiRequest<{ scan: SonarScanRecord | null }>(
    `/api/sonarqube/scan/status?projectKey=${encodeURIComponent(projectKey.trim())}`
  );

export const getSonarScans = () =>
  apiRequest<{ total: number; scans: SonarScanRecord[] }>(
    "/api/sonarqube/scans"
  );

export const createSonarQubeProject = (payload: {
  projectKey: string;
  name: string;
  visibility?: "public" | "private";
}) =>
  apiRequest<CreateSonarQubeProjectResponse>("/api/sonarqube/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const getPriorityQueue = (projectKey?: string) => {
  const query = projectKey?.trim()
    ? `?projectKey=${encodeURIComponent(projectKey.trim())}`
    : "";
  return apiRequest<PriorityQueueResponse>(
    `/api/prioritization/queue${query}`
  );
};

export const updateIssueStatus = (
  issueKey: string,
  status: TrackedIssueStatus
) =>
  apiRequest<{
    issueKey: string;
    status: TrackedIssueStatus;
    merge?: {
      merged: boolean;
      branchName: string | null;
      message: string;
    };
    message: string;
  }>(
    `/api/prioritization/issues/${encodeURIComponent(issueKey)}/status`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }
  );

export const getTirionStatus = () =>
  apiRequest<TirionStatusResponse>("/api/tirion/status");

export const getTirionRuns = () =>
  apiRequest<TirionRunsResponse>("/api/tirion/runs");

export const runTirionFix = (payload: {
  projectKey: string;
  issueKey: string;
}) =>
  apiRequest<TirionRunRecord>("/api/tirion/fix", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const getOmegaStatus = () =>
  apiRequest<OmegaStatusResponse>("/api/omega/status");

export const getOmegaWorkflows = () =>
  apiRequest<OmegaWorkflowsResponse>("/api/omega/workflows");

export const startOmegaWorkflow = (payload: {
  projectKey: string;
  mode?: "plan" | "execute";
  idempotencyKey?: string;
}) =>
  apiRequest<{ workflow: OmegaWorkflow; deduplicated: boolean }>(
    "/api/omega/workflows/start",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );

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
  fixedFixes?: MorningReportFixItem[];
  markdown: string;
}

export interface CompanionAskResponse {
  answer: string;
  source: "tirion";
  model: string | null;
  answeredAt: string;
}

export const askCompanion = (question: string, context?: string) =>
  apiRequest<CompanionAskResponse>("/api/companion/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, context }),
  });

export const getLatestVerification = () =>
  apiRequest<{ verification: VerificationResult | null }>(
    "/api/verification/latest"
  );

export const runVerification = (projectKey?: string) =>
  apiRequest<VerificationResult>("/api/verification/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(projectKey ? { projectKey } : {}),
  });

export const getLatestMorningReport = () =>
  apiRequest<{ report: MorningReport | null }>("/api/reports/latest");

export const generateMorningReport = (projectKey?: string) =>
  apiRequest<MorningReport>("/api/reports/morning", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(projectKey ? { projectKey } : {}),
  });

export const resumeOmegaWorkflow = (workflowId: string) =>
  apiRequest<OmegaWorkflow>(
    `/api/omega/workflows/${encodeURIComponent(workflowId)}/resume`,
    { method: "POST" }
  );
