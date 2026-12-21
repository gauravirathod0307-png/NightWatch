import { motion } from "framer-motion";
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  GitBranch,
  ShieldCheck,
  Zap,
} from "lucide-react";
import type {
  OmegaWorkflow,
  Repository,
  SystemResponse,
  TirionRunRecord,
} from "./services/api";

interface SettingsPageProps {
  systemInfo: SystemResponse | null;
  connectedRepository: Repository | null;
  repoHistory: Repository[];
  tirionRuns: TirionRunRecord[];
  omegaWorkflows: OmegaWorkflow[];
  approvedCount: number;
  onBack: () => void;
}

export function SettingsPage({
  systemInfo,
  connectedRepository,
  repoHistory,
  tirionRuns,
  omegaWorkflows,
  approvedCount,
  onBack,
}: SettingsPageProps) {
  const allRepos =
    repoHistory.length > 0
      ? repoHistory
      : connectedRepository
      ? [connectedRepository]
      : [];

  const ownerName =
    connectedRepository?.fullName?.split("/")[0] ||
    allRepos[0]?.fullName?.split("/")[0] ||
    "Developer";

  const avatarInitials = ownerName.slice(0, 2).toUpperCase();

  // Build authentic GitHub-style daily contribution grid (32 weeks × 7 days = 224 days)
  const activityByDay = new Map<string, number>();
  for (const r of tirionRuns) {
    const day = (r.completedAt ?? r.startedAt).slice(0, 10);
    activityByDay.set(day, (activityByDay.get(day) ?? 0) + 1);
  }
  for (const w of omegaWorkflows) {
    const day = w.createdAt.slice(0, 10);
    activityByDay.set(day, (activityByDay.get(day) ?? 0) + 1);
  }

  const WEEKS = 32;
  const TOTAL_DAYS = WEEKS * 7;
  const today = new Date();
  // Align end to Saturday so every column is Sun..Sat just like GitHub
  const endDate = new Date(today);
  endDate.setDate(today.getDate() + (6 - today.getDay()));

  const startDate = new Date(endDate);
  startDate.setDate(endDate.getDate() - (TOTAL_DAYS - 1));

  const weeks: Array<{
    monthLabel: string | null;
    days: Array<{ iso: string; label: string; count: number; level: number; future: boolean }>;
  }> = [];

  let lastMonth = -1;
  for (let w = 0; w < WEEKS; w++) {
    const days = [];
    let monthLabel: string | null = null;
    for (let d = 0; d < 7; d++) {
      const cellDate = new Date(startDate);
      cellDate.setDate(startDate.getDate() + w * 7 + d);
      const iso = cellDate.toISOString().slice(0, 10);
      const future = cellDate > today;
      const count = future ? 0 : activityByDay.get(iso) ?? 0;
      const level =
        count === 0 ? 0 : count <= 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;
      if (d === 0 && cellDate.getMonth() !== lastMonth) {
        monthLabel = cellDate.toLocaleDateString("en-GB", { month: "short" });
        lastMonth = cellDate.getMonth();
      }
      days.push({
        iso,
        label: cellDate.toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        count,
        level,
        future,
      });
    }
    weeks.push({ monthLabel, days });
  }

  const totalActivityEvents = tirionRuns.length + omegaWorkflows.length;

  // Real language breakdown with EXACT list of repos using each language
  const langMap = new Map<string, Repository[]>();
  for (const repo of allRepos) {
    const lang = repo.language || "Other";
    const list = langMap.get(lang) ?? [];
    list.push(repo);
    langMap.set(lang, list);
  }
  const topLanguages = Array.from(langMap.entries()).sort(
    (a, b) => b[1].length - a[1].length
  );

  return (
    <motion.div
      className="settings-page"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="settings-top-row">
        <div>
          <button
            type="button"
            className="refresh-repositories-button settings-back-btn"
            onClick={onBack}
          >
            <ArrowLeft size={14} />
            Back to Control Center
          </button>

          <h1 style={{ marginTop: 14 }}>Developer Profile</h1>
          <p className="settings-subtitle">
            Live GitHub-style overview of your connected repositories, daily
            activity, Tirion runs, and Omega workflows.
          </p>
        </div>
      </div>

      {/* Developer Account Header */}
      <section className="panel" style={{ marginBottom: 18 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 16,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              className="profile-avatar"
              style={{ width: 58, height: 58, fontSize: 20, borderRadius: 14 }}
            >
              {avatarInitials}
            </div>
            <div>
              <h2 style={{ margin: "0 0 4px", fontSize: 20 }}>{ownerName}</h2>
              <p style={{ margin: 0, fontSize: 12, color: "#a1a6b3" }}>
                NightForge Autonomous Engineer · {allRepos.length} tracked{" "}
                {allRepos.length === 1 ? "repository" : "repositories"}
              </p>
            </div>
          </div>

          <a
            href={`https://github.com/${ownerName}`}
            target="_blank"
            rel="noreferrer"
            className="refresh-repositories-button"
            style={{ textDecoration: "none" }}
          >
            Open GitHub Profile ↗
          </a>
        </div>
      </section>

      {/* 4 Live GitHub-Style Stats */}
      <div className="stats-grid" style={{ marginBottom: 18 }}>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-icon cyan">
              <GitBranch size={17} />
            </span>
          </div>
          <strong>{allRepos.length}</strong>
          <span>Repositories Analyzed</span>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-icon green">
              <CheckCircle2 size={17} />
            </span>
          </div>
          <strong>{approvedCount}</strong>
          <span>Bugs Human Approved</span>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-icon violet">
              <Zap size={17} />
            </span>
          </div>
          <strong>{tirionRuns.length}</strong>
          <span>Tirion Fix Runs</span>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-icon amber">
              <Bot size={17} />
            </span>
          </div>
          <strong>{omegaWorkflows.length}</strong>
          <span>Omega Workflows</span>
        </div>
      </div>

      {/* Authentic GitHub-Style Daily Contribution Grid */}
      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-heading">
          <div>
            <h3>{totalActivityEvents} real automation events (daily view)</h3>
            <p>
              Built strictly from live Tirion run logs and Omega workflow
              checkpoints.
            </p>
          </div>
          <div className="nw-heatmap-legend">
            <span>Less</span>
            <i className="lvl-0" />
            <i className="lvl-1" />
            <i className="lvl-2" />
            <i className="lvl-3" />
            <i className="lvl-4" />
            <span>More</span>
          </div>
        </div>

        <div className="nw-gh-scroll">
          <div className="nw-gh-heatmap-wrap">
            <div className="nw-gh-day-labels" aria-hidden="true">
              <span />
              <span>Mon</span>
              <span />
              <span>Wed</span>
              <span />
              <span>Fri</span>
              <span />
            </div>

            <div className="nw-gh-weeks-area">
              <div className="nw-gh-month-row" aria-hidden="true">
                {weeks.map((week, idx) => (
                  <span key={idx}>{week.monthLabel ?? ""}</span>
                ))}
              </div>
              <div className="nw-gh-columns" aria-label="Daily activity grid">
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="nw-gh-col">
                    {week.days.map((day) => (
                      <span
                        key={day.iso}
                        className={`nw-gh-square lvl-${day.level}${
                          day.future ? " future" : ""
                        }`}
                        title={
                          day.future
                            ? day.label
                            : `${day.label}: ${day.count} real event${
                                day.count === 1 ? "" : "s"
                              }`
                        }
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Top Languages WITH Repositories List + About */}
      <div className="settings-grid">
        <section className="panel settings-card">
          <div className="panel-heading">
            <div>
              <h3>Languages &amp; Repositories</h3>
              <p>Which repositories use each detected language</p>
            </div>
          </div>

          {topLanguages.length === 0 ? (
            <p className="verification-empty">
              Connect a repository to see your language breakdown.
            </p>
          ) : (
            <div style={{ display: "grid", gap: 14 }}>
              {topLanguages.map(([lang, repos]) => {
                const pct = Math.round((repos.length / allRepos.length) * 100);
                return (
                  <div key={lang}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12.5,
                        marginBottom: 5,
                      }}
                    >
                      <strong>{lang}</strong>
                      <span style={{ color: "#a1a6b3" }}>
                        {repos.length} repo{repos.length === 1 ? "" : "s"} ({pct}
                        %)
                      </span>
                    </div>
                    <div className="nw-lang-bar-track">
                      <div
                        className="nw-lang-bar-fill"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 6,
                        marginTop: 7,
                      }}
                    >
                      {repos.map((repo) => (
                        <a
                          key={repo.id}
                          href={repo.url}
                          target="_blank"
                          rel="noreferrer"
                          className="nw-lang-repo-chip"
                        >
                          {repo.name} ↗
                        </a>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel settings-card">
          <div className="panel-heading">
            <div>
              <h3>About NightForge</h3>
              <p>WeMakeDevs Night Shift Hackathon 2026</p>
            </div>
            <ShieldCheck size={18} color="#facc15" />
          </div>

          <p className="settings-about-text">
            NightForge monitors connected GitHub repositories, scans real bugs
            with <strong>SonarQube</strong>, executes <strong>Tirion</strong>{" "}
            fixes on isolated branches, orchestrates durable checkpoints with{" "}
            <strong>Omega</strong>, and delivers verified{" "}
            <strong>Morning Engineering Reports</strong>.
          </p>

          <div className="settings-info-grid">
            <div>
              <span>Version</span>
              <strong>{systemInfo?.version ?? "1.0.0"}</strong>
            </div>
            <div>
              <span>Runtime</span>
              <strong>{systemInfo?.nodeVersion ?? "Node.js"}</strong>
            </div>
            <div>
              <span>Safety Limit</span>
              <strong>Max 2 attempts / issue</strong>
            </div>
            <div>
              <span>License</span>
              <strong>MIT License</strong>
            </div>
          </div>

          <div className="settings-links" style={{ marginTop: 14 }}>
            <a
              href="https://github.com/gauravirathod0307-png/NightWatch"
              target="_blank"
              rel="noreferrer"
              className="selected-github-link"
            >
              NightForge GitHub Repository ↗
            </a>
          </div>
        </section>
      </div>
    </motion.div>
  );
}
