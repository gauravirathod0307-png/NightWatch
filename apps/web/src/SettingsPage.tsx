import { useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CheckCircle2,
  LogIn,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  UserPlus,
  Zap,
} from "lucide-react";
import type { SystemResponse } from "./services/api";

export interface LocalUserProfile {
  name: string;
  email: string;
  role: string;
}

interface SettingsPageProps {
  themePreference: "auto" | "light" | "dark";
  resolvedTheme: "light" | "dark";
  onChangeTheme: (pref: "auto" | "light" | "dark") => void;
  systemInfo: SystemResponse | null;
  user: LocalUserProfile | null;
  onLogin: (profile: LocalUserProfile) => void;
  onLogout: () => void;
  onBack: () => void;
}

export function SettingsPage({
  themePreference,
  resolvedTheme,
  onChangeTheme,
  systemInfo,
  user,
  onLogin,
  onLogout,
  onBack,
}: SettingsPageProps) {
  const [authTab, setAuthTab] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthError(null);
    setAuthNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setAuthError("Please enter a valid email address.");
      return;
    }

    if (password.length < 4) {
      setAuthError("Password must be at least 4 characters.");
      return;
    }

    const displayName =
      authTab === "signup"
        ? name.trim() || trimmedEmail.split("@")[0]
        : trimmedEmail.split("@")[0];

    onLogin({
      name: displayName,
      email: trimmedEmail,
      role: authTab === "signup" ? "Engineer" : "Developer",
    });

    setAuthNotice(
      authTab === "signup"
        ? `Workspace account created locally for ${displayName}.`
        : `Signed in locally as ${displayName}.`
    );
    setPassword("");
  };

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

          <div className="eyebrow" style={{ marginTop: 14 }}>
            <span className="eyebrow-line" />
            WORKSPACE SETTINGS &amp; ACCOUNT
          </div>

          <h1>Settings</h1>
          <p className="settings-subtitle">
            Manage your local workspace account, automatic day/night theme, and
            NightWatch platform details.
          </p>
        </div>

        <div className="nightwatch-orb-scene" aria-hidden="true">
          <div className="orb-ring orb-ring-1" />
          <div className="orb-ring orb-ring-2" />
          <div className="orb-ring orb-ring-3" />
          <div className="orb-core">
            {resolvedTheme === "light" ? <Sun size={20} /> : <Moon size={20} />}
          </div>
        </div>
      </div>

      <div className="settings-grid">
        <motion.section
          className="panel settings-card"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.06 }}
        >
          <div className="panel-heading">
            <div>
              <h3>Account Access</h3>
              <p>Sign in or create your local workspace profile.</p>
            </div>
            <span className="quality-gate-pill ok">
              {user ? "SIGNED IN" : "GUEST"}
            </span>
          </div>

          {user ? (
            <div className="settings-signed-in">
              <div className="settings-user-card">
                <div className="profile-avatar settings-avatar-lg">
                  {user.name.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <strong>{user.name}</strong>
                  <span>{user.email}</span>
                  <small>{user.role} · Stored locally in browser</small>
                </div>
              </div>

              {authNotice && (
                <div className="settings-notice">
                  <CheckCircle2 size={14} />
                  <span>{authNotice}</span>
                </div>
              )}

              <button
                type="button"
                className="clear-selection-button settings-logout-btn"
                onClick={() => {
                  onLogout();
                  setAuthNotice(null);
                }}
              >
                <LogOut size={14} />
                Sign out
              </button>
            </div>
          ) : (
            <>
              <div className="settings-auth-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "login"}
                  className={`settings-auth-tab ${
                    authTab === "login" ? "active" : ""
                  }`}
                  onClick={() => {
                    setAuthTab("login");
                    setAuthError(null);
                    setAuthNotice(null);
                  }}
                >
                  <LogIn size={14} />
                  Login
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "signup"}
                  className={`settings-auth-tab ${
                    authTab === "signup" ? "active" : ""
                  }`}
                  onClick={() => {
                    setAuthTab("signup");
                    setAuthError(null);
                    setAuthNotice(null);
                  }}
                >
                  <UserPlus size={14} />
                  Sign Up
                </button>
              </div>

              <form className="settings-auth-form" onSubmit={handleSubmit}>
                {authTab === "signup" && (
                  <label className="settings-field">
                    <span>Full Name</span>
                    <input
                      type="text"
                      placeholder="Gaurav Rathod"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                )}

                <label className="settings-field">
                  <span>Email Address</span>
                  <input
                    type="email"
                    placeholder="engineer@nightwatch.dev"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </label>

                <label className="settings-field">
                  <span>Password</span>
                  <input
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </label>

                {authError && (
                  <div className="repository-inline-error" role="alert">
                    <span>{authError}</span>
                  </div>
                )}

                <button type="submit" className="primary-button settings-submit">
                  {authTab === "login" ? (
                    <>
                      <LogIn size={15} />
                      Sign in to workspace
                    </>
                  ) : (
                    <>
                      <UserPlus size={15} />
                      Create workspace account
                    </>
                  )}
                </button>

                <p className="settings-honest-note">
                  Local workspace profile stored in your browser (production
                  GitHub OAuth / database auth connects in deployment).
                </p>
              </form>
            </>
          )}
        </motion.section>

        <div className="settings-right-col">
          <motion.section
            className="panel settings-card"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.12 }}
          >
            <div className="panel-heading">
              <div>
                <h3>Day &amp; Night Theme</h3>
                <p>
                  Auto switches to Morning Light (06:00–17:59) and Obsidian
                  Night (18:00–05:59).
                </p>
              </div>
            </div>

            <div className="settings-theme-options">
              {[
                { id: "auto", label: "Auto (Time)", icon: Zap },
                { id: "light", label: "Morning Light", icon: Sun },
                { id: "dark", label: "Obsidian Night", icon: Moon },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`settings-theme-pill ${
                    themePreference === opt.id ? "active" : ""
                  }`}
                  onClick={() =>
                    onChangeTheme(opt.id as "auto" | "light" | "dark")
                  }
                >
                  <opt.icon size={14} />
                  {opt.label}
                </button>
              ))}
            </div>
          </motion.section>

          <motion.section
            className="panel settings-card"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.18 }}
          >
            <div className="panel-heading">
              <div>
                <h3>About NightWatch</h3>
                <p>WeMakeDevs Night Shift Hackathon 2026</p>
              </div>
              <ShieldCheck size={18} color="#10b981" />
            </div>

            <p className="settings-about-text">
              NightWatch is an autonomous overnight software maintenance
              platform. It connects GitHub repositories, scans source code with{" "}
              <strong>SonarQube</strong>, prioritizes bugs &amp; vulnerabilities,
              executes <strong>Tirion</strong> coding agents on isolated Git
              branches, orchestrates durable recovery with{" "}
              <strong>Omega</strong>, verifies production builds, and generates
              honest <strong>Morning Engineering Reports</strong>.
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

            <div className="settings-links">
              <a
                href="https://github.com/gauravirathod0307-png/NightWatch"
                target="_blank"
                rel="noreferrer"
                className="selected-github-link"
              >
                GitHub Repository ↗
              </a>
            </div>
          </motion.section>
        </div>
      </div>
    </motion.div>
  );
}
