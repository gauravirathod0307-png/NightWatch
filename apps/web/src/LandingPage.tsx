import { motion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  Code2,
  FileCheck2,
  GitBranch,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  Zap,
} from "lucide-react";
import "./LandingPage.css";
import nightwatchLogo from "./assets/nightforge-moon-logo.png";

interface LandingPageProps {
  themePreference: "auto" | "light" | "dark";
  resolvedTheme: "light" | "dark";
  onToggleTheme: () => void;
  onEnterDashboard: () => void;
  onOpenSettings: () => void;
}

const features = [
  {
    icon: GitBranch,
    title: "Any GitHub Repo",
    desc: "Connect your GitHub account repos or paste any public URL in any language.",
  },
  {
    icon: ShieldCheck,
    title: "SonarQube Analysis",
    desc: "Auto-connects and scans source code for real bugs, vulnerabilities, and code smells.",
  },
  {
    icon: Zap,
    title: "P0–P3 Priority Queue",
    desc: "Transparent scoring with automatic risk flags for security, auth, and database changes.",
  },
  {
    icon: Bot,
    title: "Tirion Isolated Fixes",
    desc: "Fixes eligible bugs on isolated branches (max 2 attempts). Never touches main directly.",
  },
  {
    icon: Code2,
    title: "Omega Crash Recovery",
    desc: "6-step durable checkpoints. Pull the plug mid-run and resume from the last saved step.",
  },
  {
    icon: FileCheck2,
    title: "Morning Report & Approval",
    desc: "Wake up to real git diffs, live GitHub links, plain-English explanations, and safe auto-merge.",
  },
];

export function LandingPage({
  themePreference,
  resolvedTheme,
  onToggleTheme,
  onEnterDashboard,
  onOpenSettings,
}: LandingPageProps) {
  const isNight = resolvedTheme === "dark";

  return (
    <div className="nw-sky-landing" data-theme={resolvedTheme}>
      {/* Animated Cartoon Sky Scene (Moon at Night / Sunrise in Morning) */}
      <div className="nw-sky-scene" aria-hidden="true">
        {isNight ? (
          <>
            <span className="nw-star s1" />
            <span className="nw-star s2" />
            <span className="nw-star s3" />
            <span className="nw-star s4" />
            <span className="nw-star s5" />
            <span className="nw-star s6" />
            <span className="nw-star s7" />
            <span className="nw-star s8" />

            <motion.div
              className="nw-moon-arc"
              animate={{ x: ["-6vw", "6vw", "-6vw"], y: [18, -14, 18] }}
              transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
            >
              <div className="nw-cartoon-moon">
                <span className="nw-crater c1" />
                <span className="nw-crater c2" />
                <span className="nw-crater c3" />
              </div>
            </motion.div>
          </>
        ) : (
          <motion.div
            className="nw-sun-arc"
            initial={{ y: 90, opacity: 0.6 }}
            animate={{ y: [12, -16, 12], opacity: 1 }}
            transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
          >
            <div className="nw-sun-rays" />
            <div className="nw-cartoon-sun" />
          </motion.div>
        )}

        <div className="nw-cloud cloud-1" />
        <div className="nw-cloud cloud-2" />
        <div className="nw-cloud cloud-3" />

        <div className="nw-hills">
          <div className="nw-hill hill-left" />
          <div className="nw-hill hill-right" />
        </div>
      </div>

      {/* Cartoon Top Navigation */}
      <header className="nw-sky-header">
        <div className="nw-sky-brand">
          <img
            src={nightwatchLogo}
            alt="NightForge logo"
            className="nw-sky-logo"
          />
          <span className="nw-sky-wordmark">NightForge</span>
        </div>

        <div className="nw-sky-nav-actions">
          <button
            type="button"
            className="nw-cartoon-btn nw-cartoon-btn-ghost"
            onClick={onToggleTheme}
            title={`Switch theme (current: ${resolvedTheme}, pref: ${themePreference})`}
          >
            {isNight ? <Sun size={15} /> : <Moon size={15} />}
            <span>{isNight ? "Sunrise Mode" : "Moon Mode"}</span>
          </button>

          <button
            type="button"
            className="nw-cartoon-btn nw-cartoon-btn-ghost"
            onClick={onOpenSettings}
          >
            <Settings size={15} />
            <span>Settings</span>
          </button>
        </div>
      </header>

      {/* Centered Cartoon Hero */}
      <main className="nw-sky-main">
        <motion.section
          className="nw-sky-hero"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="nw-sky-badge">
            {isNight ? "NIGHT SHIFT · AUTO-FIX CREW" : "GOOD MORNING · REPORT READY"}
          </span>

          <h1 className="nw-sky-headline">
            <span className="nw-sky-h-top">Your codebase heals</span>
            <span className="nw-sky-h-bottom">while you sleep.</span>
          </h1>

          <p className="nw-sky-subtitle">
            Connect any GitHub repository, scan real bugs with SonarQube, let
            Tirion fix safe issues on isolated branches overnight, recover from
            crashes with Omega, and approve real diffs at sunrise.
          </p>

          <div className="nw-sky-actions">
            <button
              type="button"
              className="nw-cartoon-btn nw-cartoon-btn-primary nw-cartoon-btn-lg"
              onClick={onEnterDashboard}
            >
              <span>Open Dashboard</span>
              <ArrowRight size={18} />
            </button>
            <a
              href="https://github.com/gauravirathod0307-png/NightWatch"
              target="_blank"
              rel="noreferrer"
              className="nw-cartoon-btn nw-cartoon-btn-ghost nw-cartoon-btn-lg"
              style={{ textDecoration: "none" }}
            >
              <GitBranch size={18} />
              <span>View Repositories</span>
            </a>
          </div>
        </motion.section>

        {/* 6 Cartoon Feature Cards */}
        <section className="nw-sky-grid" aria-label="NightForge features">
          {features.map((feat, idx) => (
            <motion.article
              key={feat.title}
              className="nw-sky-card"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08 + idx * 0.05, duration: 0.35 }}
            >
              <div className="nw-sky-card-icon">
                <feat.icon size={18} />
              </div>
              <h3>{feat.title}</h3>
              <p>{feat.desc}</p>
            </motion.article>
          ))}
        </section>
      </main>
    </div>
  );
}
