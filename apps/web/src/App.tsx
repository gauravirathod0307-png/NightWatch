
import { useEffect, useState } from "react";
import { motion } from "framer-motion";

import {
  checkApiHealth,
  getSystemInfo,
  getRepositories,
  type HealthResponse,
  type SystemResponse,
  type RepositoryResponse,
} from "./services/api";

import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Bot,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  Clock3,
  Code2,
  GitBranch,
  LayoutDashboard,
  Moon,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import "./App.css";

// DEMO DATA — will be replaced with SonarQube data later.
const chartData = [
  { day: "Mon", issues: 42 },
  { day: "Tue", issues: 38 },
  { day: "Wed", issues: 35 },
  { day: "Thu", issues: 29 },
  { day: "Fri", issues: 31 },
  { day: "Sat", issues: 23 },
  { day: "Sun", issues: 18 },
];

const issues = [
  {
    title: "Refactor duplicated authentication logic",
    file: "src/auth/session.ts",
    type: "Code Smell",
    severity: "High",
    points: "45 min",
  },
  {
    title: "Remove unused database connection",
    file: "src/db/connection.ts",
    type: "Bug",
    severity: "Medium",
    points: "20 min",
  },
  {
    title: "Improve exception handling",
    file: "src/api/handler.ts",
    type: "Code Smell",
    severity: "Low",
    points: "15 min",
  },
];

const activities = [
  {
    title: "Repository analysis completed",
    detail: "SonarQube analysis · 2 min ago",
    icon: ShieldCheck,
  },
  {
    title: "Technical debt prioritized",
    detail: "Omega Orchestrator · 8 min ago",
    icon: Zap,
  },
  {
    title: "Workflow initialized",
    detail: "NightWatch Worker · 15 min ago",
    icon: Bot,
  },
];

const navigation = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "Repositories", icon: GitBranch },
  { name: "Debt Queue", icon: Code2 },
  { name: "AI Agents", icon: Bot },
  { name: "Activity Logs", icon: Activity },
];

function App() {
  // Navigation state
  const [active, setActive] = useState("Overview");

  // Live backend state
  const [apiHealth, setApiHealth] =
    useState<HealthResponse | null>(null);

  const [systemInfo, setSystemInfo] =
    useState<SystemResponse | null>(null);

  const [repositoryData, setRepositoryData] =
    useState<RepositoryResponse | null>(null);

  const [apiError, setApiError] =
    useState<string | null>(null);

  // Fetch real backend information
  useEffect(() => {
    let mounted = true;

    const loadDashboardData = async () => {
      try {
        const [health, system, repositories] =
          await Promise.all([
            checkApiHealth(),
            getSystemInfo(),
            getRepositories(),
          ]);

        if (mounted) {
          setApiHealth(health);
          setSystemInfo(system);
          setRepositoryData(repositories);
          setApiError(null);
        }
      } catch {
        if (mounted) {
          setApiHealth(null);
          setSystemInfo(null);
          setApiError("Unable to connect to NightWatch API");
        }
      }
    };

    loadDashboardData();

    // Refresh backend information every 10 seconds.
    const interval = setInterval(loadDashboardData, 10000);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  return (
    <div className="app-shell">

      {/* SIDEBAR */}
      <aside className="sidebar">

        <div className="brand">
          <div className="brand-icon">
            <Moon size={21} />
          </div>

          <div>
            <strong>nightwatch</strong>
            <span>OVERNIGHT ENGINEERING</span>
          </div>
        </div>

        <div className="workspace-label">WORKSPACE</div>

        <div className="workspace">
          <div className="workspace-avatar">N</div>

          <div>
            <strong>Night Operations</strong>
            <span>Personal workspace</span>
          </div>

          <ChevronDown size={15} />
        </div>

        <div className="nav-label">PLATFORM</div>

        <nav>
          {navigation.map((item) => (
            <button
              key={item.name}
              className={`nav-item ${
                active === item.name ? "active" : ""
              }`}
              onClick={() => setActive(item.name)}
            >
              <item.icon size={18} />

              <span>{item.name}</span>

              {item.name === "Debt Queue" && (
                <span className="nav-count">12</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">

          <div className="system-card">
            <div className="system-heading">
              <span className="online-dot" />
              SYSTEM STATUS
            </div>

            <strong>
              {systemInfo?.status === "operational"
                ? "API Operational"
                : "Checking API..."}
            </strong>

            <span>
              {systemInfo
                ? `Node ${systemInfo.nodeVersion} · Uptime ${Math.floor(
                    systemInfo.uptimeSeconds / 60
                  )} min`
                : apiError ?? "Connecting to backend..."}
            </span>
          </div>

          <button className="nav-item">
            <Settings size={18} />
            <span>Settings</span>
          </button>

          <div className="profile">
            <div className="profile-avatar">NW</div>

            <div>
              <strong>NightWatch Admin</strong>
              <span>Developer</span>
            </div>

            <Settings size={16} />
          </div>

        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main className="main-content">

        {/* TOP BAR */}
        <header className="topbar">

          <div className="breadcrumb">
            Workspace <span>/</span> <strong>{active}</strong>
          </div>

          <div className="top-actions">

            <div className="environment">
              <span className="online-dot" />

              {apiHealth
                ? "NIGHTWATCH API CONNECTED"
                : apiError ?? "CONNECTING..."}
            </div>

            <button className="icon-button" aria-label="Search">
              <Search size={18} />
            </button>

            <button
              className="icon-button"
              aria-label="Notifications"
            >
              <Bell size={18} />
              <i />
            </button>

            <div className="date-label">18 DEC 2026</div>

          </div>
        </header>

        {/* DASHBOARD */}
        <div className="page-content">

          {/* WELCOME */}
          <motion.div
            className="welcome-row"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
          >

            <div>
              <div className="eyebrow">
                <span className="eyebrow-line" />
                YOUR OVERNIGHT ENGINEERING CREW
              </div>

              <h1>
                Good evening, Engineer <span>?</span>
              </h1>

              <p>
                Your codebase deserves a cleaner morning.
                Here's your operations overview.
              </p>
            </div>

            <button className="primary-button">
              <Plus size={17} />
              Connect repository
            </button>

          </motion.div>

          {/* SECTION HEADING */}
          <div className="section-heading">

            <div>
              <h2>Operations overview</h2>

              <p>
                Live platform metrics{" "}
                <span className="sample-tag">DEMO DATA</span>
              </p>
            </div>

            <button className="period-button">
              Last 7 days
              <ChevronDown size={15} />
            </button>

          </div>

          {/* STATISTICS */}
          <div className="stats-grid">

            {/* REPOSITORIES — LIVE */}
            <motion.div
              className="stat-card"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 }}
            >

              <div className="stat-top">
                <span>Repositories</span>
                <div className="stat-icon cyan">
                  <GitBranch size={19} />
                </div>
              </div>

              <div className="stat-value">
                {repositoryData
                  ? String(repositoryData.total).padStart(2, "0")
                  : "--"}
              </div>

              <div className="stat-foot">
                {repositoryData
                  ? "Connected repositories"
                  : "Loading repository data"}
              </div>

            </motion.div>

            {/* DEMO METRIC */}
            <motion.div
              className="stat-card"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
            >

              <div className="stat-top">
                <span>Debt issues detected</span>
                <div className="stat-icon violet">
                  <AlertTriangle size={19} />
                </div>
              </div>

              <div className="stat-value">124</div>

              <div className="stat-foot">
                Demo metric · Not yet connected
              </div>

            </motion.div>

            {/* DEMO METRIC */}
            <motion.div
              className="stat-card"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
            >

              <div className="stat-top">
                <span>Issues resolved</span>
                <div className="stat-icon green">
                  <CheckCircle2 size={19} />
                </div>
              </div>

              <div className="stat-value">86</div>

              <div className="stat-foot">
                Demo metric · Not yet connected
              </div>

            </motion.div>

            {/* DEMO METRIC */}
            <motion.div
              className="stat-card"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
            >

              <div className="stat-top">
                <span>Time recovered</span>
                <div className="stat-icon amber">
                  <Clock3 size={19} />
                </div>
              </div>

              <div className="stat-value">
                32.5<span className="unit">h</span>
              </div>

              <div className="stat-foot">
                Demo metric · Not yet connected
              </div>

            </motion.div>

          </div>

          {/* CHART AND AGENTS */}
          <div className="content-grid">

            {/* TECHNICAL DEBT CHART */}
            <section className="panel chart-panel">

              <div className="panel-heading">

                <div>
                  <h3>Technical debt trend</h3>
                  <p>Outstanding issues across your repositories</p>
                </div>

                <div className="chart-legend">
                  <span />
                  Open issues
                </div>

              </div>

              <div className="chart-area">

                <ResponsiveContainer width="100%" height="100%">

                  <AreaChart
                    data={chartData}
                    margin={{
                      top: 12,
                      right: 8,
                      left: -18,
                      bottom: 0,
                    }}
                  >

                    <defs>
                      <linearGradient
                        id="debtGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#22d3ee"
                          stopOpacity={0.25}
                        />

                        <stop
                          offset="95%"
                          stopColor="#22d3ee"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>

                    <CartesianGrid
                      stroke="#202b3c"
                      strokeDasharray="3 5"
                      vertical={false}
                    />

                    <XAxis
                      dataKey="day"
                      tick={{ fill: "#8290a5", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />

                    <YAxis
                      tick={{ fill: "#8290a5", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />

                    <Tooltip
                      contentStyle={{
                        background: "#111c2c",
                        border: "1px solid #2b3b50",
                        borderRadius: 10,
                        color: "#fff",
                      }}
                    />

                    <Area
                      type="monotone"
                      dataKey="issues"
                      stroke="#22d3ee"
                      strokeWidth={2.5}
                      fill="url(#debtGradient)"
                    />

                  </AreaChart>

                </ResponsiveContainer>

              </div>
            </section>

            {/* AGENT OPERATIONS — PLACEHOLDER */}
            <section className="panel agent-panel">

              <div className="panel-heading">

                <div>
                  <h3>Agent operations</h3>
                  <p>Your autonomous engineering crew</p>
                </div>

                <span className="live-label">
                  <span className="online-dot" />
                  SYSTEM READY
                </span>

              </div>

              <div className="agent-list">

                <div className="agent-row">
                  <div className="agent-icon cyan">
                    <Bot size={18} />
                  </div>

                  <div className="agent-info">
                    <strong>Omega Orchestrator</strong>
                    <span>Workflow coordinator</span>
                  </div>

                  <span className="status-pill ready">Ready</span>
                </div>

                <div className="agent-row">
                  <div className="agent-icon violet">
                    <Search size={18} />
                  </div>

                  <div className="agent-info">
                    <strong>Debt Analyzer</strong>
                    <span>Issue detection</span>
                  </div>

                  <span className="status-pill ready">Ready</span>
                </div>

                <div className="agent-row">
                  <div className="agent-icon amber">
                    <Code2 size={18} />
                  </div>

                  <div className="agent-info">
                    <strong>Fix Agent</strong>
                    <span>Tirion integration</span>
                  </div>

                  <span className="status-pill idle">Idle</span>
                </div>

                <div className="agent-row">
                  <div className="agent-icon green">
                    <ShieldCheck size={18} />
                  </div>

                  <div className="agent-info">
                    <strong>Verification Agent</strong>
                    <span>Tests and quality gate</span>
                  </div>

                  <span className="status-pill idle">Idle</span>
                </div>

              </div>

              <div className="agent-footer">
                <Activity size={15} />
                Agent integration not yet connected.
              </div>

            </section>

          </div>

          {/* DEBT QUEUE AND ACTIVITY */}
          <div className="bottom-grid">

            {/* DEMO DEBT QUEUE */}
            <section className="panel debt-panel">

              <div className="panel-heading">

                <div>
                  <h3>Priority debt queue</h3>
                  <p>Issues recommended for the next run</p>
                </div>

                <button className="text-button">
                  View all
                  <ArrowUpRight size={14} />
                </button>

              </div>

              <div className="issue-list">

                {issues.map((issue) => (
                  <div className="issue-row" key={issue.title}>

                    <div
                      className={`severity-dot ${issue.severity.toLowerCase()}`}
                    />

                    <div className="issue-info">
                      <strong>{issue.title}</strong>
                      <span>{issue.file}</span>
                    </div>

                    <span className="issue-type">{issue.type}</span>

                    <span
                      className={`severity-label ${issue.severity.toLowerCase()}`}
                    >
                      {issue.severity}
                    </span>

                    <span className="estimate">{issue.points}</span>

                  </div>
                ))}

              </div>

            </section>

            {/* DEMO ACTIVITY */}
            <section className="panel activity-panel">

              <div className="panel-heading">

                <div>
                  <h3>Recent activity</h3>
                  <p>Latest platform events</p>
                </div>

                <button className="icon-button">
                  <Terminal size={17} />
                </button>

              </div>

              <div className="activity-list">

                {activities.map((event) => (
                  <div className="activity-row" key={event.title}>

                    <div className="activity-icon">
                      <event.icon size={16} />
                    </div>

                    <div>
                      <strong>{event.title}</strong>
                      <span>{event.detail}</span>
                    </div>

                  </div>
                ))}

              </div>

              <div className="activity-footer">
                <CircleDot size={13} />
                Demo activity · Live events not connected
              </div>

            </section>

          </div>

          {/* FOOTER */}
          <footer className="footer">

            <span>
              <Moon size={13} />
              NIGHTWATCH
              <span className="footer-separator">·</span>
              BUILT FOR THE HOURS THAT BUILD BETTER SOFTWARE
            </span>

            <span>
              <Zap size={13} />
              MIDNIGHT OPERATIONS
            </span>

          </footer>

        </div>
      </main>
    </div>
  );
}

export default App;
