import { motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  ListChecks,
  ShieldCheck,
  X,
} from "lucide-react";
import type { MorningReport } from "../../services/api";

interface MorningReportModalProps {
  report: MorningReport | null;
  isOpen: boolean;
  onClose: () => void;
  onCopy: () => void;
  onDownload: () => void;
}

function formatEffort(minutes?: number | null): string {
  if (minutes === undefined || minutes === null || minutes <= 0) return "0 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
}

export function MorningReportModal({
  report,
  isOpen,
  onClose,
  onCopy,
  onDownload,
}: MorningReportModalProps) {
  if (!isOpen || !report) return null;

  const fixes = report.fixedFixes ?? [];
  const appliedFixes = fixes.filter((f) => !f.noChangesApplied && f.diff);
  const skippedFixes = fixes.filter((f) => f.noChangesApplied || !f.diff);
  const approvedIssues = report.approvedIssues ?? [];
  const hotspots = report.topHotspotFiles ?? [];
  const actions = report.recommendedActions ?? [];
  const hasPriorityBreakdown =
    report.p0Count !== undefined ||
    report.p1Count !== undefined ||
    report.p2Count !== undefined ||
    report.p3Count !== undefined;

  return (
    <div
      className="nw-search-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Morning Engineering Report"
      onClick={onClose}
    >
      <motion.div
        className="nw-search-modal nw-report-modal"
        initial={{ opacity: 0, y: -12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="nw-search-input-row"
          style={{ justifyContent: "space-between" }}
        >
          <div
            style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}
          >
            <ShieldCheck size={18} />
            <div style={{ minWidth: 0 }}>
              <strong
                style={{
                  display: "block",
                  fontSize: 14,
                  color: "var(--nw-text, #f8fafc)",
                }}
              >
                Morning Engineering Report
              </strong>
              <span
                style={{
                  display: "block",
                  fontSize: 11,
                  color: "var(--nw-muted, #a1a6b3)",
                }}
              >
                {report.projectKey} ·{" "}
                {new Date(report.generatedAt).toLocaleString()}
              </span>
            </div>
          </div>

          <div
            style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}
          >
            <button
              type="button"
              className="refresh-repositories-button"
              onClick={onCopy}
            >
              <Copy size={13} />
              Copy
            </button>
            <button
              type="button"
              className="refresh-repositories-button"
              onClick={onDownload}
            >
              <Download size={13} />
              .md
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Close morning report"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable structured report content */}
        <div className="nw-search-results" style={{ gap: 16 }}>
          {/* Readiness Verdict Banner */}
          {report.readinessLabel && (
            <div className="nw-report-fix-card">
              <div className="nw-report-fix-head">
                <strong>Readiness: {report.readinessLabel}</strong>
                <span
                  className={`approval-pill ${
                    report.readinessLabel === "Healthy" ? "safe" : "risky"
                  }`}
                >
                  Gate: {report.qualityGateStatus}
                </span>
              </div>
              {report.readinessReason && (
                <p className="nw-report-fix-explain" style={{ marginTop: 4 }}>
                  {report.readinessReason}
                </p>
              )}
              {report.qualityGateExplanation && (
                <p className="nw-report-fix-meta" style={{ marginTop: 4 }}>
                  {report.qualityGateExplanation}
                </p>
              )}
            </div>
          )}

          {/* KPI Summary Row */}
          <div className="priority-summary-row" style={{ marginBottom: 0 }}>
            <span>
              <strong>{report.totalIssues ?? "—"}</strong> Open Issues
            </span>
            <span>
              <strong>{report.bugs ?? "—"}</strong> Bugs
            </span>
            <span>
              <strong>{report.vulnerabilities ?? "—"}</strong> Vulnerabilities
            </span>
            <span>
              <strong>{report.codeSmells ?? "—"}</strong> Smells
            </span>
            <span>
              <strong>
                {report.coverage !== undefined && report.coverage !== null
                  ? `${report.coverage}%`
                  : "—"}
              </strong>{" "}
              Coverage
            </span>
            <span>
              <strong>{formatEffort(report.technicalDebtMinutes)}</strong> Debt
            </span>
          </div>

          {/* Priority Breakdown */}
          {hasPriorityBreakdown && (
            <div className="priority-summary-row" style={{ marginBottom: 0 }}>
              <span>
                <strong>{report.p0Count ?? 0}</strong> P0
              </span>
              <span>
                <strong>{report.p1Count ?? 0}</strong> P1
              </span>
              <span>
                <strong>{report.p2Count ?? 0}</strong> P2
              </span>
              <span>
                <strong>{report.p3Count ?? 0}</strong> P3
              </span>
              <span>
                <strong>{report.riskyCount}</strong> Human Approval
              </span>
              <span>
                <strong>{report.autoFixEligibleCount ?? 0}</strong> Auto-Fix OK
              </span>
            </div>
          )}

          {/* Approved Bugs & Issues */}
          <div className="nw-search-group">
            <span className="nw-search-group-label">
              Approved Bugs &amp; Issues ({approvedIssues.length})
            </span>

            {approvedIssues.length === 0 ? (
              <div className="nw-search-empty">
                No approved bugs or issues recorded for this repository yet.
              </div>
            ) : (
              approvedIssues.map((item, idx) => (
                <div key={item.issueKey} className="nw-report-fix-card">
                  <div className="nw-report-fix-head">
                    <strong>
                      {idx + 1}. {item.file}
                      {item.line ? `:${item.line}` : ""}
                    </strong>
                    <span
                      className={`approval-pill ${
                        item.noChangesApplied ? "risky" : "safe"
                      }`}
                    >
                      {item.priorityLevel} ·{" "}
                      {item.noChangesApplied
                        ? "No changes"
                        : item.tirionStatus === "awaiting_fix"
                        ? "Awaiting fix"
                        : item.tirionStatus ?? "Approved"}
                    </span>
                  </div>
                  <p className="nw-report-fix-meta">
                    {item.type} ({item.severity}) · Rule:{" "}
                    <code>{item.rule}</code>
                    {item.branchName ? (
                      <>
                        {" "}
                        · Branch: <code>{item.branchName}</code>
                      </>
                    ) : null}
                  </p>
                  <p className="nw-report-fix-explain">{item.message}</p>
                  {item.mismatchReason && (
                    <p className="nw-report-fix-meta">{item.mismatchReason}</p>
                  )}
                  {item.diff && !item.noChangesApplied && (
                    <pre className="report-preview" style={{ maxHeight: 220 }}>
                      {item.diff}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Recommended Next Steps */}
          {actions.length > 0 && (
            <div className="nw-search-group">
              <span
                className="nw-search-group-label"
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <ListChecks size={13} />
                Recommended Next Steps ({actions.length})
              </span>
              <div className="nw-report-fix-card">
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 18,
                    display: "grid",
                    gap: 6,
                    fontSize: 12,
                  }}
                >
                  {actions.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Top Hotspot Files */}
          {hotspots.length > 0 && (
            <div className="nw-search-group">
              <span
                className="nw-search-group-label"
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <FileCode2 size={13} />
                Top Hotspot Files ({hotspots.length})
              </span>
              <div className="nw-report-fix-card" style={{ display: "grid", gap: 6 }}>
                {hotspots.map((h) => (
                  <div
                    key={h.file}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      fontSize: 12,
                    }}
                  >
                    <code style={{ wordBreak: "break-all" }}>{h.file}</code>
                    <span style={{ whiteSpace: "nowrap", opacity: 0.85 }}>
                      {h.issueCount} issue(s)
                      {h.p0Count > 0 ? ` · ${h.p0Count} P0` : ""} ·{" "}
                      <strong>{h.highestPriority}</strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Applied Code Fixes */}
          <div className="nw-search-group">
            <span className="nw-search-group-label">
              Applied Fixes &amp; Verified Code Diffs ({appliedFixes.length})
            </span>

            {appliedFixes.length === 0 ? (
              <div className="nw-search-empty">
                <CheckCircle2
                  size={16}
                  style={{ verticalAlign: "middle", marginRight: 6 }}
                />
                No applied Tirion code diffs recorded for this repository yet.
              </div>
            ) : (
              appliedFixes.map((fix, idx) => (
                <div key={fix.runId} className="nw-report-fix-card">
                  <div className="nw-report-fix-head">
                    <strong>
                      {idx + 1}. {fix.file}
                      {fix.line ? `:${fix.line}` : ""}
                    </strong>
                    <span className="approval-pill safe">{fix.rule}</span>
                  </div>
                  <p className="nw-report-fix-meta">
                    Branch: <code>{fix.branchName}</code> · Attempt{" "}
                    {fix.attemptNumber}/{fix.maxAttempts} · Status:{" "}
                    <code>{fix.status}</code>
                  </p>
                  <p className="nw-report-fix-explain">
                    <strong>What changed:</strong> {fix.explanation}
                  </p>
                  <pre className="report-preview" style={{ maxHeight: 240 }}>
                    {fix.diff}
                  </pre>
                </div>
              ))
            )}
          </div>

          {/* No-Change / Mismatched Attempts */}
          {skippedFixes.length > 0 && (
            <div className="nw-search-group">
              <span
                className="nw-search-group-label"
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <AlertTriangle size={13} />
                Attempts With No Code Changes ({skippedFixes.length})
              </span>
              {skippedFixes.map((fix) => (
                <div key={fix.runId} className="nw-report-fix-card">
                  <div className="nw-report-fix-head">
                    <strong>
                      {fix.file}
                      {fix.line ? `:${fix.line}` : ""}
                    </strong>
                    <span className="approval-pill risky">No changes</span>
                  </div>
                  <p className="nw-report-fix-meta">
                    Rule: <code>{fix.rule}</code> · Branch:{" "}
                    <code>{fix.branchName}</code>
                  </p>
                  <p className="nw-report-fix-explain">
                    {fix.mismatchReason || fix.explanation}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Full Raw Markdown */}
          <details>
            <summary
              style={{
                cursor: "pointer",
                fontSize: 12,
                fontWeight: 700,
                color: "var(--nw-yellow, #facc15)",
                marginBottom: 8,
              }}
            >
              View full Markdown report ({report.reportId})
            </summary>
            <pre className="report-preview" style={{ maxHeight: 260 }}>
              {report.markdown}
            </pre>
          </details>
        </div>
      </motion.div>
    </div>
  );
}
