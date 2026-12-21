import { motion } from "framer-motion";
import {
  ArrowLeft,
  Copy,
  Download,
  GitBranch,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  MorningReport,
  Repository,
  TrackedIssueStatus,
  VerificationResult,
} from "./services/api";

interface RepositoriesPageProps {
  connectedRepository: Repository | null;
  repoHistory: Repository[];
  onConnectClick: () => void;
  onSelectRepository: (repo: Repository) => void;
  onRemoveFromHistory: (repoId: number) => void;
  onBack: () => void;
  latestVerification: VerificationResult | null;
  morningReport: MorningReport | null;
  verifying: boolean;
  generatingReport: boolean;
  onRunVerification: () => void;
  onGenerateReport: () => void;
  onCopyReport: () => void;
  onDownloadReport: () => void;
  onReviewFix: (issueKey: string, decision: "approved" | "skipped") => void;
  issueStatuses: Record<string, TrackedIssueStatus>;
  updatingIssueKey: string | null;
}

export function RepositoriesPage({
  connectedRepository,
  repoHistory,
  onConnectClick,
  onSelectRepository,
  onRemoveFromHistory,
  onBack,
  latestVerification,
  morningReport,
  verifying,
  generatingReport,
  onRunVerification,
  onGenerateReport,
  onCopyReport,
  onDownloadReport,
  onReviewFix,
  issueStatuses,
  updatingIssueKey,
}: RepositoriesPageProps) {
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
            ANALYZED REPOSITORIES &amp; REPORTS
          </div>

          <h1>Repositories &amp; Morning Reports</h1>
          <p className="settings-subtitle">
            Every GitHub repository you have connected for analysis, plus your
            latest verification and plain-English Morning Engineering Report.
          </p>
        </div>

        <button
          type="button"
          className="primary-button"
          onClick={onConnectClick}
        >
          <Plus size={16} />
          Connect repository
        </button>
      </div>

      {/* ALL ANALYZED REPOSITORIES */}
      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-heading">
          <div>
            <h3>Analyzed repositories ({repoHistory.length})</h3>
            <p>Select any repository to load its live SonarQube analysis.</p>
          </div>
        </div>

        {repoHistory.length === 0 ? (
          <div className="repository-state empty connected-empty">
            <GitBranch size={18} />
            <div>
              <strong>No repositories analyzed yet</strong>
              <p>
                Click &ldquo;Connect repository&rdquo; to add a repository from
                your GitHub account or paste any public GitHub URL.
              </p>
            </div>
            <button
              type="button"
              className="retry-button connect-empty-button"
              onClick={onConnectClick}
            >
              Connect repository
            </button>
          </div>
        ) : (
          <div className="repositories-grid" style={{ marginTop: 16 }}>
            {repoHistory.map((repo) => {
              const isActive = connectedRepository?.id === repo.id;
              return (
                <article
                  key={repo.id}
                  className={`repository-card ${isActive ? "selected" : ""}`}
                >
                  <div className="repository-card-top">
                    <div className="repository-icon">
                      <GitBranch size={18} />
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span className={`visibility-tag ${repo.visibility}`}>
                        {repo.visibility}
                      </span>
                      <button
                        type="button"
                        className="repo-history-remove"
                        aria-label={`Remove ${repo.fullName}`}
                        title="Remove from list"
                        onClick={() => onRemoveFromHistory(repo.id)}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>

                  <h4>{repo.name}</h4>
                  <span className="repository-owner">{repo.owner}</span>

                  <p className="repository-description">
                    {repo.description || "No description provided."}
                  </p>

                  <div className="repository-meta">
                    <span>{repo.language || "Multi-language"}</span>
                    <span>★ {repo.stars}</span>
                    <span>⑂ {repo.forks}</span>
                  </div>

                  <div className="repository-card-footer">
                    <span>Branch: {repo.defaultBranch}</span>
                    <a href={repo.url} target="_blank" rel="noreferrer">
                      GitHub ↗
                    </a>
                  </div>

                  <button
                    type="button"
                    className={`select-repository-button ${
                      isActive ? "is-selected" : ""
                    }`}
                    onClick={() => onSelectRepository(repo)}
                  >
                    {isActive ? "✓ Active target" : "Load analysis"}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* MORNING ENGINEERING REPORT */}
      <section className="panel verification-panel">
        <div className="panel-heading">
          <div>
            <h3>Morning Engineering Report</h3>
            <p>
              Plain-English overnight summary, build checks, and real{" "}
              <code>git diff</code> code fixes.
            </p>
          </div>

          <div className="repositories-header-actions">
            <button
              type="button"
              className="refresh-repositories-button"
              onClick={onRunVerification}
              disabled={verifying}
            >
              <ShieldCheck size={13} />
              {verifying ? "Verifying..." : "Run verification"}
            </button>

            <button
              type="button"
              className="fix-tirion-button"
              onClick={onGenerateReport}
              disabled={generatingReport}
            >
              {generatingReport ? "Generating..." : "Generate morning report"}
            </button>

            {morningReport && (
              <>
                <button
                  type="button"
                  className="refresh-repositories-button"
                  onClick={onCopyReport}
                >
                  <Copy size={12} />
                  Copy
                </button>
                <button
                  type="button"
                  className="refresh-repositories-button"
                  onClick={onDownloadReport}
                >
                  <Download size={12} />
                  Download .md
                </button>
              </>
            )}
          </div>
        </div>

        <div className="verification-grid">
          <div className="verification-card">
            <div className="verification-card-top">
              <strong>Latest Verification</strong>
              <span
                className={`quality-gate-pill ${
                  latestVerification
                    ? latestVerification.passed
                      ? "ok"
                      : "error"
                    : "pending"
                }`}
              >
                {latestVerification
                  ? latestVerification.passed
                    ? "PASSED"
                    : "NOT PASSED"
                  : "NOT RUN"}
              </span>
            </div>

            {latestVerification ? (
              <div className="verification-details">
                <div>
                  <span>API Build</span>
                  <strong
                    className={
                      latestVerification.apiBuild.passed
                        ? "text-ok"
                        : "text-err"
                    }
                  >
                    {latestVerification.apiBuild.passed ? "PASS" : "FAIL"} (
                    {Math.round(latestVerification.apiBuild.durationMs / 100) /
                      10}
                    s)
                  </strong>
                </div>
                <div>
                  <span>Web Build</span>
                  <strong
                    className={
                      latestVerification.webBuild.passed
                        ? "text-ok"
                        : "text-err"
                    }
                  >
                    {latestVerification.webBuild.passed ? "PASS" : "FAIL"} (
                    {Math.round(latestVerification.webBuild.durationMs / 100) /
                      10}
                    s)
                  </strong>
                </div>
                <div>
                  <span>Quality Gate</span>
                  <strong>
                    {latestVerification.before.qualityGateStatus} →{" "}
                    {latestVerification.after.qualityGateStatus}
                  </strong>
                </div>
                <div>
                  <span>Verified Fixed</span>
                  <strong>
                    {latestVerification.resolvedIssueKeys.length} resolved ·{" "}
                    {latestVerification.newIssueKeys.length} new
                  </strong>
                </div>
              </div>
            ) : (
              <p className="verification-empty">
                Click <strong>Run verification</strong> to execute real builds
                and check SonarQube status.
              </p>
            )}
          </div>

          <div className="verification-card">
            <div className="verification-card-top">
              <strong>Report Snapshot</strong>
              <span className="quality-gate-pill pending">
                {morningReport ? morningReport.reportId : "NONE YET"}
              </span>
            </div>

            {morningReport ? (
              <pre className="report-preview" style={{ maxHeight: 340 }}>
                {morningReport.markdown}
              </pre>
            ) : (
              <p className="verification-empty">
                Click <strong>Generate morning report</strong> to compile real
                SonarQube findings, Tirion diffs, and verification logs.
              </p>
            )}
          </div>
        </div>

        {/* REAL CODE FIXES + HUMAN REVIEW */}
        {morningReport?.fixedFixes && morningReport.fixedFixes.length > 0 && (
          <div style={{ marginTop: 18 }}>
            <div className="repo-history-head">
              <strong>
                Code Fixes Awaiting Human Review (
                {morningReport.fixedFixes.length})
              </strong>
              <span>
                Real <code>git diff</code> output from Tirion&rsquo;s isolated
                branches
              </span>
            </div>

            <div style={{ display: "grid", gap: 12 }}>
              {morningReport.fixedFixes.map((fix) => {
                const githubFileUrl = connectedRepository
                  ? `${connectedRepository.url}/blob/${connectedRepository.defaultBranch}/${fix.file}`
                  : null;
                const currentStatus = issueStatuses[fix.issueKey];
                const isApproved = currentStatus === "approved";
                const isSkipped = currentStatus === "skipped";
                const isUpdating = updatingIssueKey === fix.issueKey;

                return (
                  <div key={fix.runId} className="verification-card">
                    <div className="verification-card-top" style={{ flexWrap: "wrap" }}>
                      <div>
                        <strong>
                          {fix.file}
                          {fix.line ? `:${fix.line}` : ""}
                        </strong>
                        <span
                          style={{
                            display: "block",
                            fontSize: 10,
                            color: "#9ca3af",
                            marginTop: 2,
                          }}
                        >
                          Rule: {fix.rule} · Branch:{" "}
                          <code>{fix.branchName}</code> · Attempt{" "}
                          {fix.attemptNumber}/{fix.maxAttempts}
                        </span>
                        {(isApproved || isSkipped) && (
                          <span
                            className={`approval-pill ${
                              isApproved ? "safe" : "risky"
                            }`}
                            style={{ display: "inline-block", marginTop: 6 }}
                          >
                            {isApproved ? "✓ Human Approved" : "Rejected / Skipped"}
                          </span>
                        )}
                      </div>

                      <div className="repositories-header-actions">
                        {githubFileUrl && (
                          <a
                            href={githubFileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="refresh-repositories-button"
                            style={{ textDecoration: "none" }}
                          >
                            View file on GitHub ↗
                          </a>
                        )}
                        <button
                          type="button"
                          className="fix-tirion-button"
                          disabled={isApproved || isUpdating}
                          onClick={() => onReviewFix(fix.issueKey, "approved")}
                        >
                          {isUpdating
                            ? "Saving..."
                            : isApproved
                            ? "Approved ✓"
                            : "✓ Approve Fix"}
                        </button>
                        {!isSkipped && (
                          <button
                            type="button"
                            className="retry-button"
                            style={{ marginLeft: 0 }}
                            disabled={isUpdating}
                            onClick={() => onReviewFix(fix.issueKey, "skipped")}
                          >
                            Reject
                          </button>
                        )}
                      </div>
                    </div>

                    <p
                      className="verification-empty"
                      style={{ marginBottom: 10 }}
                    >
                      <strong>What changed (simple explanation):</strong>{" "}
                      {fix.explanation}
                    </p>

                    {fix.diff ? (
                      <pre
                        className="report-preview"
                        style={{ maxHeight: 260 }}
                      >
                        {fix.diff}
                      </pre>
                    ) : (
                      <p className="verification-empty">
                        No committed diff found between <code>main</code> and{" "}
                        <code>{fix.branchName}</code> yet.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </motion.div>
  );
}
