import Fastify from "fastify";
import cors from "@fastify/cors";
import dotenv from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createSonarQubeProject,
  fetchSonarQubeAnalysis,
  getSonarQubeConfigStatus,
  verifySonarQubeConnection,
} from "./services/sonarqube.js";
import {
  prioritizeIssues,
  setTrackedIssueStatus,
} from "./services/prioritization.js";
import {
  askTirionCompanion,
  getTirionRuns,
  getTirionStatus,
  mergeApprovedIssueBranch,
  runTirionFixForIssue,
} from "./services/tirion.js";
import {
  getOmegaStatus,
  getOmegaWorkflows,
  resumeOmegaWorkflow,
  startOmegaWorkflow,
} from "./services/omega.js";
import { getDatabaseStatus } from "./services/database.js";
import {
  generateMorningReport,
  getLatestMorningReport,
  getLatestVerification,
  runAutomatedVerification,
} from "./services/verification.js";
import {
  getSonarScans,
  getSonarScanStatus,
  scanGitHubRepositoryWithSonarQube,
  startGitHubRepositoryScan,
} from "./services/scanner.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(currentDirectory, "../../../.env");
const envResult = dotenv.config({ path: envPath });

if (envResult.error) {
  console.error("NightWatch could not load the root .env file.");
} else {
  console.log("NightWatch environment configuration loaded.");
}

const app = Fastify({
  logger: {
    name: "NightWatch API",
  },
});

interface GitHubRepository {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  private: boolean;
  html_url: string;
  language: string | null;
  updated_at: string;
  default_branch: string;
  stargazers_count: number;
  forks_count: number;
  owner: {
    login: string;
  };
}

function mapGitHubRepository(repo: GitHubRepository) {
  return {
    id: repo.id,
    name: repo.name,
    fullName: repo.full_name,
    description: repo.description,
    visibility: repo.private ? "private" : "public",
    url: repo.html_url,
    language: repo.language,
    updatedAt: repo.updated_at,
    defaultBranch: repo.default_branch,
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    owner: repo.owner.login,
  };
}

function parseGitHubRepoUrl(
  rawInput: string
): { owner: string; repo: string } | null {
  const input = rawInput.trim();
  if (!input) return null;

  const shorthandMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
    input
  );
  if (shorthandMatch) {
    return { owner: shorthandMatch[1], repo: shorthandMatch[2] };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input);
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    return null;
  }

  const host = parsedUrl.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") {
    return null;
  }

  const segments = parsedUrl.pathname
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean);

  if (segments.length < 2) {
    return null;
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, "");

  if (!owner || !repo) {
    return null;
  }

  return { owner, repo };
}

async function getGitHubRepositoryByOwnerAndName(
  owner: string,
  repo: string
): Promise<GitHubRepository> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const url = `https://api.github.com/repos/${encodeURIComponent(
    owner
  )}/${encodeURIComponent(repo)}`;

  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error(
        "Repository not found on GitHub, or it is private and requires access."
      );
    }

    if (response.status === 403) {
      throw new Error(
        "GitHub API rate limit reached or access denied. Try again shortly."
      );
    }

    if (response.status === 401) {
      throw new Error(
        "GitHub authentication failed. Check server configuration."
      );
    }

    throw new Error(`GitHub API request failed (${response.status}).`);
  }

  return (await response.json()) as GitHubRepository;
}

async function getGitHubRepositories(): Promise<GitHubRepository[]> {
  const token = process.env.GITHUB_TOKEN?.trim();

  if (!token) {
    throw new Error(
      "GitHub token is not configured. Check your root .env file."
    );
  }

  const repositories: GitHubRepository[] = [];

  for (let page = 1; page <= 10; page++) {
    const url = new URL("https://api.github.com/user/repos");

    url.searchParams.set("visibility", "all");
    url.searchParams.set(
      "affiliation",
      "owner,collaborator,organization_member"
    );
    url.searchParams.set("per_page", "100");
    url.searchParams.set("page", String(page));
    url.searchParams.set("sort", "updated");
    url.searchParams.set("direction", "desc");

    const response = await fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      if (response.status === 401) {
        throw new Error("GitHub authentication failed. Check your token.");
      }

      if (response.status === 403) {
        throw new Error(
          "GitHub denied the request. Check token permissions or API rate limits."
        );
      }

      throw new Error(`GitHub API request failed (${response.status}).`);
    }

    const pageData = (await response.json()) as GitHubRepository[];
    repositories.push(...pageData);

    if (pageData.length < 100) {
      break;
    }
  }

  return repositories;
}

async function startServer() {
  const configuredCorsOrigins = process.env.API_CORS_ORIGINS
    ?.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  await app.register(cors, {
    origin: configuredCorsOrigins?.length
      ? configuredCorsOrigins
      : ["http://localhost:5173", "http://127.0.0.1:5173"],
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });

  app.get("/", async () => {
    return {
      name: "NightWatch API",
      message: "Welcome to NightWatch. Your API is running!",
      status: "operational",
      endpoints: {
        health: "/health",
        system: "/api/system",
        repositories: "/api/repositories",
        repositoryLookup:
          "/api/repositories/lookup?url=https://github.com/owner/repo",
        sonarQubeStatus: "/api/sonarqube/status",
        sonarQubeAnalysis: "/api/sonarqube/analysis?projectKey=your_project_key",
        priorityQueue: "/api/prioritization/queue?projectKey=your_project_key",
        tirionStatus: "/api/tirion/status",
        tirionRuns: "/api/tirion/runs",
        tirionFix: "POST /api/tirion/fix",
        omegaStatus: "/api/omega/status",
        omegaWorkflows: "/api/omega/workflows",
        omegaStart: "POST /api/omega/workflows/start",
        databaseStatus: "/api/database/status",
      },
    };
  });

  app.get("/health", async () => {
    return {
      status: "healthy",
      service: "NightWatch API",
      timestamp: new Date().toISOString(),
    };
  });

  app.get("/api/system", async () => {
    const [sonarStatus, tirionStatus, omegaStatus, databaseStatus] =
      await Promise.all([
        Promise.resolve(getSonarQubeConfigStatus()),
        getTirionStatus(),
        getOmegaStatus(),
        Promise.resolve(getDatabaseStatus()),
      ]);

    return {
      name: "NightWatch",
      version: "1.0.0",
      environment: process.env.NODE_ENV ?? "development",
      status: "operational",
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      integrations: {
        github: process.env.GITHUB_TOKEN ? "configured" : "not_configured",
        sonarQube: sonarStatus.configured ? "configured" : "not_configured",
        tirion: tirionStatus.installed ? "configured" : "not_configured",
        omega: omegaStatus.available ? "configured" : "not_configured",
        database: databaseStatus.configured ? "configured" : "not_configured",
      },
      timestamp: new Date().toISOString(),
    };
  });

  app.get("/api/sonarqube/status", async (_request, reply) => {
    try {
      const status = await verifySonarQubeConnection();
      return status;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to verify SonarQube connection.";

      app.log.error({ err: error }, "SonarQube status check failed");

      return reply.code(502).send({
        connected: false,
        validToken: false,
        hostUrl: getSonarQubeConfigStatus().hostUrl,
        organization: getSonarQubeConfigStatus().organization,
        defaultProjectKey: getSonarQubeConfigStatus().defaultProjectKey,
        message,
      });
    }
  });

  app.post<{
    Body: {
      projectKey?: string;
      name?: string;
      visibility?: "public" | "private";
    };
  }>("/api/sonarqube/projects", async (request, reply) => {
    const projectKey = request.body?.projectKey?.trim() ?? "";
    const name = request.body?.name?.trim() ?? "";
    const visibility = request.body?.visibility;

    if (!projectKey || !name) {
      return reply.code(400).send({
        message: "Both projectKey and name are required.",
      });
    }

    try {
      const result = await createSonarQubeProject({
        projectKey,
        name,
        visibility,
      });

      return reply.code(result.alreadyExists ? 200 : 201).send(result);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to create SonarQube project.";

      app.log.error({ err: error }, "SonarQube project creation failed");

      return reply.code(502).send({ message });
    }
  });

  // 1-click & automatic scanner: shallow clone any GitHub repo to temp dir and scan with SonarQube
  app.post<{
    Body: {
      repoUrl?: string;
      projectKey?: string;
      name?: string;
      visibility?: "public" | "private";
      async?: boolean;
    };
  }>("/api/sonarqube/scan", async (request, reply) => {
    const repoUrl = request.body?.repoUrl?.trim() ?? "";
    const projectKey = request.body?.projectKey?.trim() ?? "";
    const name = request.body?.name?.trim() ?? "";
    const visibility = request.body?.visibility;
    const runAsync = request.body?.async === true;

    if (!repoUrl || !projectKey || !name) {
      return reply.code(400).send({
        message: "repoUrl, projectKey, and name are required.",
      });
    }

    try {
      if (runAsync) {
        const { record, alreadyRunning } = await startGitHubRepositoryScan({
          repoUrl,
          projectKey,
          name,
          visibility,
        });
        return reply.code(alreadyRunning ? 200 : 202).send(record);
      }

      const result = await scanGitHubRepositoryWithSonarQube({
        repoUrl,
        projectKey,
        name,
        visibility,
      });
      return reply.code(200).send(result);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to scan repository with SonarQube.";
      app.log.error({ err: error }, "SonarQube auto-scan failed");
      return reply.code(502).send({ message });
    }
  });

  app.get("/api/sonarqube/scans", async () => {
    const scans = await getSonarScans();
    return {
      total: scans.length,
      scans,
    };
  });

  app.get<{ Querystring: { projectKey?: string } }>(
    "/api/sonarqube/scan/status",
    async (request, reply) => {
      const projectKey = request.query.projectKey?.trim() ?? "";
      if (!projectKey) {
        return reply.code(400).send({
          message: "projectKey query parameter is required.",
        });
      }
      const scan = await getSonarScanStatus(projectKey);
      return { scan };
    }
  );

  app.get<{ Querystring: { projectKey?: string } }>(
    "/api/sonarqube/analysis",
    async (request, reply) => {
      try {
        const analysis = await fetchSonarQubeAnalysis(
          request.query.projectKey
        );
        return analysis;
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to fetch SonarQube analysis.";

        app.log.error({ err: error }, "SonarQube analysis fetch failed");

        const statusCode = message.includes("not found")
          ? 404
          : message.includes("not configured") ||
            message.includes("No SonarQube project key")
          ? 400
          : 502;

        return reply.code(statusCode).send({ message });
      }
    }
  );

  app.get("/api/repositories", async (_request, reply) => {
    try {
      const githubRepositories = await getGitHubRepositories();
      const repositories = githubRepositories.map(mapGitHubRepository);

      return {
        total: repositories.length,
        repositories,
        message: "Repositories successfully fetched from GitHub.",
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to fetch repositories.";

      app.log.error({ err: error }, "GitHub repository fetch failed");

      return reply.code(502).send({
        total: 0,
        repositories: [],
        message,
      });
    }
  });

  app.get<{ Querystring: { url?: string } }>(
    "/api/repositories/lookup",
    async (request, reply) => {
      const rawUrl = request.query.url ?? "";
      const parsed = parseGitHubRepoUrl(rawUrl);

      if (!parsed) {
        return reply.code(400).send({
          repository: null,
          message:
            "Enter a valid GitHub repository URL (for example: https://github.com/owner/repo) or owner/repo.",
        });
      }

      try {
        const githubRepository = await getGitHubRepositoryByOwnerAndName(
          parsed.owner,
          parsed.repo
        );

        return {
          repository: mapGitHubRepository(githubRepository),
          message: "Repository found on GitHub.",
        };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to look up repository.";

        app.log.error({ err: error }, "GitHub repository lookup failed");

        const statusCode = message.includes("not found") ? 404 : 502;

        return reply.code(statusCode).send({
          repository: null,
          message,
        });
      }
    }
  );

  app.get<{ Querystring: { projectKey?: string } }>(
    "/api/prioritization/queue",
    async (request, reply) => {
      try {
        const analysis = await fetchSonarQubeAnalysis(
          request.query.projectKey
        );

        const { queue, summary } = prioritizeIssues(analysis.issues);

        return {
          projectKey: analysis.projectKey,
          analyzed: analysis.analyzed,
          message: analysis.analyzed
            ? "Priority queue generated from live SonarQube issues."
            : analysis.message,
          qualityGateStatus: analysis.qualityGate.status,
          summary,
          queue,
          fetchedAt: analysis.fetchedAt,
        };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to build priority queue.";

        app.log.error({ err: error }, "Priority queue generation failed");

        const statusCode = message.includes("not found")
          ? 404
          : message.includes("not configured") ||
            message.includes("No SonarQube project key")
          ? 400
          : 502;

        return reply.code(statusCode).send({ message });
      }
    }
  );

  app.patch<{
    Params: { issueKey: string };
    Body: { status?: string };
  }>(
    "/api/prioritization/issues/:issueKey/status",
    async (request, reply) => {
      const issueKey = request.params.issueKey?.trim();
      const status = request.body?.status?.trim();

      if (!issueKey || !status) {
        return reply.code(400).send({
          message: "Both issueKey and status are required.",
        });
      }

      try {
        const updatedStatus = setTrackedIssueStatus(issueKey, status);
        const merge =
          updatedStatus === "approved"
            ? await mergeApprovedIssueBranch(issueKey)
            : undefined;
        return {
          issueKey,
          status: updatedStatus,
          merge,
          message: merge?.message ?? "Issue status updated.",
        };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Invalid issue status.";
        return reply.code(400).send({ message });
      }
    }
  );

  app.get("/api/tirion/status", async () => {
    return getTirionStatus();
  });

  app.get("/api/tirion/runs", async () => {
    const runs = await getTirionRuns();
    return {
      total: runs.length,
      runs,
    };
  });

  app.post<{
    Body: {
      projectKey?: string;
      issueKey?: string;
    };
  }>("/api/tirion/fix", async (request, reply) => {
    const projectKey = request.body?.projectKey?.trim() ?? "";
    const issueKey = request.body?.issueKey?.trim() ?? "";

    if (!projectKey || !issueKey) {
      return reply.code(400).send({
        message: "Both projectKey and issueKey are required.",
      });
    }

    try {
      const run = await runTirionFixForIssue({ projectKey, issueKey });
      if (run.status === "failed") {
        return reply.code(502).send({
          ...run,
          message: run.error || run.summary,
        });
      }
      return reply.code(200).send(run);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to run Tirion fix agent.";

      app.log.error({ err: error }, "Tirion fix execution failed");

      const statusCode = message.includes("Safety block")
        ? 403
        : message.includes("Attempt limit")
        ? 429
        : message.includes("not found")
        ? 404
        : 502;

      return reply.code(statusCode).send({ message });
    }
  });

  app.get("/api/omega/status", async () => {
    return getOmegaStatus();
  });

  app.get("/api/omega/workflows", async () => {
    const workflows = await getOmegaWorkflows();
    return {
      total: workflows.length,
      workflows,
    };
  });

  app.post<{
    Body: {
      projectKey?: string;
      mode?: "plan" | "execute";
      idempotencyKey?: string;
    };
  }>("/api/omega/workflows/start", async (request, reply) => {
    const projectKey = request.body?.projectKey?.trim() ?? "";
    const mode = request.body?.mode === "execute" ? "execute" : "plan";
    const idempotencyKey = request.body?.idempotencyKey?.trim();

    if (!projectKey) {
      return reply.code(400).send({
        message: "projectKey is required.",
      });
    }

    try {
      const result = await startOmegaWorkflow({
        projectKey,
        mode,
        idempotencyKey,
      });
      return reply.code(result.deduplicated ? 200 : 201).send(result);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to start Omega workflow.";
      app.log.error({ err: error }, "Omega workflow start failed");
      return reply.code(502).send({ message });
    }
  });

  app.post<{ Params: { workflowId: string } }>(
    "/api/omega/workflows/:workflowId/resume",
    async (request, reply) => {
      const workflowId = request.params.workflowId?.trim() ?? "";
      if (!workflowId) {
        return reply.code(400).send({ message: "workflowId is required." });
      }

      try {
        const workflow = await resumeOmegaWorkflow(workflowId);
        return workflow;
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to resume Omega workflow.";
        const statusCode = message.includes("not found") ? 404 : 502;
        return reply.code(statusCode).send({ message });
      }
    }
  );

  // Phase 6: PostgreSQL + Prisma configuration status (never exposes DATABASE_URL)
  app.get("/api/database/status", async () => {
    return getDatabaseStatus();
  });

  // Phase 7: Latest automated verification result
  app.get("/api/verification/latest", async () => {
    const verification = await getLatestVerification();
    return { verification };
  });

  // Phase 7: Run real API build + Web build + SonarQube before/after verification
  app.post<{ Body: { projectKey?: string } }>(
    "/api/verification/run",
    async (request, reply) => {
      try {
        const result = await runAutomatedVerification(
          request.body?.projectKey
        );
        return reply.code(200).send(result);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Automated verification failed.";
        app.log.error({ err: error }, "Automated verification failed");
        return reply.code(502).send({ message });
      }
    }
  );

  // Phase 7: Latest morning engineering report
  app.get("/api/reports/latest", async () => {
    const report = await getLatestMorningReport();
    return { report };
  });

  // Phase 7: Generate a fresh morning engineering report from real data & logs
  app.post<{ Body: { projectKey?: string } }>(
    "/api/reports/morning",
    async (request, reply) => {
      try {
        const report = await generateMorningReport(request.body?.projectKey);
        return reply.code(201).send(report);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to generate morning engineering report.";
        app.log.error({ err: error }, "Morning report generation failed");
        return reply.code(502).send({ message });
      }
    }
  );

  // Real Tirion AI Companion (read-only ask mode)
  app.post<{ Body: { question?: string; context?: string } }>(
    "/api/companion/ask",
    async (request, reply) => {
      const question = request.body?.question?.trim() ?? "";
      if (!question) {
        return reply.code(400).send({ message: "Question is required." });
      }
      try {
        return await askTirionCompanion({
          question,
          context: request.body?.context,
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to reach Tirion AI.";
        app.log.error({ err: error }, "Tirion AI Companion request failed");
        return reply.code(502).send({ message });
      }
    }
  );

  try {
    await app.listen({
      port: 3000,
      host: "0.0.0.0",
    });
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

void startServer();
