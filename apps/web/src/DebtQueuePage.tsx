import { useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  GitBranch,
  Search,
  ShieldAlert,
} from "lucide-react";
import type {
  MorningReportFixItem,
  PrioritizedIssue,
  PriorityQueueResponse,
  Repository,
  SonarQubeAnalysisResponse,
  TirionRunRecord,
  TirionStatusResponse,
  TrackedIssueStatus,
} from "./services/api";

type DebtQueueTab = "all" | "approval" | "unsolved" | "solved";

interface DebtQueuePageProps {
  connectedRepository: Repository | null;
  fixedFixes: MorningReportFixItem[];
  priorityQueue: PriorityQueueResponse | null;
  sonarAnalysis: SonarQubeAnalysisResponse | null;
  sonarError: string | null;
  tirionStatus: TirionStatusResponse | null;
  tirionRuns: TirionRunRecord[];
  tirionMessage: string | null;
  tirionError: string | null;
  fixingIssueKey: string | null;
  updatingIssueKey: string | null;
  onBack: () => void;
  onIssueStatusChange: (issueKey: string, status: TrackedIssueStatus) => void;
  onRunTirionFix: (issueKey: string) => void;
  formatIssueType: (type: string) => string;
}

export function DebtQueuePage({
  connectedRepository,
  priorityQueue,
  sonarAnalysis,
  sonarError,
  tirionStatus,
  tirionRuns,
  tirionMessage,
  tirionError,
  fixingIssueKey,
  updatingIssueKey,
  onBack,
  onIssueStatusChange,
  onRunTirionFix,
  formatIssueType,
}: DebtQueuePageProps) {
  const [tab, setTab] = useState<DebtQueueTab>("all");

  const allIssues = priorityQueue?.queue ?? [];
  const projectKey = priorityQueue?.projectKey ?? "";

  const hasSuccessfulTirionFix = (issueKey: string) =>
    tirionRuns.some(
      (r) =>
        r.issueKey === issueKey &&
        (r.exitCode === 0 || r.status === "awaiting_verification")
    );

  const isSolvedIssue = (issue: PrioritizedIssue) =>
    issue.trackedStatus === "approved";

  const isAwaitingHumanApproval = (issue: PrioritizedIssue) =>
    !isSolvedIssue(issue) &&
    issue.trackedStatus !== "skipped" &&
    (issue.requiresHumanApproval ||
      issue.trackedStatus === "awaiting_approval" ||
      hasSuccessfulTirionFix(issue.key));

  const isUnsolvedIssue = (issue: PrioritizedIssue) => !isSolvedIssue(issue);

  const solvedIssues = allIssues.filter(isSolvedIssue);
  const unsolvedIssues = allIssues.filter(isUnsolvedIssue);
  const approvalIssues = allIssues.filter(isAwaitingHumanApproval);

  const renderIssueRow = (issue: PrioritizedIssue) => {
    const attemptCount = tirionRuns.filter(
      (r) => r.issueKey === issue.key && r.projectKey === projectKey
    ).length;
    const maxAttempts = tirionStatus?.maxAttemptsPerIssue ?? 2;
    const hasFix = hasSuccessfulTirionFix(issue.key);
    const waitingApproval = isAwaitingHumanApproval(issue);
    const solved = isSolvedIssue(issue);
    const githubFileUrl = connectedRepository
      ? `${connectedRepository.url}/blob/${connectedRepository.defaultBranch}/${issue.file}${
          issue.line ? `#L${issue.line}` : ""
        }`
      : null;

    return (
      <div className="issue-row priority-issue-row" key={issue.key} style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
          <span
            className={`priority-pill ${issue.priorityLevel.toLowerCase()}`}
            title={issue.rationale}
          >
            {issue.priorityLevel} · {issue.priorityScore}
          </span>

          <div className="issue-info">
            <strong>{issue.message}</strong>
            <span>
              {issue.file}
              {issue.line ? `:${issue.line}` : ""} ·{" "}
              {formatIssueType(issue.type)} · {issue.effort ?? issue.debt ?? "—"}
            </span>
            <div className="issue-badges-row">
              <span
                className={`approval-pill ${
                  solved
                    ? "safe"
                    : waitingApproval
                    ? "risky"
                    : issue.requiresHumanApproval
                    ? "risky"
                    : "safe"
                }`}
                title={
                  issue.riskReasons.length > 0
                    ? issue.riskReasons.join(" | ")
                    : hasFix
                    ? "Tirion generated a fix on an isolated branch — review and approve."
                    : "No sensitive security, auth, or migration keywords detected."
                }
              >
                {solved
                  ? "Human Approved"
                  : hasFix
                  ? "Fix Ready · Needs Approval"
                  : waitingApproval
                  ? "Human Approval Required"
                  : "Auto-Fix Eligible"}
              </span>
              <span className="issue-rationale">{issue.rationale}</span>
            </div>
          </div>

          <div className="issue-actions-col">
            {waitingApproval ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                {githubFileUrl && (
                  <a
                    href={githubFileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="refresh-repositories-button"
                    style={{ textDecoration: "none" }}
                  >
                    GitHub View ↗
                  </a>
                )}
                <button
                  type="button"
                  className="fix-tirion-button"
                  disabled={updatingIssueKey === issue.key}
                  onClick={() => onIssueStatusChange(issue.key, "approved")}
                >
                  ✓ Approve
                </button>
                <button
                  type="button"
                  className="retry-button"
                  style={{ marginLeft: 0 }}
                  disabled={updatingIssueKey === issue.key}
                  onClick={() => onIssueStatusChange(issue.key, "skipped")}
                >
                  Reject
                </button>
              </div>
            ) : (
              <>
                <select
                  aria-label={`Status for ${issue.file}`}
                  className="issue-status-select"
                  value={issue.trackedStatus}
                  disabled={updatingIssueKey === issue.key}
                  onChange={(event) =>
                    onIssueStatusChange(
                      issue.key,
                      event.target.value as TrackedIssueStatus
                    )
                  }
                >
                  <option value="pending">Pending</option>
                  <option value="awaiting_approval">Awaiting approval</option>
                  <option value="approved">Approved</option>
                  <option value="in_progress">In progress</option>
                  <option value="skipped">Skipped</option>
                  <option value="failed">Failed</option>
                </select>

                {!solved && (
                  <button
                    type="button"
                    className="fix-tirion-button"
                    disabled={
                      !tirionStatus?.installed ||
                      fixingIssueKey !== null ||
                      (issue.requiresHumanApproval &&
                        issue.trackedStatus !== "approved") ||
                      attemptCount >= maxAttempts
                    }
                    onClick={() => onRunTirionFix(issue.key)}
                    title={
                      !tirionStatus?.installed
                        ? "Tirion CLI is not available"
                        : issue.requiresHumanApproval &&
                          issue.trackedStatus !== "approved"
                        ? "Approve this risky issue first"
                        : "Run Tirion on an isolated git branch"
                    }
                  >
                    {fixingIssueKey === issue.key
                      ? "Fixing..."
                      : `Fix with Tirion (${attemptCount}/${maxAttempts})`}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

      </div>
    );
  };

  return (
    <motion.div
      className="settings-page"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="settings-top-row">
        <div>
          <button
            type="button"
            className="refresh-repositories-button settings-back-btn"
            onClick={onBack}
          >
            <ArrowLeft size={14} />
            Back to Overview
          </button>

          <div className="eyebrow" style={{ marginTop: 14 }}>
            <span className="eyebrow-line" />
            PRIORITY DEBT QUEUE
          </div>

          <h1>Debt Queue &amp; Human Review</h1>
          <p className="settings-subtitle">
            All prioritized SonarQube bugs, vulnerabilities, and code smells —
            organized into Unsolved, Awaiting Human Approval, and Solved /
            Approved issues.
          </p>
        </div>
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Full issue queue ({allIssues.length})</h3>
            <p>
              {priorityQueue && priorityQueue.analyzed
                ? `Project: ${priorityQueue.projectKey}`
                : "Connect and scan a repository to populate the queue"}
            </p>
          </div>

          <span className="live-label">
            <span />
            {priorityQueue && priorityQueue.analyzed
              ? "PRIORITY ENGINE LIVE"
              : "AWAITING SCAN"}
          </span>
        </div>

        {priorityQueue && priorityQueue.analyzed && allIssues.length > 0 && (
          <>
            <div className="priority-summary-row">
              <span>
                <strong>{allIssues.length}</strong> All Issues
              </span>
              <span>
                <strong>{unsolvedIssues.length}</strong> Unsolved
              </span>
              <span>
                <strong>{approvalIssues.length}</strong> Awaiting Human Approval
              </span>
              <span>
                <strong>{solvedIssues.length}</strong> Solved / Approved
              </span>
            </div>

            <div className="queue-filter-bar" role="tablist">
              {[
                { id: "all" as const, label: `All (${allIssues.length})` },
                {
                  id: "unsolved" as const,
                  label: `Unsolved (${unsolvedIssues.length})`,
                },
                {
                  id: "approval" as const,
                  label: `Human Approval (${approvalIssues.length})`,
                },
                {
                  id: "solved" as const,
                  label: `Solved / Approved (${solvedIssues.length})`,
                },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={`queue-filter-pill ${
                    tab === item.id ? "active" : ""
                  }`}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </>
        )}

        {tirionMessage && (
          <div
            className="repository-state empty"
            role="region"
            aria-label="Tirion run completed"
            tabIndex={0}
          >
            <CheckCircle2 size={16} />
            <div>
              <strong>Tirion run completed</strong>
              <p>{tirionMessage}</p>
            </div>
          </div>
        )}

        {tirionError && (
          <div className="repository-inline-error" role="alert">
            <span>{tirionError}</span>
          </div>
        )}

        {sonarAnalysis && !sonarAnalysis.analyzed ? (
          <div className="repository-state empty" role="status">
            <AlertTriangle size={18} />
            <div>
              <strong>Awaiting first SonarQube scan</strong>
              <p>
                Run a scan to load real bugs, vulnerabilities, and code smells.
              </p>
            </div>
          </div>
        ) : priorityQueue && priorityQueue.analyzed ? (
          allIssues.length === 0 ? (
            <div className="repository-state empty">
              <CheckCircle2 size={18} />
              <div>
                <strong>Zero unresolved issues</strong>
                <p>
                  SonarQube reported no open issues for{" "}
                  {priorityQueue.projectKey}.
                </p>
              </div>
            </div>
          ) : tab === "all" ? (
            <div style={{ display: "grid", gap: 22, marginTop: 14 }}>
              {/* PART 1: UNSOLVED ISSUES */}
              <div>
                <div className="repo-history-head">
                  <strong>
                    Unsolved Issues ({unsolvedIssues.length})
                  </strong>
                  <span>
                    Includes pending, in-progress, failed, and issues awaiting
                    human approval
                  </span>
                </div>
                {unsolvedIssues.length === 0 ? (
                  <div className="repository-state empty">
                    <CheckCircle2 size={16} />
                    <div>
                      <strong>All issues have been approved!</strong>
                      <p>Nothing remains unsolved in this queue.</p>
                    </div>
                  </div>
                ) : (
                  <div className="issue-list">
                    {unsolvedIssues.map(renderIssueRow)}
                  </div>
                )}
              </div>

              {/* PART 2: SOLVED / HUMAN APPROVED ISSUES */}
              <div>
                <div className="repo-history-head">
                  <strong>
                    Solved / Human Approved Issues ({solvedIssues.length})
                  </strong>
                  <span>Issues reviewed and approved by a human</span>
                </div>
                {solvedIssues.length === 0 ? (
                  <div className="repository-state empty">
                    <Search size={16} />
                    <div>
                      <strong>No approved issues yet</strong>
                      <p>
                        Approve a fix or mark an issue as Approved to move it
                        here.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="issue-list">
                    {solvedIssues.map(renderIssueRow)}
                  </div>
                )}
              </div>
            </div>
          ) : tab === "approval" ? (
            approvalIssues.length === 0 ? (
              <div className="repository-state empty">
                <ShieldAlert size={18} />
                <div>
                  <strong>No issues waiting for human approval</strong>
                  <p>
                    Risky issues, issues marked Awaiting approval, and completed
                    Tirion fixes will appear here.
                  </p>
                </div>
              </div>
            ) : (
              <div className="issue-list" style={{ marginTop: 12 }}>
                {approvalIssues.map(renderIssueRow)}
              </div>
            )
          ) : tab === "unsolved" ? (
            unsolvedIssues.length === 0 ? (
              <div className="repository-state empty">
                <CheckCircle2 size={18} />
                <div>
                  <strong>No unsolved issues</strong>
                  <p>Every issue in this queue is approved.</p>
                </div>
              </div>
            ) : (
              <div className="issue-list" style={{ marginTop: 12 }}>
                {unsolvedIssues.map(renderIssueRow)}
              </div>
            )
          ) : solvedIssues.length === 0 ? (
            <div className="repository-state empty">
              <Search size={18} />
              <div>
                <strong>No solved / approved issues yet</strong>
                <p>
                  Approve a fix to move it into Solved / Human Approved issues.
                </p>
              </div>
            </div>
          ) : (
            <div className="issue-list" style={{ marginTop: 12 }}>
              {solvedIssues.map(renderIssueRow)}
            </div>
          )
        ) : sonarError ? (
          <div className="repository-state error" role="alert">
            <AlertTriangle size={18} />
            <div>
              <strong>No analysis loaded for this repository</strong>
              <p>{sonarError}</p>
            </div>
          </div>
        ) : (
          <div className="repository-state empty" role="status">
            <GitBranch size={18} />
            <div>
              <strong>Connect a repository to load debt queue</strong>
              <p>
                Once analyzed by SonarQube, every issue will be prioritized
                here.
              </p>
            </div>
          </div>
        )}
      </section>
    </motion.div>
  );
}
