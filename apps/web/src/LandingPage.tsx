import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  Code2,
  FileCheck2,
  GitBranch,
  Moon,
  ShieldCheck,
  Sun,
  Zap,
} from "lucide-react";
import "./LandingPage.css";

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
    desc: "Connect repositories from your GitHub account or paste any public repository URL in any language.",
  },
  {
    icon: ShieldCheck,
    title: "SonarQube Analysis",
    desc: "Real Quality Gate status, bugs, vulnerabilities, code smells, and honest unscanned detection.",
  },
  {
    icon: Zap,
    title: "Smart Prioritization",
    desc: "Transparent P0–P3 scoring with automatic risk flags for security, auth, and database changes.",
  },
  {
    icon: Code2,
    title: "Tirion AI Fixes",
    desc: "Executes headless coding fixes on isolated Git branches with a strict 2-attempt safety cap.",
  },
  {
    icon: Bot,
    title: "Omega Orchestration",
    desc: "Durable checkpointed workflows with idempotency keys and verified pull-the-plug crash recovery.",
  },
  {
    icon: FileCheck2,
    title: "Morning Report",
    desc: "Runs real API & Web builds, compares before/after SonarQube scans, and writes Markdown reports.",
  },
];

export function LandingPage({
  themePreference,
  resolvedTheme,
  onToggleTheme,
  onEnterDashboard,
  onOpenSettings,
}: LandingPageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themeRef = useRef<"light" | "dark">(resolvedTheme);

  useEffect(() => {
    themeRef.current = resolvedTheme;
  }, [resolvedTheme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };

    const mouse = { x: width / 2, y: height / 2, active: false };
    const handleMove = (event: MouseEvent) => {
      mouse.x = event.clientX;
      mouse.y = event.clientY;
      mouse.active = true;
    };
    const handleLeave = () => {
      mouse.active = false;
    };

    interface Triangle {
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      angle: number;
      vAngle: number;
      filled: boolean;
      hueShift: number;
      alpha: number;
    }

    const count = Math.min(46, Math.max(24, Math.floor((width * height) / 30000)));
    const triangles: Triangle[] = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.45,
      vy: (Math.random() - 0.5) * 0.45,
      size: 10 + Math.random() * 20,
      angle: Math.random() * Math.PI * 2,
      vAngle: (Math.random() - 0.5) * 0.012,
      filled: i % 3 === 0,
      hueShift: i % 2,
      alpha: 0.16 + Math.random() * 0.28,
    }));

    let frameId = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      const isLight = themeRef.current === "light";

      for (const tri of triangles) {
        // Cursor interaction: gentle swirl/repulsion near the pointer
        if (mouse.active) {
          const dx = tri.x - mouse.x;
          const dy = tri.y - mouse.y;
          const dist = Math.hypot(dx, dy);
          const radius = 175;
          if (dist < radius && dist > 1) {
            const force = (1 - dist / radius) * 0.9;
            tri.x += (dx / dist) * force * 2.2;
            tri.y += (dy / dist) * force * 2.2;
            tri.angle += force * 0.04;

            // Subtle connecting line toward cursor
            ctx.beginPath();
            ctx.moveTo(tri.x, tri.y);
            ctx.lineTo(mouse.x, mouse.y);
            const lineAlpha = (1 - dist / radius) * (isLight ? 0.18 : 0.22);
            ctx.strokeStyle = isLight
              ? `rgba(5, 150, 105, ${lineAlpha.toFixed(3)})`
              : `rgba(52, 211, 153, ${lineAlpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        tri.x += tri.vx;
        tri.y += tri.vy;
        tri.angle += tri.vAngle;

        if (tri.x < -40) tri.x = width + 40;
        if (tri.x > width + 40) tri.x = -40;
        if (tri.y < -40) tri.y = height + 40;
        if (tri.y > height + 40) tri.y = -40;

        ctx.save();
        ctx.translate(tri.x, tri.y);
        ctx.rotate(tri.angle);

        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const theta = (k * Math.PI * 2) / 3 - Math.PI / 2;
          const px = Math.cos(theta) * tri.size;
          const py = Math.sin(theta) * tri.size;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();

        const primaryRgb = isLight
          ? tri.hueShift === 0
            ? "5, 150, 105"
            : "13, 148, 136"
          : tri.hueShift === 0
          ? "52, 211, 153"
          : "20, 184, 166";

        if (tri.filled) {
          ctx.fillStyle = `rgba(${primaryRgb}, ${(
            tri.alpha * (isLight ? 0.35 : 0.42)
          ).toFixed(3)})`;
          ctx.fill();
        }
        ctx.strokeStyle = `rgba(${primaryRgb}, ${(
          tri.alpha * (isLight ? 0.72 : 0.85)
        ).toFixed(3)})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();
      }

      frameId = window.requestAnimationFrame(draw);
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("mousemove", handleMove, { passive: true });
    document.addEventListener("mouseleave", handleLeave);
    frameId = window.requestAnimationFrame(draw);

    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseleave", handleLeave);
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  return (
    <div className="landing-page">
      <canvas
        ref={canvasRef}
        className="landing-triangles-canvas"
        aria-hidden="true"
      />
      <div className="landing-grid-bg" aria-hidden="true">
        <div className="landing-grid-plane" />
      </div>

      <header className="landing-nav">
        <div className="landing-brand">
          <div className="brand-icon">
            <Moon size={20} />
          </div>
          <div>
            <strong>nightwatch</strong>
            <span>AUTONOMOUS MAINTENANCE</span>
          </div>
        </div>

        <div className="landing-nav-actions">
          <button
            type="button"
            className="theme-toggle-button"
            onClick={onToggleTheme}
            title="Switch Day / Night theme"
          >
            {resolvedTheme === "light" ? <Sun size={14} /> : <Moon size={14} />}
            <span>
              {resolvedTheme === "light" ? "Day" : "Night"}
              {themePreference === "auto" ? " · Auto" : ""}
            </span>
          </button>

          <button
            type="button"
            className="clear-selection-button"
            onClick={onOpenSettings}
          >
            Login / Settings
          </button>

          <button
            type="button"
            className="primary-button landing-nav-cta"
            onClick={onEnterDashboard}
          >
            Open Dashboard
            <ArrowRight size={15} />
          </button>
        </div>
      </header>

      <section className="landing-hero">
        <motion.div
          className="landing-hero-copy"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="eyebrow">
            <span className="eyebrow-line" />
            WEMAKEDEVS NIGHT SHIFT HACKATHON 2026
          </div>

          <h1 className="landing-title">
            Your codebase heals
            <span> while you sleep.</span>
          </h1>

          <p className="landing-subtitle">
            NightWatch detects real bugs with SonarQube, prioritizes risk,
            applies Tirion AI fixes on isolated branches, recovers from crashes
            with Omega, and hands you a verified Morning Engineering Report.
          </p>

          <div className="landing-cta-row">
            <button
              type="button"
              className="primary-button landing-primary-cta"
              onClick={onEnterDashboard}
            >
              Launch Control Center
              <ArrowRight size={17} />
            </button>

            <a
              href="https://github.com/gauravirathod0307-png/NightWatch"
              target="_blank"
              rel="noreferrer"
              className="landing-secondary-cta"
            >
              View on GitHub ↗
            </a>
          </div>

          <div className="landing-safety-pills">
            <span>✓ Never modifies main</span>
            <span>✓ Max 2 attempts / issue</span>
            <span>✓ Human approval gate</span>
            <span>✓ Honest verification</span>
          </div>
        </motion.div>

        <motion.div
          className="landing-hero-3d"
          initial={{ opacity: 0, scale: 0.88 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          aria-hidden="true"
        >
          <div className="hero-cube-stage">
            <div className="hero-ring hero-ring-outer" />
            <div className="hero-ring hero-ring-mid" />
            <div className="hero-ring hero-ring-inner" />

            <div className="hero-core-cube">
              <div className="cube-face front"><ShieldCheck size={34} /></div>
              <div className="cube-face back"><Bot size={34} /></div>
              <div className="cube-face right"><Code2 size={34} /></div>
              <div className="cube-face left"><GitBranch size={34} /></div>
              <div className="cube-face top"><Zap size={34} /></div>
              <div className="cube-face bottom"><FileCheck2 size={34} /></div>
            </div>

            <div className="hero-float-badge badge-top">
              <span className="online-dot" />
              SonarQube Live
            </div>
            <div className="hero-float-badge badge-bottom">
              <Zap size={12} />
              Omega Recovery Ready
            </div>
          </div>
        </motion.div>
      </section>

      <section className="landing-features">
        <div className="landing-section-head">
          <h2>End-to-end autonomous pipeline</h2>
          <p>
            Every stage is real, auditable, and designed to recover safely from
            interruptions.
          </p>
        </div>

        <div className="landing-feature-grid">
          {features.map((feat, idx) => (
            <motion.article
              key={feat.title}
              className="landing-feature-card"
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ delay: idx * 0.05, duration: 0.4 }}
            >
              <div className="landing-feature-icon">
                <feat.icon size={19} />
              </div>
              <h3>{feat.title}</h3>
              <p>{feat.desc}</p>
            </motion.article>
          ))}
        </div>
      </section>

      <footer className="landing-footer">
        <span><Moon size={13} /> NIGHTWATCH · MIT LICENSE</span>
        <span>BUILT FOR THE HOURS THAT BUILD BETTER SOFTWARE</span>
      </footer>
    </div>
  );
}
