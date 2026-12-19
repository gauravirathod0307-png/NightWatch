export interface SonarQubeConfig {
  hostUrl: string;
  token: string;
  organization: string | null;
  defaultProjectKey: string | null;
}

export interface SonarQubeConfigStatus {
  configured: boolean;
  hostUrl: string;
  organization: string | null;
  defaultProjectKey: string | null;
  missingVariables: string[];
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

export interface SonarQubeAnalysis {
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

export function getSonarQubeConfigStatus(): SonarQubeConfigStatus {
  const hostUrl = (process.env.SONAR_HOST_URL?.trim() || "https://sonarcloud.io").replace(
    /\/+$/,
    ""
  );
  const token = process.env.SONAR_TOKEN?.trim() || "";
  const organization = process.env.SONAR_ORGANIZATION?.trim() || null;
  const defaultProjectKey = process.env.SONAR_PROJECT_KEY?.trim() || null;

  const missingVariables: string[] = [];
  if (!token) missingVariables.push("SONAR_TOKEN");
  if (!process.env.SONAR_HOST_URL?.trim()) {
    missingVariables.push("SONAR_HOST_URL");
  }

  return {
    configured: Boolean(token),
    hostUrl,
    organization,
    defaultProjectKey,
    missingVariables,
  };
}

function getRequiredConfig(): SonarQubeConfig {
  const status = getSonarQubeConfigStatus();
  const token = process.env.SONAR_TOKEN?.trim() || "";

  if (!token) {
    throw new Error(
      "SonarQube token is not configured. Add SONAR_TOKEN to your root .env file."
    );
  }

  return {
    hostUrl: status.hostUrl,
    token,
    organization: status.organization,
    defaultProjectKey: status.defaultProjectKey,
  };
}

function createAuthHeaders(token: string): Record<string, string> {
  // SonarCloud & SonarQube Web API use HTTP Basic auth with token as username and empty password.
  const encoded = Buffer.from(`${token}:`).toString("base64");
  return {
    Accept: "application/json",
    Authorization: `Basic ${encoded}`,
  };
}

async function sonarGet<T>(url: URL, token: string): Promise<T> {
  const response = await fetch(url, {
    headers: createAuthHeaders(token),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error(
        "SonarQube authentication failed. Check SONAR_TOKEN in your root .env file."
      );
    }

    if (response.status === 403) {
      throw new Error(
        "SonarQube denied access. Check token permissions or SONAR_ORGANIZATION."
      );
    }

    if (response.status === 404) {
      throw new Error(
        "SonarQube project not found. Confirm SONAR_PROJECT_KEY exists and has been analyzed."
      );
    }

    throw new Error(`SonarQube API request failed (${response.status}).`);
  }

  return (await response.json()) as T;
}

export async function createSonarQubeProject(params: {
  projectKey: string;
  name: string;
  visibility?: "public" | "private";
}): Promise<{
  projectKey: string;
  name: string;
  organization: string | null;
  alreadyExists: boolean;
  message: string;
}> {
  const config = getRequiredConfig();
  const projectKey = params.projectKey.trim();
  const name = params.name.trim();

  if (!projectKey || !name) {
    throw new Error("Both projectKey and name are required.");
  }

  const url = new URL(`${config.hostUrl}/api/projects/create`);
  const body = new URLSearchParams();
  body.set("project", projectKey);
  body.set("name", name);
  if (config.organization) {
    body.set("organization", config.organization);
  }
  if (params.visibility) {
    body.set("visibility", params.visibility);
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      ...createAuthHeaders(config.token),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    signal: AbortSignal.timeout(15000),
  });

  if (response.ok) {
    return {
      projectKey,
      name,
      organization: config.organization,
      alreadyExists: false,
      message:
        "Project created in SonarQube. Run a SonarQube scan to populate bugs, vulnerabilities, and Quality Gate results.",
    };
  }

  let errorDetail = `SonarQube project creation failed (${response.status}).`;
  try {
    const errorJson = (await response.json()) as {
      errors?: Array<{ msg?: string }>;
    };
    const msg = errorJson.errors?.[0]?.msg;
    if (msg) {
      errorDetail = msg;
      if (msg.toLowerCase().includes("already exists")) {
        return {
          projectKey,
          name,
          organization: config.organization,
          alreadyExists: true,
          message:
            "This project already exists in SonarQube. Run a scan to populate analysis results.",
        };
      }
    }
  } catch {
    // Non-JSON response; keep default message.
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error(
      `SonarQube denied project creation. Check that your token has 'Create Projects' permission. (${errorDetail})`
    );
  }

  throw new Error(errorDetail);
}

export async function verifySonarQubeConnection(): Promise<{
  connected: boolean;
  validToken: boolean;
  hostUrl: string;
  organization: string | null;
  defaultProjectKey: string | null;
  message: string;
}> {
  const status = getSonarQubeConfigStatus();

  if (!status.configured) {
    return {
      connected: false,
      validToken: false,
      hostUrl: status.hostUrl,
      organization: status.organization,
      defaultProjectKey: status.defaultProjectKey,
      message: `SonarQube is not configured. Missing: ${status.missingVariables.join(", ")}.`,
    };
  }

  const config = getRequiredConfig();
  const url = new URL(`${config.hostUrl}/api/authentication/validate`);

  const data = await sonarGet<{ valid: boolean }>(url, config.token);

  return {
    connected: Boolean(data.valid),
    validToken: Boolean(data.valid),
    hostUrl: config.hostUrl,
    organization: config.organization,
    defaultProjectKey: config.defaultProjectKey,
    message: data.valid
      ? "Connected to SonarQube successfully."
      : "SonarQube token was rejected. Generate a new token and update .env.",
  };
}

interface RawQualityGateResponse {
  projectStatus?: {
    status?: string;
    conditions?: Array<{
      metricKey: string;
      status: string;
      actualValue?: string;
      errorThreshold?: string;
      comparator?: string;
    }>;
  };
}

interface RawMeasuresResponse {
  component?: {
    measures?: Array<{
      metric: string;
      value?: string;
    }>;
  };
}

interface RawIssuesResponse {
  total?: number;
  issues?: Array<{
    key: string;
    rule: string;
    severity?: string;
    type?: string;
    component: string;
    line?: number;
    message: string;
    effort?: string;
    debt?: string;
    status?: string;
  }>;
}

function parseNumber(value: string | undefined): number | null {
  if (value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractFilePath(component: string): string {
  const colonIndex = component.indexOf(":");
  return colonIndex >= 0 ? component.slice(colonIndex + 1) : component;
}

export async function fetchSonarQubeAnalysis(
  projectKeyOverride?: string
): Promise<SonarQubeAnalysis> {
  const config = getRequiredConfig();
  const projectKey = projectKeyOverride?.trim() || config.defaultProjectKey;

  if (!projectKey) {
    throw new Error(
      "No SonarQube project key provided. Set SONAR_PROJECT_KEY in your root .env file or pass ?projectKey=..."
    );
  }

  const qualityGateUrl = new URL(
    `${config.hostUrl}/api/qualitygates/project_status`
  );
  qualityGateUrl.searchParams.set("projectKey", projectKey);

  const measuresUrl = new URL(`${config.hostUrl}/api/measures/component`);
  measuresUrl.searchParams.set("component", projectKey);
  measuresUrl.searchParams.set(
    "metricKeys",
    [
      "bugs",
      "vulnerabilities",
      "code_smells",
      "security_hotspots",
      "sqale_index",
      "coverage",
      "duplicated_lines_density",
      "ncloc",
    ].join(",")
  );

  const issuesUrl = new URL(`${config.hostUrl}/api/issues/search`);
  issuesUrl.searchParams.set("componentKeys", projectKey);
  issuesUrl.searchParams.set("resolved", "false");
  issuesUrl.searchParams.set("ps", "100");
  issuesUrl.searchParams.set("s", "SEVERITY");
  issuesUrl.searchParams.set("asc", "false");
  if (config.organization) {
    issuesUrl.searchParams.set("organization", config.organization);
  }

  const [qualityGateData, measuresData, issuesData] = await Promise.all([
    sonarGet<RawQualityGateResponse>(qualityGateUrl, config.token),
    sonarGet<RawMeasuresResponse>(measuresUrl, config.token),
    sonarGet<RawIssuesResponse>(issuesUrl, config.token),
  ]);

  const measureMap = new Map<string, string | undefined>();
  for (const measure of measuresData.component?.measures ?? []) {
    measureMap.set(measure.metric, measure.value);
  }

  const issues: SonarQubeIssue[] = (issuesData.issues ?? []).map((issue) => ({
    key: issue.key,
    rule: issue.rule,
    severity: issue.severity ?? "INFO",
    type: issue.type ?? "CODE_SMELL",
    component: issue.component,
    file: extractFilePath(issue.component),
    line: issue.line ?? null,
    message: issue.message,
    effort: issue.effort ?? null,
    debt: issue.debt ?? null,
    status: issue.status ?? "OPEN",
  }));

  const linesOfCode = parseNumber(measureMap.get("ncloc"));
  const qualityGateStatus = qualityGateData.projectStatus?.status ?? "NONE";
  const hasAnyMeasure = measuresData.component?.measures?.length
    ? measuresData.component.measures.length > 0
    : false;
  const analyzed =
    hasAnyMeasure ||
    linesOfCode !== null ||
    qualityGateStatus !== "NONE" ||
    issues.length > 0;

  return {
    projectKey,
    hostUrl: config.hostUrl,
    organization: config.organization,
    analyzed,
    message: analyzed
      ? "Live SonarQube analysis loaded."
      : "Project exists in SonarQube, but no code scan has been run yet. Run a SonarQube scan to detect real bugs, vulnerabilities, and code smells.",
    qualityGate: {
      status: qualityGateStatus,
      conditions: (qualityGateData.projectStatus?.conditions ?? []).map(
        (condition) => ({
          metricKey: condition.metricKey,
          status: condition.status,
          actualValue: condition.actualValue ?? null,
          errorThreshold: condition.errorThreshold ?? null,
          comparator: condition.comparator ?? null,
        })
      ),
    },
    measures: {
      bugs: analyzed ? (parseNumber(measureMap.get("bugs")) ?? 0) : null,
      vulnerabilities: analyzed
        ? (parseNumber(measureMap.get("vulnerabilities")) ?? 0)
        : null,
      codeSmells: analyzed
        ? (parseNumber(measureMap.get("code_smells")) ?? 0)
        : null,
      securityHotspots: analyzed
        ? (parseNumber(measureMap.get("security_hotspots")) ?? 0)
        : null,
      technicalDebtMinutes: analyzed
        ? (parseNumber(measureMap.get("sqale_index")) ?? 0)
        : null,
      coverage: parseNumber(measureMap.get("coverage")),
      duplications: parseNumber(measureMap.get("duplicated_lines_density")),
      linesOfCode,
    },
    totalIssues: analyzed ? (issuesData.total ?? issues.length) : null,
    issues,
    fetchedAt: new Date().toISOString(),
  };
}
