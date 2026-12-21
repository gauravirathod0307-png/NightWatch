import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SonarQubeIssue } from "./sonarqube.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(currentDirectory, "../../../..");
const STATUS_STORE_FILE = resolve(PROJECT_ROOT, "runs", "issue-statuses.json");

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

// Persistent JSON status store until PostgreSQL + Prisma is connected
function loadIssueStatusStore(): Map<string, TrackedIssueStatus> {
  const map = new Map<string, TrackedIssueStatus>();
  try {
    if (!existsSync(STATUS_STORE_FILE)) return map;
    const raw = readFileSync(STATUS_STORE_FILE, "utf8");
    const parsed = JSON.parse(raw) as Record<string, TrackedIssueStatus>;
    if (parsed && typeof parsed === "object") {
      for (const [key, value] of Object.entries(parsed)) {
        map.set(key, value);
      }
    }
  } catch {
    // Ignore malformed file and start fresh
  }
  return map;
}

function saveIssueStatusStore(map: Map<string, TrackedIssueStatus>): void {
  try {
    mkdirSync(dirname(STATUS_STORE_FILE), { recursive: true });
    const obj: Record<string, TrackedIssueStatus> = {};
    for (const [key, value] of map.entries()) {
      obj[key] = value;
    }
    writeFileSync(STATUS_STORE_FILE, JSON.stringify(obj, null, 2), "utf8");
  } catch {
    // Do not crash status update if disk write fails
  }
}

const issueStatusStore = loadIssueStatusStore();

const SEVERITY_SCORES: Record<string, number> = {
  BLOCKER: 50,
  CRITICAL: 40,
  MAJOR: 25,
  MINOR: 12,
  INFO: 5,
};

const TYPE_SCORES: Record<string, number> = {
  VULNERABILITY: 35,
  SECURITY_HOTSPOT: 30,
  BUG: 25,
  CODE_SMELL: 10,
};

const RISKY_KEYWORDS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(auth|oauth|login|logout|session|jwt|sso|rbac)\b/i,
    reason: "Touches authentication or authorization logic",
  },
  {
    pattern: /\b(token|secret|password|credential|apikey|api_key|private[_-]?key)\b/i,
    reason: "Touches credentials or secrets handling",
  },
  {
    pattern: /\b(migration|migrate|prisma|schema|sql|drop\s+table|database|postgres)\b/i,
    reason: "Touches database schema or migrations",
  },
  {
    pattern: /\b(crypto|encrypt|decrypt|hash|tls|ssl|cors|csrf|xss|injection|permission)\b/i,
    reason: "Touches security controls",
  },
  {
    pattern: /(^|\/)\.env(\.|$)/i,
    reason: "Touches environment configuration",
  },
];

export function parseEffortMinutes(effort: string | null): number | null {
  if (!effort) return null;
  const text = effort.trim().toLowerCase();
  if (!text) return null;

  let total = 0;
  let matched = false;

  const daysMatch = /(\d+)\s*d/.exec(text);
  if (daysMatch) {
    total += Number(daysMatch[1]) * 8 * 60;
    matched = true;
  }

  const hoursMatch = /(\d+)\s*h/.exec(text);
  if (hoursMatch) {
    total += Number(hoursMatch[1]) * 60;
    matched = true;
  }

  const minsMatch = /(\d+)\s*min/.exec(text);
  if (minsMatch) {
    total += Number(minsMatch[1]);
    matched = true;
  }

  return matched ? total : null;
}

function getQuickWinBonus(effortMinutes: number | null): number {
  if (effortMinutes === null) return 0;
  if (effortMinutes <= 5) return 10;
  if (effortMinutes <= 15) return 6;
  if (effortMinutes <= 30) return 3;
  return 0;
}

function getPriorityLevel(score: number): PriorityLevel {
  if (score >= 80) return "P0";
  if (score >= 60) return "P1";
  if (score >= 40) return "P2";
  return "P3";
}

function detectRiskReasons(issue: SonarQubeIssue): string[] {
  const reasons = new Set<string>();
  const upperType = issue.type.toUpperCase();

  if (upperType === "VULNERABILITY") {
    reasons.add("Classified as a security vulnerability by SonarQube");
  } else if (upperType === "SECURITY_HOTSPOT") {
    reasons.add("Classified as a security hotspot requiring review");
  }

  const searchable = `${issue.file} ${issue.message} ${issue.rule}`;
  for (const rule of RISKY_KEYWORDS) {
    if (rule.pattern.test(searchable)) {
      reasons.add(rule.reason);
    }
  }

  return Array.from(reasons);
}

export function prioritizeIssues(issues: SonarQubeIssue[]): {
  queue: PrioritizedIssue[];
  summary: PriorityQueueSummary;
} {
  const queue: PrioritizedIssue[] = issues.map((issue) => {
    const severityKey = issue.severity.toUpperCase();
    const typeKey = issue.type.toUpperCase();

    const severityScore = SEVERITY_SCORES[severityKey] ?? 5;
    const typeScore = TYPE_SCORES[typeKey] ?? 10;
    const effortMinutes = parseEffortMinutes(issue.effort ?? issue.debt);
    const quickWinBonus = getQuickWinBonus(effortMinutes);

    const priorityScore = Math.min(
      100,
      severityScore + typeScore + quickWinBonus
    );
    const priorityLevel = getPriorityLevel(priorityScore);
    const riskReasons = detectRiskReasons(issue);
    const risky = riskReasons.length > 0;
    const requiresHumanApproval = risky;

    const storedStatus = issueStatusStore.get(issue.key);
    const trackedStatus: TrackedIssueStatus =
      storedStatus ?? (requiresHumanApproval ? "awaiting_approval" : "pending");

    const parts = [
      `${severityKey} (+${severityScore})`,
      `${typeKey} (+${typeScore})`,
    ];
    if (quickWinBonus > 0 && effortMinutes !== null) {
      parts.push(`quick win ${effortMinutes}m (+${quickWinBonus})`);
    }

    return {
      ...issue,
      priorityScore,
      priorityLevel,
      effortMinutes,
      risky,
      requiresHumanApproval,
      autoFixAllowed: !requiresHumanApproval,
      riskReasons,
      trackedStatus,
      rationale: parts.join(" · "),
      scoreBreakdown: {
        severity: severityScore,
        type: typeScore,
        quickWin: quickWinBonus,
      },
    };
  });

  // Highest priority score first; tie-break by smaller effort (faster fix)
  queue.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) {
      return b.priorityScore - a.priorityScore;
    }
    const effortA = a.effortMinutes ?? Number.MAX_SAFE_INTEGER;
    const effortB = b.effortMinutes ?? Number.MAX_SAFE_INTEGER;
    return effortA - effortB;
  });

  const summary: PriorityQueueSummary = {
    total: queue.length,
    p0: queue.filter((i) => i.priorityLevel === "P0").length,
    p1: queue.filter((i) => i.priorityLevel === "P1").length,
    p2: queue.filter((i) => i.priorityLevel === "P2").length,
    p3: queue.filter((i) => i.priorityLevel === "P3").length,
    riskyCount: queue.filter((i) => i.risky).length,
    autoFixEligibleCount: queue.filter((i) => i.autoFixAllowed).length,
    totalEffortMinutes: queue.reduce(
      (sum, item) => sum + (item.effortMinutes ?? 0),
      0
    ),
  };

  return { queue, summary };
}

const ALLOWED_STATUSES = new Set<TrackedIssueStatus>([
  "pending",
  "awaiting_approval",
  "approved",
  "in_progress",
  "skipped",
  "failed",
]);

export function setTrackedIssueStatus(
  issueKey: string,
  status: string
): TrackedIssueStatus {
  const normalized = status.trim().toLowerCase() as TrackedIssueStatus;
  if (!ALLOWED_STATUSES.has(normalized)) {
    throw new Error(
      `Invalid status "${status}". Allowed values: ${Array.from(ALLOWED_STATUSES).join(", ")}.`
    );
  }

  issueStatusStore.set(issueKey.trim(), normalized);
  saveIssueStatusStore(issueStatusStore);
  return normalized;
}
