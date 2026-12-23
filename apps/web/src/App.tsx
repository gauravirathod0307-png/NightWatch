import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";

import {
  checkApiHealth,
  getSystemInfo,
  getRepositories,
  lookupRepositoryByUrl,
  getSonarQubeStatus,
  getSonarQubeAnalysis,
  createSonarQubeProject,
  scanRepositoryWithSonarQube,
  getSonarScanStatus,
  getPriorityQueue,
  updateIssueStatus,
  getTirionStatus,
  getTirionRuns,
  runTirionFix,
  getOmegaStatus,
  getOmegaWorkflows,
  startOmegaWorkflow,
  resumeOmegaWorkflow,
  getLatestVerification,
  runVerification,
  getLatestMorningReport,
  generateMorningReport,
  type HealthResponse,
  type SystemResponse,
  type Repository,
  type RepositoryResponse,
  type SonarQubeStatusResponse,
  type SonarQubeAnalysisResponse,
  type PriorityQueueResponse,
  type TrackedIssueStatus,
  type TirionStatusResponse,
  type TirionRunRecord,
  type OmegaStatusResponse,
  type OmegaWorkflow,
  type VerificationResult,
  type MorningReport,
} from "./services/api";

import {
  Activity,
  AlertTriangle,
  Bell,
  Bot,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  Clock3,
  Code2,
  GitBranch,
  LayoutDashboard,
  Link2,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Terminal,
  X,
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

import { LandingPage } from "./LandingPage";
import { RepositoriesPage } from "./RepositoriesPage";
import nightwatchLogo from "./assets/nightforge-moon-logo.png";
import { DebtQueuePage } from "./DebtQueuePage";
import { SettingsPage } from "./SettingsPage";
import { AICompanion } from "./components/companion/AICompanion";
import { RouteTransitionBar } from "./components/common/RouteTransitionBar";
import { MorningReportModal } from "./components/common/MorningReportModal";
import "./App.css";
import "./styles/command-center.css";
import "./styles/cartoon-theme.css";

const navigation = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "Repositories", icon: GitBranch },
  { name: "Debt Queue", icon: Code2 },
  { name: "Activity Logs", icon: Activity },
];

const CONNECTED_REPO_STORAGE_KEY = "nightwatch.connectedRepository";

function readStoredRepository(): Repository | null {
  try {
    const raw = window.localStorage.getItem(CONNECTED_REPO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Repository>;
    if (
      typeof parsed.id === "number" &&
      typeof parsed.fullName === "string" &&
      typeof parsed.name === "string" &&
      typeof parsed.owner === "string" &&
      typeof parsed.url === "string"
    ) {
      return parsed as Repository;
    }
    return null;
  } catch {
    return null;
  }
}

function deriveSonarProjectKey(repo: Repository): string {
  return `${repo.owner}_${repo.name}`;
}

function formatTechnicalDebt(minutes: number): string {
  if (!minutes || minutes <= 0) return "0 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining > 0 ? `${hours}h ${remaining}m` : `${hours}h`;
}

function formatIssueType(type: string): string {
  switch (type.toUpperCase()) {
    case "BUG":
      return "Bug";
    case "VULNERABILITY":
      return "Vulnerability";
    case "CODE_SMELL":
      return "Code Smell";
    case "SECURITY_HOTSPOT":
      return "Security Hotspot";
    default:
      return type;
  }
}

interface AppNotification {
  id: string;
  type: "success" | "error" | "info";
  title: string;
  message: string;
  time: string;
  read: boolean;
}

function getAutoThemeForHour(hour: number): "light" | "dark" {
  // Daytime (06:00 – 17:59) -> Morning Light theme; Night (18:00 – 05:59) -> Obsidian Night theme
  return hour >= 6 && hour < 18 ? "light" : "dark";
}

function App() {
  // Navigation state
  const [active, setActive] = useState("Overview");
  const [showLanding, setShowLanding] = useState<boolean>(true);
  const [isCompanionOpen, setIsCompanionOpen] = useState<boolean>(false);
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>("");
  const [isMorningReportOpen, setIsMorningReportOpen] = useState<boolean>(false);
  const [repoHistory, setRepoHistory] = useState<Repository[]>(() => {
    try {
      const raw = window.localStorage.getItem("nightwatch.repoHistory");
      return raw ? (JSON.parse(raw) as Repository[]) : [];
    } catch {
      return [];
    }
  });
  const [savedIssueStatuses, setSavedIssueStatuses] = useState<
    Record<string, TrackedIssueStatus>
  >({});

  // Automatic Day/Night theme (with optional manual override)
  const [themePreference, setThemePreference] = useState<
    "auto" | "light" | "dark"
  >("auto");
  const [autoTheme, setAutoTheme] = useState<"light" | "dark">(() =>
    getAutoThemeForHour(new Date().getHours())
  );
  const resolvedTheme: "light" | "dark" =
    themePreference === "auto" ? autoTheme : themePreference;

  useEffect(() => {
    const updateAutoTheme = () => {
      setAutoTheme(getAutoThemeForHour(new Date().getHours()));
    };
    const timer = window.setInterval(updateAutoTheme, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const cycleThemePreference = () => {
    setThemePreference((prev) =>
      prev === "auto" ? (autoTheme === "light" ? "dark" : "light") : "auto"
    );
  };

  // Pure star particle trail cursor (no circle or dot around pointer)

  // Live backend state
  const [apiHealth, setApiHealth] =
    useState<HealthResponse | null>(null);

  const [systemInfo, setSystemInfo] =
    useState<SystemResponse | null>(null);

  // GitHub repository data (fetched from real backend API)
  const [repositoryData, setRepositoryData] =
    useState<RepositoryResponse | null>(null);

  const [repositoriesLoading, setRepositoriesLoading] =
    useState<boolean>(true);

  const [repositoriesError, setRepositoriesError] =
    useState<string | null>(null);

  // Repository picker modal state
  const [isRepoModalOpen, setIsRepoModalOpen] =
    useState<boolean>(false);

  const [repoModalTab, setRepoModalTab] =
    useState<"url" | "account">("url");

  const [repoUrlInput, setRepoUrlInput] = useState<string>("");
  const [repoLookupLoading, setRepoLookupLoading] = useState<boolean>(false);
  const [repoLookupError, setRepoLookupError] = useState<string | null>(null);

  const [repoSearch, setRepoSearch] = useState<string>("");

  // Only the repository the user explicitly connected for analysis
  const [connectedRepository, setConnectedRepository] =
    useState<Repository | null>(() => readStoredRepository());

  const filteredRepositories =
    repositoryData?.repositories.filter((repo) => {
      const query = repoSearch.trim().toLowerCase();
      if (!query) return true;
      return (
        repo.name.toLowerCase().includes(query) ||
        repo.owner.toLowerCase().includes(query) ||
        (repo.description ?? "").toLowerCase().includes(query) ||
        (repo.language ?? "").toLowerCase().includes(query)
      );
    }) ?? [];

  const [apiError, setApiError] =
    useState<string | null>(null);

  // Live SonarQube state
  const [sonarStatus, setSonarStatus] =
    useState<SonarQubeStatusResponse | null>(null);

  const [sonarAnalysis, setSonarAnalysis] =
    useState<SonarQubeAnalysisResponse | null>(null);

  const [sonarProjectKeyInput, setSonarProjectKeyInput] =
    useState<string>("");

  const [sonarLoading, setSonarLoading] = useState<boolean>(true);
  const [sonarError, setSonarError] = useState<string | null>(null);
  const [sonarCreatingProject, setSonarCreatingProject] =
    useState<boolean>(false);
  const [sonarScanning, setSonarScanning] = useState<boolean>(false);
  const [sonarNotice, setSonarNotice] = useState<string | null>(null);
  const autoScanAttemptedRef = useRef<Set<string>>(new Set());
  const scanPollTimerRef = useRef<number | null>(null);
  const activeScanProjectKeyRef = useRef<string | null>(null);

  // Phase 3: Prioritized issue queue state
  const [priorityQueue, setPriorityQueue] =
    useState<PriorityQueueResponse | null>(null);
  const [updatingIssueKey, setUpdatingIssueKey] = useState<string | null>(null);

  // Phase 4: Tirion coding agent state
  const [tirionStatus, setTirionStatus] =
    useState<TirionStatusResponse | null>(null);
  const [tirionRuns, setTirionRuns] = useState<TirionRunRecord[]>([]);
  const [fixingIssueKey, setFixingIssueKey] = useState<string | null>(null);
  const [tirionMessage, setTirionMessage] = useState<string | null>(null);
  const [tirionError, setTirionError] = useState<string | null>(null);

  const loadTirionInfo = useCallback(async () => {
    try {
      const [status, runsData] = await Promise.all([
        getTirionStatus(),
        getTirionRuns(),
      ]);
      setTirionStatus(status);
      setTirionRuns(runsData.runs);
    } catch {
      setTirionStatus(null);
    }
  }, []);

  const handleRunTirionFix = async (issueKey: string) => {
    const projectKey = priorityQueue?.projectKey || sonarAnalysis?.projectKey;
    if (!projectKey) return;

    setFixingIssueKey(issueKey);
    setTirionMessage(null);
    setTirionError(null);

    try {
      const run = await runTirionFix({ projectKey, issueKey });
      setTirionRuns((prev) => [run, ...prev.filter((r) => r.runId !== run.runId)]);
      setTirionMessage(
        `Tirion finished attempt ${run.attemptNumber}/${run.maxAttempts} on branch ${run.branchName} (${run.status}).`
      );
      pushNotification(
        "success",
        "Tirion fix completed",
        `${run.file} fixed on branch ${run.branchName} (${run.status}).`
      );
      await loadSonarQubeData(projectKey);
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Unable to run Tirion fix agent.";
      setTirionError(msg);
      pushNotification("error", "Tirion fix failed", msg);
    } finally {
      setFixingIssueKey(null);
      void loadTirionInfo();
    }
  };

  const stopScanPolling = useCallback(() => {
    if (scanPollTimerRef.current !== null) {
      window.clearInterval(scanPollTimerRef.current);
      scanPollTimerRef.current = null;
    }
    activeScanProjectKeyRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      stopScanPolling();
    };
  }, [stopScanPolling]);

  const loadSonarQubeData = useCallback(
    async (
      projectKeyOverride?: string,
      options?: { preserveNotice?: boolean }
    ): Promise<
      "analyzed" | "not_analyzed" | "not_found" | "not_connected" | "error"
    > => {
      setSonarLoading(true);
      setSonarError(null);
      if (!options?.preserveNotice) {
        setSonarNotice(null);
      }
      setSonarAnalysis(null);
      setPriorityQueue(null);

      try {
        const status = await getSonarQubeStatus();
        setSonarStatus(status);

        if (!status.connected) {
          setSonarError(status.message);
          return "not_connected";
        }

        const keyToFetch =
          projectKeyOverride?.trim() || status.defaultProjectKey || "";

        if (!keyToFetch) {
          setSonarError(
            "Connected to SonarQube, but no project key is set. Add SONAR_PROJECT_KEY to .env or enter one below."
          );
          return "not_connected";
        }

        setSonarProjectKeyInput(keyToFetch);

        const [analysis, queueData] = await Promise.all([
          getSonarQubeAnalysis(keyToFetch),
          getPriorityQueue(keyToFetch),
        ]);
        setSonarAnalysis(analysis);
        setPriorityQueue(queueData);
        return analysis.analyzed ? "analyzed" : "not_analyzed";
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to fetch SonarQube analysis.";
        setSonarError(message);
        return message.toLowerCase().includes("not found")
          ? "not_found"
          : "error";
      } finally {
        setSonarLoading(false);
      }
    },
    []
  );

  const pollScanUntilDone = useCallback(
    (projectKey: string) => {
      stopScanPolling();
      activeScanProjectKeyRef.current = projectKey;
      setSonarScanning(true);

      const checkOnce = async () => {
        try {
          const { scan } = await getSonarScanStatus(projectKey);
          if (activeScanProjectKeyRef.current !== projectKey) return;

          if (!scan) {
            return;
          }

          if (scan.status === "running") {
            setSonarNotice(
              scan.message || "Running automatic SonarQube analysis..."
            );
            return;
          }

          stopScanPolling();
          setSonarScanning(false);

          if (scan.status === "completed") {
            setSonarError(null);
            setSonarNotice(
              "SonarQube analysis finished. Live issues and Quality Gate loaded."
            );
            await loadSonarQubeData(projectKey, { preserveNotice: true });
          } else {
            setSonarNotice(null);
            setSonarError(
              scan.error || scan.message || "SonarQube scan failed."
            );
          }
        } catch {
          // Keep polling on transient network blips.
        }
      };

      void checkOnce();
      scanPollTimerRef.current = window.setInterval(() => {
        void checkOnce();
      }, 3000);
    },
    [loadSonarQubeData, stopScanPolling]
  );

  const issueStatusMap: Record<string, TrackedIssueStatus> = {
    ...Object.fromEntries(
      (priorityQueue?.queue ?? []).map((item) => [item.key, item.trackedStatus])
    ),
    ...savedIssueStatuses,
  };

  const handleRemoveFromHistory = (repoId: number) => {
    setRepoHistory((prev) => {
      const next = prev.filter((item) => item.id !== repoId);
      try {
        window.localStorage.setItem(
          "nightwatch.repoHistory",
          JSON.stringify(next)
        );
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleIssueStatusChange = async (
    issueKey: string,
    newStatus: TrackedIssueStatus
  ): Promise<boolean> => {
    setUpdatingIssueKey(issueKey);
    try {
      const response = await updateIssueStatus(issueKey, newStatus);
      setSavedIssueStatuses((prev) => ({
        ...prev,
        [issueKey]: newStatus,
      }));
      setPriorityQueue((prev) =>
        prev
          ? {
              ...prev,
              queue: prev.queue.map((item) =>
                item.key === issueKey
                  ? { ...item, trackedStatus: newStatus }
                  : item
              ),
            }
          : prev
      );
      if (newStatus === "approved" && response.merge) {
        pushNotification(
          response.merge.merged ? "success" : "info",
          response.merge.merged ? "Merged into main" : "Approved (merge note)",
          response.merge.message
        );
      }

      if (newStatus === "approved" || newStatus === "skipped") {
        const reportProjectKey =
          priorityQueue?.projectKey ||
          sonarAnalysis?.projectKey ||
          sonarProjectKeyInput.trim() ||
          undefined;
        setGeneratingReport(true);
        try {
          const refreshedReport = await generateMorningReport(reportProjectKey);
          setMorningReport(refreshedReport);
          if (newStatus === "approved") setIsMorningReportOpen(true);
        } catch (reportError) {
          const message =
            reportError instanceof Error
              ? reportError.message
              : "Unable to refresh the morning report.";
          pushNotification(
            "error",
            newStatus === "approved"
              ? "Issue approved; report refresh failed"
              : "Issue rejected; report refresh failed",
            message
          );
        } finally {
          setGeneratingReport(false);
        }
      }
      return true;
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Unable to update issue status.";
      setSonarError(msg);
      pushNotification("error", "Status update failed", msg);
      return false;
    } finally {
      setUpdatingIssueKey(null);
    }
  };

  const handleCreateSonarQubeProject = async () => {
    if (!connectedRepository) return;

    const projectKey =
      sonarProjectKeyInput.trim() ||
      deriveSonarProjectKey(connectedRepository);

    setSonarCreatingProject(true);
    setSonarError(null);
    setSonarNotice(null);

    try {
      const result = await createSonarQubeProject({
        projectKey,
        name: connectedRepository.name,
        visibility: connectedRepository.visibility,
      });

      setSonarNotice(result.message);
      await loadSonarQubeData(result.projectKey);
    } catch (error) {
      setSonarError(
        error instanceof Error
          ? error.message
          : "Unable to create SonarQube project."
      );
    } finally {
      setSonarCreatingProject(false);
    }
  };

  const startRepositoryScan = useCallback(
    async (repo: Repository, projectKey: string) => {
      autoScanAttemptedRef.current.add(projectKey);
      setSonarScanning(true);
      setSonarError(null);
      setSonarNotice(
        `Starting automatic SonarQube analysis for ${repo.fullName}...`
      );

      try {
        const record = await scanRepositoryWithSonarQube({
          repoUrl: repo.url,
          projectKey,
          name: repo.name,
          visibility: repo.visibility,
          async: true,
        });
        if (record.status === "completed") {
          setSonarScanning(false);
          setSonarNotice(
            "SonarQube analysis finished. Live issues and Quality Gate loaded."
          );
          await loadSonarQubeData(projectKey, { preserveNotice: true });
          return;
        }
        if (record.status === "failed") {
          setSonarScanning(false);
          setSonarNotice(null);
          setSonarError(record.error || record.message);
          return;
        }
        setSonarNotice(record.message);
        pollScanUntilDone(projectKey);
      } catch (error) {
        setSonarScanning(false);
        setSonarNotice(null);
        setSonarError(
          error instanceof Error
            ? error.message
            : "Unable to scan repository with SonarQube."
        );
      }
    },
    [loadSonarQubeData, pollScanUntilDone]
  );

  const handleScanRepository = async () => {
    if (!connectedRepository) return;

    const projectKey =
      sonarProjectKeyInput.trim() ||
      deriveSonarProjectKey(connectedRepository);

    await startRepositoryScan(connectedRepository, projectKey);
  };

  const handleConnectRepository = (repository: Repository) => {
    setConnectedRepository(repository);
    try {
      window.localStorage.setItem(
        CONNECTED_REPO_STORAGE_KEY,
        JSON.stringify(repository)
      );
    } catch {
      // Ignore storage errors
    }
    setIsRepoModalOpen(false);
    setRepoSearch("");
    setRepoLookupError(null);
  };

  const handleDisconnectRepository = () => {
    setConnectedRepository(null);
    try {
      window.localStorage.removeItem(CONNECTED_REPO_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleConnectByUrl = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    const trimmed = repoUrlInput.trim();
    if (!trimmed) {
      setRepoLookupError(
        "Paste a GitHub repository URL (e.g. https://github.com/owner/repo) or owner/repo."
      );
      return;
    }

    setRepoLookupLoading(true);
    setRepoLookupError(null);

    try {
      const result = await lookupRepositoryByUrl(trimmed);
      handleConnectRepository(result.repository);
      setRepoUrlInput("");
    } catch (error) {
      setRepoLookupError(
        error instanceof Error
          ? error.message
          : "Unable to find that GitHub repository."
      );
    } finally {
      setRepoLookupLoading(false);
    }
  };

  const openRepoModal = () => {
    setRepoLookupError(null);
    setIsRepoModalOpen(true);
  };

  // Fetch GitHub repositories from the backend API
  const loadRepositories = useCallback(async () => {
    setRepositoriesLoading(true);
    setRepositoriesError(null);

    try {
      const repositories = await getRepositories();
      setRepositoryData(repositories);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to load repositories from GitHub.";
      setRepositoriesError(message);
    } finally {
      setRepositoriesLoading(false);
    }
  }, []);

  // Fetch real backend health and system status every 10 seconds
  useEffect(() => {
    let mounted = true;

    const loadSystemStatus = async () => {
      try {
        const [health, system] = await Promise.all([
          checkApiHealth(),
          getSystemInfo(),
        ]);

        if (mounted) {
          setApiHealth(health);
          setSystemInfo(system);
          setApiError(null);
        }
      } catch {
        if (mounted) {
          setApiHealth(null);
          setSystemInfo(null);
          setApiError("Unable to connect to NightForge API");
        }
      }
    };

    loadSystemStatus();

    const interval = setInterval(loadSystemStatus, 10000);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  // Fetch GitHub repositories once on load (use Refresh button to reload)
  useEffect(() => {
    void loadRepositories();
  }, [loadRepositories]);

  // Fetch SonarQube status and analysis for the connected repository,
  // and automatically start a SonarQube scan if it hasn't been analyzed yet.
  useEffect(() => {
    let cancelled = false;
    stopScanPolling();
    setSonarScanning(false);

    const projectKey = connectedRepository
      ? deriveSonarProjectKey(connectedRepository)
      : undefined;

    const run = async () => {
      const outcome = await loadSonarQubeData(projectKey);
      if (cancelled || !connectedRepository || !projectKey) return;

      try {
        const { scan } = await getSonarScanStatus(projectKey);
        if (cancelled) return;
        if (scan?.status === "running") {
          setSonarError(null);
          setSonarNotice(scan.message);
          pollScanUntilDone(projectKey);
          return;
        }
      } catch {
        // Proceed with auto-scan check.
      }

      if (
        (outcome === "not_found" || outcome === "not_analyzed") &&
        !autoScanAttemptedRef.current.has(projectKey)
      ) {
        await startRepositoryScan(connectedRepository, projectKey);
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [
    connectedRepository,
    loadSonarQubeData,
    pollScanUntilDone,
    startRepositoryScan,
    stopScanPolling,
  ]);

  // Phase 5: Omega orchestrator state
  const [omegaStatus, setOmegaStatus] =
    useState<OmegaStatusResponse | null>(null);
  const [omegaWorkflows, setOmegaWorkflows] = useState<OmegaWorkflow[]>([]);
  const [omegaRunning, setOmegaRunning] = useState<boolean>(false);
  const [omegaError, setOmegaError] = useState<string | null>(null);

  // Phase 7: Verification & Morning Engineering Report state
  const [latestVerification, setLatestVerification] =
    useState<VerificationResult | null>(null);
  const [morningReport, setMorningReport] = useState<MorningReport | null>(null);
  const [verifying, setVerifying] = useState<boolean>(false);
  const [generatingReport, setGeneratingReport] = useState<boolean>(false);
  const [verificationError, setVerificationError] = useState<string | null>(
    null
  );

  // Live notification center & toast alerts
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState<boolean>(false);
  const [activeToast, setActiveToast] = useState<AppNotification | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const pushNotification = useCallback(
    (type: AppNotification["type"], title: string, message: string) => {
      const note: AppNotification = {
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        title,
        message,
        time: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        read: false,
      };
      setNotifications((prev) => [note, ...prev].slice(0, 20));
      setActiveToast(note);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => {
        setActiveToast(null);
      }, 4500);
    },
    []
  );

  const unreadNotificationsCount = notifications.filter((n) => !n.read).length;

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  // UI filter for bug & debt queue
  // (issue filters live on the dedicated Debt Queue page)

  const loadVerificationAndReport = useCallback(async () => {
    try {
      const [verData, repData] = await Promise.all([
        getLatestVerification(),
        getLatestMorningReport(),
      ]);
      setLatestVerification(verData.verification);
      setMorningReport(repData.report);
    } catch {
      // Keep null if backend doesn't have saved artifacts yet
    }
  }, []);

  const handleRunVerification = async () => {
    const projectKey =
      priorityQueue?.projectKey ||
      sonarAnalysis?.projectKey ||
      sonarProjectKeyInput.trim() ||
      undefined;
    setVerifying(true);
    setVerificationError(null);
    try {
      const result = await runVerification(projectKey);
      setLatestVerification(result);
      pushNotification(
        result.passed ? "success" : "info",
        result.passed ? "Verification passed" : "Verification completed",
        result.summary
      );
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Unable to run automated verification.";
      setVerificationError(msg);
      pushNotification("error", "Verification failed", msg);
    } finally {
      setVerifying(false);
    }
  };

  const handleGenerateMorningReport = async () => {
    const projectKey =
      priorityQueue?.projectKey ||
      sonarAnalysis?.projectKey ||
      sonarProjectKeyInput.trim() ||
      undefined;
    setGeneratingReport(true);
    setVerificationError(null);
    try {
      const report = await generateMorningReport(projectKey);
      setMorningReport(report);
      setIsMorningReportOpen(true);
      pushNotification(
        "success",
        "Morning report ready",
        `Generated ${report.reportId} (${report.fixedFixes?.length ?? 0} fix diff(s), QG: ${report.qualityGateStatus}).`
      );
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Unable to generate morning report.";
      setVerificationError(msg);
      pushNotification("error", "Morning report failed", msg);
    } finally {
      setGeneratingReport(false);
    }
  };

  const scrollToSection = (navName: string) => {
    setActive(navName);
    const idMap: Record<string, string> = {
      Overview: "overview",
      Repositories: "repositories",
      "Debt Queue": "debt-queue",
      "AI Agents": "agents",
      "Activity Logs": "activity",
    };
    const targetId = idMap[navName];
    if (!targetId) return;
    const element = document.getElementById(targetId);
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const solvedTotalCount = (priorityQueue?.queue ?? []).filter(
    (item) => (issueStatusMap[item.key] ?? item.trackedStatus) === "approved"
  ).length;
  const unsolvedTotalCount = Math.max(
    0,
    (priorityQueue?.queue.length ?? sonarAnalysis?.totalIssues ?? 0) -
      solvedTotalCount
  );

  const liveDebtTrendData = Array.from({ length: 7 }, (_, idx) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - idx));
    const isoDay = date.toISOString().slice(0, 10);
    const label = date.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
    });

    const fixedOnDay = tirionRuns.filter(
      (r) =>
        (r.completedAt ?? r.startedAt).slice(0, 10) === isoDay &&
        (r.status === "awaiting_verification" || r.exitCode === 0)
    ).length;

    const wfOnDay = omegaWorkflows.filter(
      (w) => w.createdAt.slice(0, 10) === isoDay
    ).length;

    const isToday = idx === 6;
    return {
      day: label,
      unsolved: isToday ? unsolvedTotalCount : wfOnDay,
      solved: isToday ? Math.max(solvedTotalCount, fixedOnDay) : fixedOnDay,
    };
  });

  const awaitingApprovalQueueIssues = (priorityQueue?.queue ?? []).filter(
    (issue) => {
      const effectiveStatus = issueStatusMap[issue.key] ?? issue.trackedStatus;
      if (effectiveStatus === "approved" || effectiveStatus === "skipped") {
        return false;
      }
      const hasSuccessfulFix = tirionRuns.some(
        (r) =>
          r.issueKey === issue.key &&
          (r.exitCode === 0 || r.status === "awaiting_verification")
      );
      return (
        issue.requiresHumanApproval ||
        effectiveStatus === "awaiting_approval" ||
        hasSuccessfulFix
      );
    }
  );

  const liveActivities = [
    ...tirionRuns.slice(0, 4).map((run) => ({
      id: run.runId,
      title: `Tirion ${run.status === "failed" ? "attempt failed" : "fix run"} · ${run.file}`,
      detail: `${run.rule} · Attempt ${run.attemptNumber}/${run.maxAttempts} · ${run.branchName}`,
      icon: Code2,
    })),
    ...omegaWorkflows.slice(0, 3).map((wf) => ({
      id: wf.workflowId,
      title: `Omega workflow ${wf.status}`,
      detail: `${wf.projectKey} · ${wf.mode} mode · ${wf.workflowId}`,
      icon: Bot,
    })),
    ...(morningReport
      ? [
          {
            id: morningReport.reportId,
            title: "Morning Engineering Report generated",
            detail: `${morningReport.projectKey} · QG: ${morningReport.qualityGateStatus}`,
            icon: ShieldCheck,
          },
        ]
      : []),
  ].slice(0, 6);

  const loadOmegaInfo = useCallback(async () => {
    try {
      const [status, workflowsData] = await Promise.all([
        getOmegaStatus(),
        getOmegaWorkflows(),
      ]);
      setOmegaStatus(status);
      setOmegaWorkflows(workflowsData.workflows);
    } catch {
      setOmegaStatus(null);
    }
  }, []);

  const handleStartOmegaPlan = async () => {
    const projectKey =
      priorityQueue?.projectKey ||
      sonarAnalysis?.projectKey ||
      sonarProjectKeyInput.trim();
    if (!projectKey) {
      setOmegaError("Connect a repository or enter a SonarQube project key first.");
      return;
    }

    setOmegaRunning(true);
    setOmegaError(null);
    try {
      const result = await startOmegaWorkflow({ projectKey, mode: "plan" });
      setOmegaWorkflows((prev) => [
        result.workflow,
        ...prev.filter((w) => w.workflowId !== result.workflow.workflowId),
      ]);
    } catch (error) {
      setOmegaError(
        error instanceof Error
          ? error.message
          : "Unable to start Omega workflow."
      );
    } finally {
      setOmegaRunning(false);
      void loadOmegaInfo();
    }
  };

  const handleResumeOmegaWorkflow = async (workflowId: string) => {
    setOmegaRunning(true);
    setOmegaError(null);
    try {
      const workflow = await resumeOmegaWorkflow(workflowId);
      setOmegaWorkflows((prev) => [
        workflow,
        ...prev.filter((w) => w.workflowId !== workflow.workflowId),
      ]);
    } catch (error) {
      setOmegaError(
        error instanceof Error
          ? error.message
          : "Unable to resume Omega workflow."
      );
    } finally {
      setOmegaRunning(false);
      void loadOmegaInfo();
    }
  };

  // Fetch live Tirion CLI status, Omega workflows, and Phase 7 reports once on load
  useEffect(() => {
    void loadTirionInfo();
    void loadOmegaInfo();
    void loadVerificationAndReport();
  }, [loadTirionInfo, loadOmegaInfo, loadVerificationAndReport]);

  // Automatically pop open the Morning Report modal + notification in the morning (06:00-11:59)
  // or whenever a new report with completed fixes arrives (once per reportId)
  useEffect(() => {
    if (!morningReport) return;
    const seenKey = "nightwatch.lastShownReportId";
    const lastSeen = (() => {
      try {
        return window.localStorage.getItem(seenKey);
      } catch {
        return null;
      }
    })();
    if (lastSeen === morningReport.reportId) return;

    const hour = new Date().getHours();
    const isMorningHours = hour >= 6 && hour < 12;
    const hasFixes = (morningReport.fixedFixes?.length ?? 0) > 0;
    if (isMorningHours || hasFixes) {
      setIsMorningReportOpen(true);
      pushNotification(
        "success",
        isMorningHours ? "Good morning — Report ready" : "Overnight report ready",
        `${morningReport.projectKey} · ${morningReport.fixedFixes?.length ?? 0} fix diff(s) ready to review.`
      );
      try {
        window.localStorage.setItem(seenKey, morningReport.reportId);
      } catch {
        // Ignore storage errors
      }
    }
  }, [morningReport, pushNotification]);

  // Close the repository modal with Escape
  useEffect(() => {
    if (!isRepoModalOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsRepoModalOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isRepoModalOpen]);

  // Smooth emerald cursor animation (GPU transform, zero React re-renders)
  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const STAR_CHARS = ["✦", "✧", "★", "⋆"];
    let lastSpawn = 0;

    const onMove = (event: MouseEvent) => {
      const now = performance.now();
      if (now - lastSpawn < 36) return;
      lastSpawn = now;

      const star = document.createElement("span");
      star.className = "nw-cursor-star";
      star.textContent = STAR_CHARS[Math.floor(Math.random() * STAR_CHARS.length)];
      const driftX = (Math.random() - 0.5) * 28;
      const driftY = 12 + Math.random() * 24;
      const size = 10 + Math.random() * 10;
      star.style.left = `${event.clientX}px`;
      star.style.top = `${event.clientY}px`;
      star.style.fontSize = `${size}px`;
      star.style.setProperty("--dx", `${driftX}px`);
      star.style.setProperty("--dy", `${driftY}px`);
      document.body.appendChild(star);

      window.setTimeout(() => {
        star.remove();
      }, 720);
    };

    window.addEventListener("mousemove", onMove, { passive: true });
    return () => {
      window.removeEventListener("mousemove", onMove);
    };
  }, []);

  return (
    <div className="app-shell" data-theme={resolvedTheme}>

      {showLanding ? (
        <LandingPage
          themePreference={themePreference}
          resolvedTheme={resolvedTheme}
          onToggleTheme={cycleThemePreference}
          onEnterDashboard={() => {
            setShowLanding(false);
            setActive("Overview");
          }}
          onOpenSettings={() => {
            setShowLanding(false);
            setActive("Settings");
          }}
        />
      ) : (
        <>

      {/* SIDEBAR */}
      <aside className="sidebar">

        <div
          className="brand"
          role="button"
          tabIndex={0}
          onClick={() => setShowLanding(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") setShowLanding(true);
          }}
          title="Back to landing page"
          style={{ cursor: "pointer" }}
        >
          <div className="brand-icon" style={{ padding: 0, overflow: "hidden" }}>
            <img
              src={nightwatchLogo}
              alt="NightForge"
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          </div>

          <div>
            <strong>nightforge</strong>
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
              onClick={() => scrollToSection(item.name)}
            >
              <item.icon size={18} />

              <span>{item.name}</span>

              {item.name === "Debt Queue" && (
                <span className="nav-count">
                  {priorityQueue?.analyzed ? priorityQueue.summary.total : "0"}
                </span>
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

          <button
            type="button"
            className={`nav-item ${active === "Settings" ? "active" : ""}`}
            onClick={() => setActive("Settings")}
          >
            <Settings size={18} />
            <span>Settings</span>
          </button>

          <div
            className="profile"
            role="button"
            tabIndex={0}
            onClick={() => setActive("Settings")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") setActive("Settings");
            }}
            style={{ cursor: "pointer" }}
          >
            <div className="profile-avatar">NW</div>

            <div>
              <strong>NightForge</strong>
              <span>Developer Profile</span>
            </div>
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
                ? "NIGHTFORGE API CONNECTED"
                : apiError ?? "CONNECTING..."}
            </div>

            <button
              type="button"
              className="icon-button"
              aria-label="Search (Ctrl+K)"
              title="Search issues, repositories, and pages (Ctrl+K)"
              onClick={() => {
                setGlobalSearchQuery("");
                setIsSearchOpen(true);
              }}
            >
              <Search size={18} />
            </button>

            <div className="notification-wrapper">
              <button
                type="button"
                className="icon-button notification-bell"
                aria-label="Notifications"
                onClick={() => {
                  const nextOpen = !isNotificationsOpen;
                  setIsNotificationsOpen(nextOpen);
                  if (nextOpen) markAllNotificationsRead();
                }}
              >
                <Bell size={18} />
                {unreadNotificationsCount > 0 && (
                  <span className="notification-badge">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>

              {isNotificationsOpen && (
                <div className="notification-dropdown" role="dialog" aria-label="Notifications">
                  <div className="notification-dropdown-head">
                    <strong>Notifications</strong>
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        className="inline-link-button"
                        onClick={() => setNotifications([])}
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  {notifications.length === 0 ? (
                    <p className="notification-empty">
                      No notifications yet. Fix a bug, run verification, or
                      generate a morning report to see live updates here.
                    </p>
                  ) : (
                    <div className="notification-list">
                      {notifications.map((note) => (
                        <div
                          key={note.id}
                          className={`notification-item ${note.type}`}
                        >
                          <div className="notification-item-top">
                            <strong>{note.title}</strong>
                            <span>{note.time}</span>
                          </div>
                          <p>{note.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="theme-toggle-button"
              onClick={cycleThemePreference}
              title={`Theme: ${resolvedTheme} (${themePreference === "auto" ? "Auto day/night" : "Manual override"}). Click to switch.`}
            >
              {resolvedTheme === "light" ? (
                <Sun size={14} />
              ) : (
                <Moon size={14} />
              )}
              <span>
                {resolvedTheme === "light" ? "Day" : "Night"}
                {themePreference === "auto" ? " · Auto" : ""}
              </span>
            </button>

            <button
              type="button"
              className={`nw-companion-header-btn ${
                isCompanionOpen ? "active" : ""
              }`}
              onClick={() => setIsCompanionOpen((prev) => !prev)}
              aria-label="Toggle NightForge AI Companion"
              aria-expanded={isCompanionOpen}
            >
              <Bot size={14} />
              <span>{isCompanionOpen ? "Close AI" : "AI Companion"}</span>
            </button>

          </div>
        </header>

        {/* DASHBOARD OR SETTINGS OR REPOSITORIES OR DEBT QUEUE */}
        {active === "Settings" ? (
          <div className="page-content">
            <SettingsPage
              systemInfo={systemInfo}
              connectedRepository={connectedRepository}
              repoHistory={repoHistory}
              tirionRuns={tirionRuns}
              omegaWorkflows={omegaWorkflows}
              approvedCount={
                Object.values(issueStatusMap).filter((s) => s === "approved")
                  .length
              }
              onBack={() => setActive("Overview")}
            />
          </div>
        ) : active === "Repositories" ? (
          <div className="page-content">
            <RepositoriesPage
              connectedRepository={connectedRepository}
              repoHistory={
                repoHistory.length > 0
                  ? repoHistory
                  : connectedRepository
                  ? [connectedRepository]
                  : []
              }
              onConnectClick={openRepoModal}
              onSelectRepository={(repo) => {
                handleConnectRepository(repo);
                setRepoHistory((prev) => {
                  const next = [
                    repo,
                    ...prev.filter((item) => item.id !== repo.id),
                  ].slice(0, 20);
                  try {
                    window.localStorage.setItem(
                      "nightwatch.repoHistory",
                      JSON.stringify(next)
                    );
                  } catch {
                    // Ignore storage errors
                  }
                  return next;
                });
              }}
              onRemoveFromHistory={handleRemoveFromHistory}
              onBack={() => setActive("Overview")}
              latestVerification={latestVerification}
              morningReport={morningReport}
              verifying={verifying}
              generatingReport={generatingReport}
              onRunVerification={() => void handleRunVerification()}
              onGenerateReport={() => void handleGenerateMorningReport()}
              onCopyReport={() => {
                if (!morningReport) return;
                void navigator.clipboard.writeText(morningReport.markdown);
                pushNotification(
                  "success",
                  "Report copied",
                  "Morning report Markdown copied to clipboard."
                );
              }}
              onDownloadReport={() => {
                if (!morningReport) return;
                const blob = new Blob([morningReport.markdown], {
                  type: "text/markdown;charset=utf-8",
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `${morningReport.reportId}.md`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              issueStatuses={issueStatusMap}
              updatingIssueKey={updatingIssueKey}
              onReviewFix={(issueKey, decision) => {
                void handleIssueStatusChange(issueKey, decision).then((ok) => {
                  if (!ok) return;
                  pushNotification(
                    "success",
                    decision === "approved" ? "Fix approved" : "Fix rejected",
                    `Issue ${issueKey} marked as ${decision}.`
                  );
                });
              }}
            />
          </div>
        ) : active === "Debt Queue" ? (
          <div className="page-content">
            <DebtQueuePage
              connectedRepository={connectedRepository}
              fixedFixes={morningReport?.fixedFixes ?? []}
              priorityQueue={priorityQueue}
              sonarAnalysis={sonarAnalysis}
              sonarError={sonarError}
              tirionStatus={tirionStatus}
              tirionRuns={tirionRuns}
              tirionMessage={tirionMessage}
              tirionError={tirionError}
              fixingIssueKey={fixingIssueKey}
              updatingIssueKey={updatingIssueKey}
              onBack={() => setActive("Overview")}
              onIssueStatusChange={(issueKey, newStatus) => {
                void handleIssueStatusChange(issueKey, newStatus).then((ok) => {
                  if (!ok) return;
                  if (newStatus === "approved" || newStatus === "skipped") {
                    pushNotification(
                      "success",
                      newStatus === "approved"
                        ? "Issue approved"
                        : "Issue rejected",
                      `Issue ${issueKey} marked as ${newStatus}.`
                    );
                  }
                });
              }}
              onRunTirionFix={(issueKey) => void handleRunTirionFix(issueKey)}
              formatIssueType={formatIssueType}
            />
          </div>
        ) : (
        <div id="overview" className="page-content">

          {/* WELCOME */}
          <motion.div
            className="welcome-row"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
          >

            <div>
              <div className="eyebrow">
                <span className="eyebrow-line" />
                AUTONOMOUS BUG-FIXING &amp; MAINTENANCE
              </div>

              <h1>
                NightForge Control Center
              </h1>

              <p>
                Detect real bugs with SonarQube, prioritize safely, fix on
                isolated branches with Tirion, and verify before morning.
              </p>
            </div>

            <div className="welcome-right">
              <button
                type="button"
                className="primary-button"
                onClick={openRepoModal}
              >
                <Plus size={17} />
                {connectedRepository ? "Change repository" : "Connect repository"}
              </button>
            </div>

          </motion.div>

          {/* SECTION HEADING */}
          <div className="section-heading">

            <div>
              <h2>Bug-fixing operations</h2>

              <p>
                Live telemetry from GitHub, SonarQube, Tirion, and Omega
              </p>
            </div>

            <button
              type="button"
              className="period-button"
              onClick={() => void handleRunVerification()}
              disabled={verifying}
            >
              <ShieldCheck size={14} />
              {verifying ? "Verifying builds..." : "Run verification"}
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
                {connectedRepository
                  ? "01"
                  : repositoryData
                  ? "00"
                  : repositoriesError
                  ? "!"
                  : "--"}
              </div>

              <div className="stat-foot">
                {connectedRepository
                  ? `Connected · ${repositoryData?.total ?? 0} available`
                  : repositoryData
                  ? `${repositoryData.total} available to connect`
                  : repositoriesError
                  ? "Error loading repositories"
                  : "Loading repository data"}
              </div>

            </motion.div>

            {/* DEBT ISSUES — LIVE FROM SONARQUBE WHEN AVAILABLE */}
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

              <div className="stat-value">
                {sonarAnalysis && sonarAnalysis.analyzed
                  ? sonarAnalysis.totalIssues ?? 0
                  : sonarLoading
                  ? "--"
                  : "—"}
              </div>

              <div className="stat-foot">
                {sonarAnalysis && sonarAnalysis.analyzed
                  ? `Live SonarQube · ${sonarAnalysis.measures.bugs ?? 0} bugs, ${sonarAnalysis.measures.vulnerabilities ?? 0} vuln`
                  : sonarAnalysis && !sonarAnalysis.analyzed
                  ? "Not scanned by SonarQube yet"
                  : sonarError
                  ? "SonarQube not ready yet"
                  : "Loading SonarQube analysis"}
              </div>

            </motion.div>

            {/* VERIFIED FIXES — LIVE FROM PHASE 7 VERIFICATION */}
            <motion.div
              className="stat-card"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
            >

              <div className="stat-top">
                <span>Verified fixes</span>
                <div className="stat-icon green">
                  <CheckCircle2 size={19} />
                </div>
              </div>

              <div className="stat-value">
                {latestVerification
                  ? latestVerification.resolvedIssueKeys.length
                  : 0}
              </div>

              <div className="stat-foot">
                {latestVerification
                  ? `API ${latestVerification.apiBuild.passed ? "PASS" : "FAIL"} · Web ${latestVerification.webBuild.passed ? "PASS" : "FAIL"}`
                  : "Run verification to compare before/after"}
              </div>

            </motion.div>

            {/* TECHNICAL DEBT — LIVE FROM SONARQUBE WHEN AVAILABLE */}
            <motion.div
              className="stat-card"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
            >

              <div className="stat-top">
                <span>Technical debt</span>
                <div className="stat-icon amber">
                  <Clock3 size={19} />
                </div>
              </div>

              <div className="stat-value">
                {sonarAnalysis &&
                sonarAnalysis.analyzed &&
                sonarAnalysis.measures.technicalDebtMinutes !== null
                  ? formatTechnicalDebt(
                      sonarAnalysis.measures.technicalDebtMinutes
                    )
                  : sonarLoading
                  ? "--"
                  : "—"}
              </div>

              <div className="stat-foot">
                {sonarAnalysis && sonarAnalysis.analyzed
                  ? `Live SonarQube · ${sonarAnalysis.measures.codeSmells ?? 0} code smells`
                  : sonarAnalysis && !sonarAnalysis.analyzed
                  ? "Awaiting first code scan"
                  : "Estimated remediation effort"}
              </div>

            </motion.div>

          </div>

          {/* CONNECTED REPOSITORY (SINGLE ACTIVE TARGET) */}
          <section
            id="repositories"
            className="panel repositories-panel"
          >

            <div className="panel-heading">
              <div>
                <h3>Connected repository</h3>
                <p>
                  Only the repository you connect here will be analyzed by
                  NightWatch.
                </p>
              </div>

              <div className="repositories-header-actions">
                <button
                  type="button"
                  className="refresh-repositories-button"
                  onClick={openRepoModal}
                >
                  <Plus size={13} />
                  {connectedRepository
                    ? "Change repository"
                    : "Connect repository"}
                </button>

                <span className="live-label">
                  <span />
                  {connectedRepository ? "CONNECTED" : "NOT CONNECTED"}
                </span>
              </div>
            </div>

            {connectedRepository ? (
              <div className="selected-repository">

                <div className="selected-repository-details">
                  <span className="selected-label">
                    ACTIVE TARGET FOR ANALYSIS
                  </span>

                  <h4>{connectedRepository.fullName}</h4>

                  <p className="selected-repository-description">
                    {connectedRepository.description ||
                      "No description provided."}
                  </p>

                  <div className="selected-repository-meta">
                    <span
                      className={`visibility-tag ${connectedRepository.visibility}`}
                    >
                      {connectedRepository.visibility}
                    </span>
                    <span>Owner: {connectedRepository.owner}</span>
                    <span>
                      Language:{" "}
                      {connectedRepository.language || "Unknown"}
                    </span>
                    <span>
                      Branch: {connectedRepository.defaultBranch}
                    </span>
                    <span>★ {connectedRepository.stars}</span>
                    <span>⑂ {connectedRepository.forks}</span>
                  </div>
                </div>

                <div className="selected-repository-actions">
                  <a
                    href={connectedRepository.url}
                    target="_blank"
                    rel="noreferrer"
                    className="selected-github-link"
                  >
                    Open on GitHub ↗
                  </a>

                  <button
                    type="button"
                    className="clear-selection-button"
                    onClick={handleDisconnectRepository}
                  >
                    Disconnect
                  </button>
                </div>

              </div>
            ) : (
              <div className="repository-state empty connected-empty">
                <GitBranch size={18} />
                <div>
                  <strong>No repository connected yet</strong>
                  <p>
                    Click &ldquo;Connect repository&rdquo; to pick one of your
                    GitHub repositories for analysis.
                  </p>
                </div>
                <button
                  type="button"
                  className="retry-button connect-empty-button"
                  onClick={openRepoModal}
                >
                  Connect repository
                </button>
              </div>
            )}

          </section>

          {/* SONARQUBE ANALYSIS */}
          <section className="panel sonarqube-panel">
            <div className="panel-heading">
              <div>
                <h3>SonarQube analysis</h3>
                <p>
                  {sonarAnalysis
                    ? `Project: ${sonarAnalysis.projectKey}`
                    : sonarStatus?.hostUrl
                    ? `Host: ${sonarStatus.hostUrl}`
                    : "Quality Gate, bugs, vulnerabilities, and technical debt"}
                </p>
              </div>

              <div className="repositories-header-actions">
                <span
                  className={`quality-gate-pill ${
                    sonarAnalysis && sonarAnalysis.analyzed
                      ? sonarAnalysis.qualityGate.status.toLowerCase()
                      : sonarAnalysis && !sonarAnalysis.analyzed
                      ? "warn"
                      : "pending"
                  }`}
                >
                  <ShieldCheck size={12} />
                  {sonarAnalysis && !sonarAnalysis.analyzed
                    ? "NOT SCANNED YET"
                    : sonarAnalysis
                    ? `QUALITY GATE: ${
                        sonarAnalysis.qualityGate.status === "OK"
                          ? "PASSED"
                          : sonarAnalysis.qualityGate.status === "ERROR"
                          ? "FAILED"
                          : sonarAnalysis.qualityGate.status
                      }`
                    : sonarStatus?.connected
                    ? "CONNECTED"
                    : "NOT CONNECTED"}
                </span>

                <button
                  type="button"
                  className="refresh-repositories-button"
                  onClick={() =>
                    void loadSonarQubeData(sonarProjectKeyInput || undefined)
                  }
                  disabled={sonarLoading}
                >
                  <RefreshCw
                    size={13}
                    className={sonarLoading ? "spin" : ""}
                  />
                  {sonarLoading ? "Analyzing..." : "Refresh"}
                </button>
              </div>
            </div>

            <form
              className="sonar-project-form"
              onSubmit={(event) => {
                event.preventDefault();
                void loadSonarQubeData(sonarProjectKeyInput);
              }}
            >
              <input
                type="text"
                className="sonar-project-input"
                placeholder="SonarQube project key (e.g. owner_repo)"
                value={sonarProjectKeyInput}
                onChange={(event) => setSonarProjectKeyInput(event.target.value)}
              />
              <button
                type="submit"
                className="refresh-repositories-button"
                disabled={sonarLoading}
              >
                Load analysis
              </button>
            </form>

            {sonarNotice && (
              <div className="repository-state empty" role="status">
                {sonarScanning ? (
                  <RefreshCw size={18} className="spin" />
                ) : (
                  <CheckCircle2 size={18} />
                )}
                <div>
                  <strong>
                    {sonarScanning
                      ? "Automatic SonarQube analysis running"
                      : "SonarQube project ready"}
                  </strong>
                  <p>{sonarNotice}</p>
                </div>
              </div>
            )}

            {sonarLoading && !sonarAnalysis ? (
              <div className="repository-state" role="status">
                <RefreshCw size={18} className="spin" />
                <div>
                  <strong>Fetching SonarQube analysis...</strong>
                  <p>
                    Checking Quality Gate, measures, and unresolved issues.
                  </p>
                </div>
              </div>
            ) : sonarError ? (
              <div className="repository-state error" role="alert">
                <AlertTriangle size={18} />
                <div>
                  <strong>SonarQube analysis unavailable</strong>
                  <p>{sonarError}</p>
                </div>
                <div className="selected-repository-actions">
                  {connectedRepository &&
                    sonarStatus?.connected &&
                    sonarError.toLowerCase().includes("not found") && (
                      <>
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => void handleScanRepository()}
                          disabled={sonarScanning}
                        >
                          {sonarScanning
                            ? "Cloning & scanning..."
                            : "Scan repository now"}
                        </button>

                        <button
                          type="button"
                          className="retry-button connect-empty-button"
                          onClick={() => void handleCreateSonarQubeProject()}
                          disabled={sonarCreatingProject || sonarScanning}
                        >
                          {sonarCreatingProject
                            ? "Creating..."
                            : "Create in SonarQube"}
                        </button>
                      </>
                    )}

                  <button
                    type="button"
                    className="retry-button"
                    onClick={() =>
                      void loadSonarQubeData(sonarProjectKeyInput || undefined)
                    }
                  >
                    Retry
                  </button>
                </div>
              </div>
            ) : sonarAnalysis && !sonarAnalysis.analyzed ? (
              <div className="repository-state empty" role="status">
                <AlertTriangle size={18} />
                <div>
                  <strong>No code scan has run on this repository yet</strong>
                  <p>
                    {sonarAnalysis.message} NightForge intentionally does not
                    show <code>0 bugs</code> until SonarQube actually scans the
                    source code.
                  </p>
                </div>
                {connectedRepository && (
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => void handleScanRepository()}
                    disabled={sonarScanning}
                  >
                    {sonarScanning
                      ? "Cloning & scanning..."
                      : "Scan repository now"}
                  </button>
                )}
              </div>
            ) : sonarAnalysis ? (
              <div className="sonar-metrics-grid">
                <div className="sonar-metric">
                  <span>Bugs</span>
                  <strong>{sonarAnalysis.measures.bugs ?? "N/A"}</strong>
                </div>
                <div className="sonar-metric">
                  <span>Vulnerabilities</span>
                  <strong>
                    {sonarAnalysis.measures.vulnerabilities ?? "N/A"}
                  </strong>
                </div>
                <div className="sonar-metric">
                  <span>Code smells</span>
                  <strong>{sonarAnalysis.measures.codeSmells ?? "N/A"}</strong>
                </div>
                <div className="sonar-metric">
                  <span>Security hotspots</span>
                  <strong>
                    {sonarAnalysis.measures.securityHotspots ?? "N/A"}
                  </strong>
                </div>
                <div className="sonar-metric">
                  <span>Technical debt</span>
                  <strong>
                    {sonarAnalysis.measures.technicalDebtMinutes !== null
                      ? formatTechnicalDebt(
                          sonarAnalysis.measures.technicalDebtMinutes
                        )
                      : "N/A"}
                  </strong>
                </div>
                <div className="sonar-metric">
                  <span>Coverage</span>
                  <strong>
                    {sonarAnalysis.measures.coverage !== null
                      ? `${sonarAnalysis.measures.coverage}%`
                      : "N/A"}
                  </strong>
                </div>
                <div className="sonar-metric">
                  <span>Duplications</span>
                  <strong>
                    {sonarAnalysis.measures.duplications !== null
                      ? `${sonarAnalysis.measures.duplications}%`
                      : "N/A"}
                  </strong>
                </div>
                <div className="sonar-metric">
                  <span>Lines of code</span>
                  <strong>
                    {sonarAnalysis.measures.linesOfCode !== null
                      ? sonarAnalysis.measures.linesOfCode.toLocaleString()
                      : "N/A"}
                  </strong>
                </div>
              </div>
            ) : null}
          </section>

          {/* CHART AND AGENTS */}
          <div className="content-grid">

            {/* TECHNICAL DEBT CHART */}
            <section className="panel chart-panel">

              <div className="panel-heading">

                <div>
                  <h3>Technical debt trend</h3>
                  <p>Outstanding issues across your repositories</p>
                </div>

                <div className="chart-legend" style={{ display: "flex", gap: 14, alignItems: "center" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <i style={{ width: 8, height: 8, borderRadius: "50%", background: "#facc15", display: "inline-block" }} />
                    Unsolved ({unsolvedTotalCount})
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <i style={{ width: 8, height: 8, borderRadius: "50%", background: "#22c55e", display: "inline-block" }} />
                    Solved ({solvedTotalCount})
                  </span>
                </div>

              </div>

              <div className="chart-area">

                <ResponsiveContainer width="100%" height="100%">

                  <AreaChart
                    data={liveDebtTrendData}
                    margin={{
                      top: 12,
                      right: 8,
                      left: -18,
                      bottom: 0,
                    }}
                  >

                    <defs>
                      <linearGradient
                        id="unsolvedGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor="#facc15" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#facc15" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient
                        id="solvedGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor="#22c55e" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                      </linearGradient>
                    </defs>

                    <CartesianGrid
                      stroke="#2a2618"
                      strokeDasharray="3 5"
                      vertical={false}
                    />

                    <XAxis
                      dataKey="day"
                      tick={{ fill: "#a1a6b3", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />

                    <YAxis
                      tick={{ fill: "#a1a6b3", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                    />

                    <Tooltip
                      contentStyle={{
                        background: "#14130f",
                        border: "1.5px solid #facc15",
                        borderRadius: 10,
                        color: "#f8fafc",
                      }}
                    />

                    <Area
                      type="monotone"
                      dataKey="unsolved"
                      name="Unsolved issues"
                      stroke="#facc15"
                      strokeWidth={2.5}
                      fill="url(#unsolvedGradient)"
                    />
                    <Area
                      type="monotone"
                      dataKey="solved"
                      name="Solved / Approved"
                      stroke="#22c55e"
                      strokeWidth={2.5}
                      fill="url(#solvedGradient)"
                    />

                  </AreaChart>

                </ResponsiveContainer>

              </div>
            </section>

            {/* AGENT OPERATIONS — LIVE */}
            <section id="agents" className="panel agent-panel">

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
                    <span>
                      {omegaStatus?.available
                        ? `v${omegaStatus.coreVersion} · ${omegaWorkflows.length} workflow${
                            omegaWorkflows.length === 1 ? "" : "s"
                          }`
                        : "Checking Omega packages..."}
                    </span>
                  </div>

                  <span
                    className={`status-pill ${
                      omegaStatus?.available ? "ready" : "idle"
                    }`}
                  >
                    {omegaStatus?.available ? "Ready" : "Offline"}
                  </span>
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

                <div
                  className="agent-row"
                  role="region"
                  aria-label="Fix Agent Tirion status"
                >
                  <div className="agent-icon amber">
                    <Code2 size={18} />
                  </div>

                  <div className="agent-info">
                    <strong>Fix Agent (Tirion)</strong>
                    <span>
                      {tirionStatus?.installed
                        ? tirionStatus.version ?? "CLI ready"
                        : "Tirion CLI not detected"}
                    </span>
                  </div>

                  <span
                    className={`status-pill ${
                      tirionStatus?.installed ? "ready" : "idle"
                    }`}
                  >
                    {tirionStatus?.installed ? "Ready" : "Offline"}
                  </span>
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

              <div className="omega-controls">
                <button
                  type="button"
                  className="fix-tirion-button"
                  disabled={!omegaStatus?.available || omegaRunning}
                  onClick={() => void handleStartOmegaPlan()}
                >
                  {omegaRunning ? "Running workflow..." : "Run Omega workflow (Plan)"}
                </button>

                {omegaWorkflows[0] && omegaWorkflows[0].status === "failed" && (
                  <button
                    type="button"
                    className="retry-button"
                    disabled={omegaRunning}
                    onClick={() =>
                      void handleResumeOmegaWorkflow(
                        omegaWorkflows[0].workflowId
                      )
                    }
                  >
                    Resume last
                  </button>
                )}
              </div>

              {omegaError && (
                <div className="repository-inline-error" role="alert">
                  <span>{omegaError}</span>
                </div>
              )}

              {omegaWorkflows[0] && (
                <div className="omega-latest-workflow">
                  <div className="omega-latest-header">
                    <strong>Latest: {omegaWorkflows[0].workflowId}</strong>
                    <span
                      className={`status-pill ${
                        omegaWorkflows[0].status === "completed"
                          ? "ready"
                          : "idle"
                      }`}
                    >
                      {omegaWorkflows[0].status}
                    </span>
                  </div>
                  <span className="omega-idempotency">
                    Key: {omegaWorkflows[0].idempotencyKey}
                  </span>
                  <div className="omega-steps-mini">
                    {omegaWorkflows[0].steps.map((step) => (
                      <div className="omega-step-row" key={step.id}>
                        <span className={`omega-step-dot ${step.status}`} />
                        <span>{step.label}</span>
                        <strong>{step.status}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="agent-footer">
                <Activity size={15} />
                {tirionStatus?.installed
                  ? `Tirion ready · ${tirionRuns.length} recorded run${
                      tirionRuns.length === 1 ? "" : "s"
                    }`
                  : "Waiting for Tirion CLI."}
              </div>

            </section>

          </div>

          {/* DEBT QUEUE AND ACTIVITY */}
          <div className="bottom-grid">

            {/* PRIORITY DEBT QUEUE — OVERVIEW: HUMAN APPROVAL ONLY */}
            <section id="debt-queue" className="panel debt-panel">

              <div className="panel-heading">

                <div>
                  <h3>Awaiting human approval</h3>
                  <p>
                    {priorityQueue && priorityQueue.analyzed
                      ? `Issues waiting for your approval (${awaitingApprovalQueueIssues.length} waiting · ${priorityQueue.summary.total} total in queue)`
                      : sonarAnalysis && !sonarAnalysis.analyzed
                      ? "Awaiting first SonarQube code scan"
                      : "Only issues awaiting human approval appear here"}
                  </p>
                </div>

                <div className="repositories-header-actions">
                  <span className="live-label">
                    <span />
                    {priorityQueue && priorityQueue.analyzed
                      ? "APPROVAL GATE LIVE"
                      : "AWAITING SCAN"}
                  </span>
                  <button
                    type="button"
                    className="refresh-repositories-button"
                    onClick={() => setActive("Debt Queue")}
                  >
                    Open Debt Queue →
                  </button>
                </div>

              </div>

              {tirionMessage && (
                <div
                  className="repository-state empty"
                  role="region"
                  aria-label="Tirion run completed"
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

              <div className="issue-list">

                {sonarAnalysis && !sonarAnalysis.analyzed ? (
                  <div className="repository-state empty" role="status">
                    <AlertTriangle size={18} />
                    <div>
                      <strong>Awaiting first SonarQube scan</strong>
                      <p>
                        This project exists in SonarQube, but no source code
                        scan has run yet. Run a scan to load real bugs,
                        vulnerabilities, and code smells.
                      </p>
                    </div>
                  </div>
                ) : priorityQueue && priorityQueue.analyzed ? (
                  priorityQueue.queue.length === 0 ? (
                    <div className="repository-state empty">
                      <CheckCircle2 size={18} />
                      <div>
                        <strong>Zero unresolved issues</strong>
                        <p>
                          SonarQube reported no open bugs, vulnerabilities, or
                          code smells for {priorityQueue.projectKey}.
                        </p>
                      </div>
                    </div>
                  ) : awaitingApprovalQueueIssues.length === 0 ? (
                    <div className="repository-state empty">
                      <CheckCircle2 size={18} />
                      <div>
                        <strong>No issues waiting for human approval</strong>
                        <p>
                          Unsolved issues ({priorityQueue.summary.total}) are on
                          the Debt Queue page with Fix with Tirion.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="retry-button connect-empty-button"
                        onClick={() => setActive("Debt Queue")}
                      >
                        Open Debt Queue →
                      </button>
                    </div>
                  ) : (
                    awaitingApprovalQueueIssues.map((issue) => {
                      const hasSuccessfulFix = tirionRuns.some(
                        (r) =>
                          r.issueKey === issue.key &&
                          (r.exitCode === 0 ||
                            r.status === "awaiting_verification")
                      );
                      const githubFileUrl = connectedRepository
                        ? `${connectedRepository.url}/blob/${connectedRepository.defaultBranch}/${issue.file}${
                            issue.line ? `#L${issue.line}` : ""
                          }`
                        : null;
                      return (
                        <div
                          className="issue-row priority-issue-row"
                          key={issue.key}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 14,
                            flexWrap: "wrap",
                          }}
                        >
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
                              {formatIssueType(issue.type)} ·{" "}
                              {issue.effort ?? issue.debt ?? "—"}
                            </span>
                            <div className="issue-badges-row">
                              <span
                                className="approval-pill risky"
                                title={
                                  issue.riskReasons.length > 0
                                    ? issue.riskReasons.join(" | ")
                                    : hasSuccessfulFix
                                    ? "Tirion generated a fix on an isolated branch."
                                    : "Marked awaiting human approval."
                                }
                              >
                                {hasSuccessfulFix
                                  ? "Fix Ready · Needs Approval"
                                  : "Human Approval Required"}
                              </span>
                            </div>
                          </div>

                          <div className="issue-actions-col">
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
                                onClick={() => {
                                  void handleIssueStatusChange(
                                    issue.key,
                                    "approved"
                                  );
                                }}
                              >
                                ✓ Approve
                              </button>
                              <button
                                type="button"
                                className="retry-button"
                                style={{ marginLeft: 0 }}
                                disabled={updatingIssueKey === issue.key}
                                onClick={() => {
                                  void handleIssueStatusChange(
                                    issue.key,
                                    "skipped"
                                  ).then((ok) => {
                                    if (!ok) return;
                                    pushNotification(
                                      "success",
                                      "Issue rejected",
                                      `Issue ${issue.key} marked as skipped.`
                                    );
                                  });
                                }}
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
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
                      <strong>Connect a repository to start</strong>
                      <p>
                        Issues requiring human approval will appear here after
                        scanning with SonarQube.
                      </p>
                    </div>
                  </div>
                )}

              </div>

            </section>

            {/* LIVE ACTIVITY LOGS */}
            <section id="activity" className="panel activity-panel">

              <div className="panel-heading">

                <div>
                  <h3>Recent activity</h3>
                  <p>
                    {liveActivities.length > 0
                      ? "Live Tirion, Omega, and report events"
                      : "Latest platform events"}
                  </p>
                </div>

                <button
                  type="button"
                  className="icon-button"
                  aria-label="Refresh activity"
                  onClick={() => {
                    void loadTirionInfo();
                    void loadOmegaInfo();
                    void loadVerificationAndReport();
                  }}
                >
                  <Terminal size={17} />
                </button>

              </div>

              <div className="activity-list">

                {liveActivities.length === 0 ? (
                  <div className="repository-state empty" role="status">
                    <Activity size={18} />
                    <div>
                      <strong>No live activity recorded yet</strong>
                      <p>
                        Run a SonarQube scan, Tirion fix, Omega workflow, or
                        generate a Morning Report to see real events here.
                      </p>
                    </div>
                  </div>
                ) : (
                  liveActivities.map((event) => (
                    <div
                      className="activity-row"
                      key={String(event.id)}
                    >

                      <div className="activity-icon">
                        <event.icon size={16} />
                      </div>

                      <div>
                        <strong>{event.title}</strong>
                        <span>{event.detail}</span>
                      </div>

                    </div>
                  ))
                )}

              </div>

              <div className="activity-footer">
                <CircleDot size={13} />
                {liveActivities.length > 0
                  ? `Showing ${liveActivities.length} real execution events`
                  : "No runs recorded yet · Start a workflow or fix to log events"}
              </div>

            </section>

          </div>

          {/* PHASE 7: AUTOMATED VERIFICATION & MORNING REPORT */}
          <section id="verification" className="panel verification-panel">
            <div className="panel-heading">
              <div>
                <h3>Verification &amp; Morning Engineering Report</h3>
                <p>
                  Run real API + Web production builds, compare SonarQube
                  before/after, and generate a judge-ready report.
                </p>
              </div>

              <div className="repositories-header-actions">
                <button
                  type="button"
                  className="refresh-repositories-button"
                  onClick={() => void handleRunVerification()}
                  disabled={verifying}
                >
                  <ShieldCheck size={13} />
                  {verifying ? "Verifying..." : "Run verification"}
                </button>

                <button
                  type="button"
                  className="fix-tirion-button"
                  onClick={() => void handleGenerateMorningReport()}
                  disabled={generatingReport}
                >
                  {generatingReport
                    ? "Generating..."
                    : "Generate morning report"}
                </button>
              </div>
            </div>

            {verificationError && (
              <div className="repository-inline-error" role="alert">
                <span>{verificationError}</span>
              </div>
            )}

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
                    Click <strong>Run verification</strong> to run real builds
                    and capture your before/after SonarQube snapshot.
                  </p>
                )}
              </div>

              <div className="verification-card">
                <div className="verification-card-top" style={{ flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <strong>Morning Engineering Report</strong>
                    {morningReport && (
                      <span style={{ display: "block", fontSize: 11, color: "#a1a6b3", marginTop: 2 }}>
                        {morningReport.projectKey} · {new Date(morningReport.generatedAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                  <div className="repositories-header-actions">
                    <span className="quality-gate-pill pending">
                      {morningReport ? morningReport.reportId : "NONE YET"}
                    </span>
                    {morningReport && (
                      <>
                        <button
                          type="button"
                          className="fix-tirion-button"
                          onClick={() => setIsMorningReportOpen(true)}
                        >
                          Open Report Popup
                        </button>
                        <button
                          type="button"
                          className="refresh-repositories-button"
                          onClick={() => {
                            void navigator.clipboard.writeText(morningReport.markdown);
                            pushNotification(
                              "success",
                              "Report copied",
                              "Morning report Markdown copied to clipboard."
                            );
                          }}
                        >
                          Copy
                        </button>
                        <button
                          type="button"
                          className="refresh-repositories-button"
                          onClick={() => {
                            const blob = new Blob([morningReport.markdown], {
                              type: "text/markdown;charset=utf-8",
                            });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = `${morningReport.reportId}.md`;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                        >
                          Download .md
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {morningReport ? (
                  <>
                    <div className="priority-summary-row" style={{ marginBottom: 10 }}>
                      <span><strong>{morningReport.qualityGateStatus}</strong> Quality Gate</span>
                      <span><strong>{morningReport.totalIssues ?? "—"}</strong> Issues</span>
                      <span><strong>{morningReport.bugs ?? "—"}</strong> Bugs</span>
                      <span><strong>{morningReport.tirionRunsTotal}</strong> Tirion Runs</span>
                      <span><strong>{morningReport.fixedFixes?.length ?? 0}</strong> Fix Diffs</span>
                    </div>
                    <pre className="report-preview">
                      {morningReport.markdown}
                    </pre>
                  </>
                ) : (
                  <p className="verification-empty">
                    Click <strong>Generate morning report</strong> to compile
                    real SonarQube, Tirion, Omega, and verification logs into
                    Markdown (make sure <code>apps/api</code> is running on{" "}
                    <code>http://localhost:3000</code>).
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* FOOTER */}
          <footer className="footer">

            <span>
              <Moon size={13} />
              NIGHTFORGE
              <span className="footer-separator">·</span>
              BUILT FOR THE HOURS THAT BUILD BETTER SOFTWARE
            </span>

            <span>
              <Zap size={13} />
              MIDNIGHT OPERATIONS
            </span>

          </footer>

        </div>
        )}
      </main>

      {/* CONNECT REPOSITORY MODAL */}
      {isRepoModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="connect-repo-title"
          onClick={() => setIsRepoModalOpen(false)}
        >
          <div
            className="repo-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="repo-modal-header">
              <div>
                <h3 id="connect-repo-title">Connect a GitHub repository</h3>
                <p>
                  Choose the repository NightForge should analyze.
                </p>
              </div>

              <div className="repo-modal-header-actions">
                {repoModalTab === "account" && (
                  <button
                    type="button"
                    className="refresh-repositories-button"
                    onClick={() => void loadRepositories()}
                    disabled={repositoriesLoading}
                  >
                    <RefreshCw
                      size={13}
                      className={repositoriesLoading ? "spin" : ""}
                    />
                    {repositoriesLoading ? "Refreshing..." : "Refresh"}
                  </button>
                )}

                <button
                  type="button"
                  className="modal-close-button"
                  aria-label="Close modal"
                  onClick={() => setIsRepoModalOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="repo-modal-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={repoModalTab === "url"}
                className={`repo-modal-tab ${
                  repoModalTab === "url" ? "active" : ""
                }`}
                onClick={() => setRepoModalTab("url")}
              >
                <Link2 size={14} />
                Any public GitHub URL
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={repoModalTab === "account"}
                className={`repo-modal-tab ${
                  repoModalTab === "account" ? "active" : ""
                }`}
                onClick={() => setRepoModalTab("account")}
              >
                <GitBranch size={14} />
                Connected GitHub account
                {repositoryData ? ` (${repositoryData.total})` : ""}
              </button>
            </div>

            {repoModalTab === "url" ? (
              <div className="repo-modal-body repo-url-body">
                <form
                  className="repo-url-form"
                  onSubmit={(event) => void handleConnectByUrl(event)}
                >
                  <label htmlFor="repo-url-input">
                    Repository URL or <code>owner/repo</code>
                  </label>

                  <p className="repo-url-help">
                    Works for any public GitHub repository and any programming
                    language (JavaScript, TypeScript, Python, Java, Go, Rust,
                    C++, and more).
                  </p>

                  <div className="repo-url-input-row">
                    <div className="repo-search-wrapper repo-url-wrapper">
                      <Link2 size={14} />
                      <input
                        id="repo-url-input"
                        type="text"
                        className="repo-search-input"
                        placeholder="https://github.com/owner/repository"
                        value={repoUrlInput}
                        onChange={(event) => {
                          setRepoUrlInput(event.target.value);
                          if (repoLookupError) setRepoLookupError(null);
                        }}
                        disabled={repoLookupLoading}
                      />
                    </div>

                    <button
                      type="submit"
                      className="primary-button repo-url-submit"
                      disabled={repoLookupLoading}
                    >
                      {repoLookupLoading ? (
                        <>
                          <RefreshCw size={14} className="spin" />
                          Checking...
                        </>
                      ) : (
                        <>
                          <Plus size={15} />
                          Connect
                        </>
                      )}
                    </button>
                  </div>

                  {repoLookupError && (
                    <div className="repository-inline-error" role="alert">
                      <span>{repoLookupError}</span>
                    </div>
                  )}
                </form>

                <div className="repo-url-note">
                  <strong>Private repositories:</strong> For a published
                  multi-user deployment, private repos will be connected by
                  each user signing in with their own GitHub account (OAuth).
                  Today, server-configured account repos are available in the{" "}
                  <button
                    type="button"
                    className="inline-link-button"
                    onClick={() => setRepoModalTab("account")}
                  >
                    Connected GitHub account
                  </button>{" "}
                  tab.
                </div>
              </div>
            ) : (
              <>
                <div className="repo-modal-toolbar">
                  <div className="repo-search-wrapper">
                    <Search size={14} />
                    <input
                      type="text"
                      className="repo-search-input"
                      placeholder="Search by repository name, owner, language..."
                      value={repoSearch}
                      onChange={(event) => setRepoSearch(event.target.value)}
                    />
                  </div>
                </div>

                <div className="repo-modal-body">
                  {repositoriesError && repositoryData && (
                    <div className="repository-inline-error" role="alert">
                      <span>Could not refresh: {repositoriesError}</span>
                      <button
                        type="button"
                        className="retry-button"
                        onClick={() => void loadRepositories()}
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {repositoriesLoading && !repositoryData ? (
                    <div className="repository-state" role="status">
                      <RefreshCw size={18} className="spin" />
                      <div>
                        <strong>Loading repositories from GitHub...</strong>
                        <p>
                          Fetching your repositories from the NightForge API.
                        </p>
                      </div>
                    </div>
                  ) : repositoriesError && !repositoryData ? (
                    <div className="repository-state error" role="alert">
                      <AlertTriangle size={18} />
                      <div>
                        <strong>Unable to load repositories</strong>
                        <p>{repositoriesError}</p>
                      </div>
                      <button
                        type="button"
                        className="retry-button"
                        onClick={() => void loadRepositories()}
                      >
                        Try again
                      </button>
                    </div>
                  ) : !repositoryData ||
                    repositoryData.repositories.length === 0 ? (
                    <div className="repository-state empty">
                      <GitBranch size={18} />
                      <div>
                        <strong>No repositories found</strong>
                        <p>
                          Your connected GitHub account did not return any
                          repositories. Check token permissions or create a
                          repository on GitHub.
                        </p>
                      </div>
                    </div>
                  ) : filteredRepositories.length === 0 ? (
                    <div className="repository-state empty">
                      <Search size={18} />
                      <div>
                        <strong>No matching repositories</strong>
                        <p>
                          No repositories matched &ldquo;{repoSearch}&rdquo;.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="repositories-grid modal-repositories-grid">
                      {filteredRepositories.map((repo) => {
                        const isConnected =
                          repo.id === connectedRepository?.id;

                        return (
                          <article
                            className={`repository-card ${
                              isConnected ? "selected" : ""
                            }`}
                            key={repo.id}
                          >
                            <div className="repository-card-top">
                              <div className="repository-icon">
                                <GitBranch size={18} />
                              </div>

                              <span
                                className={`visibility-tag ${repo.visibility}`}
                              >
                                {repo.visibility}
                              </span>
                            </div>

                            <h4>{repo.name}</h4>
                            <span className="repository-owner">
                              {repo.owner}
                            </span>

                            <p className="repository-description">
                              {repo.description || "No description provided."}
                            </p>

                            <div className="repository-meta">
                              <span>
                                {repo.language || "Unknown language"}
                              </span>
                              <span>★ {repo.stars}</span>
                              <span>⑂ {repo.forks}</span>
                            </div>

                            <div className="repository-card-footer">
                              <span>Branch: {repo.defaultBranch}</span>

                              <a
                                href={repo.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                View on GitHub ↗
                              </a>
                            </div>

                            <button
                              type="button"
                              className={`select-repository-button ${
                                isConnected ? "is-selected" : ""
                              }`}
                              onClick={() => handleConnectRepository(repo)}
                            >
                              {isConnected
                                ? "✓ Connected"
                                : "Connect repository"}
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="repo-modal-footer">
              <span>
                {repoModalTab === "url"
                  ? "Supports any public GitHub repository URL"
                  : repositoryData
                  ? `${filteredRepositories.length} of ${repositoryData.total} GitHub repositories`
                  : "Connecting to GitHub..."}
              </span>

              <button
                type="button"
                className="clear-selection-button"
                onClick={() => setIsRepoModalOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {/* LIVE TOAST NOTIFICATION */}
      {activeToast && (
        <div className={`toast-notification ${activeToast.type}`} role="status">
          <div>
            <strong>{activeToast.title}</strong>
            <p>{activeToast.message}</p>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setActiveToast(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* MORNING REPORT POPUP MODAL (same clean format as Search) */}
      <MorningReportModal
        report={morningReport}
        isOpen={isMorningReportOpen}
        onClose={() => setIsMorningReportOpen(false)}
        onCopy={() => {
          if (!morningReport) return;
          void navigator.clipboard.writeText(morningReport.markdown);
          pushNotification(
            "success",
            "Report copied",
            "Morning report Markdown copied to clipboard."
          );
        }}
        onDownload={() => {
          if (!morningReport) return;
          const blob = new Blob([morningReport.markdown], {
            type: "text/markdown;charset=utf-8",
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `${morningReport.reportId}.md`;
          a.click();
          URL.revokeObjectURL(url);
        }}
      />

      {/* GLOBAL COMMAND SEARCH MODAL */}
      {isSearchOpen && (
        <div
          className="nw-search-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Search NightForge"
          onClick={() => setIsSearchOpen(false)}
        >
          <div
            className="nw-search-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="nw-search-input-row">
              <Search size={16} />
              <input
                type="text"
                autoFocus
                placeholder="Search issues, files, repositories, or pages..."
                value={globalSearchQuery}
                onChange={(e) => setGlobalSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setIsSearchOpen(false);
                }}
              />
              <button
                type="button"
                className="icon-button"
                aria-label="Close search"
                onClick={() => setIsSearchOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="nw-search-results">
              {(() => {
                const q = globalSearchQuery.trim().toLowerCase();
                const matchedPages = [
                  "Overview",
                  "Repositories",
                  "Debt Queue",
                  "AI Agents",
                  "Activity Logs",
                  "Settings",
                ].filter((p) => !q || p.toLowerCase().includes(q));

                const matchedIssues = (priorityQueue?.queue ?? [])
                  .filter(
                    (i) =>
                      !q ||
                      i.message.toLowerCase().includes(q) ||
                      i.file.toLowerCase().includes(q) ||
                      i.rule.toLowerCase().includes(q) ||
                      i.type.toLowerCase().includes(q)
                  )
                  .slice(0, 6);

                const allRepos = [
                  ...(connectedRepository ? [connectedRepository] : []),
                  ...repoHistory.filter(
                    (r) => r.id !== connectedRepository?.id
                  ),
                ];
                const matchedRepos = allRepos
                  .filter(
                    (r) =>
                      !q ||
                      r.fullName.toLowerCase().includes(q) ||
                      (r.language ?? "").toLowerCase().includes(q)
                  )
                  .slice(0, 5);

                const hasAny =
                  matchedPages.length > 0 ||
                  matchedIssues.length > 0 ||
                  matchedRepos.length > 0;

                if (!hasAny) {
                  return (
                    <div className="nw-search-empty">
                      No matching pages, repositories, or issues for &ldquo;
                      {globalSearchQuery}&rdquo;.
                    </div>
                  );
                }

                return (
                  <>
                    {matchedPages.length > 0 && (
                      <div className="nw-search-group">
                        <span className="nw-search-group-label">Pages</span>
                        {matchedPages.map((page) => (
                          <button
                            key={page}
                            type="button"
                            className="nw-search-item"
                            onClick={() => {
                              setIsSearchOpen(false);
                              if (page === "AI Agents" || page === "Activity Logs") {
                                scrollToSection(page);
                              } else {
                                setActive(page);
                              }
                            }}
                          >
                            <strong>{page}</strong>
                            <span>Navigate →</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {matchedRepos.length > 0 && (
                      <div className="nw-search-group">
                        <span className="nw-search-group-label">
                          Repositories
                        </span>
                        {matchedRepos.map((repo) => (
                          <button
                            key={repo.id}
                            type="button"
                            className="nw-search-item"
                            onClick={() => {
                              handleConnectRepository(repo);
                              setIsSearchOpen(false);
                            }}
                          >
                            <strong>{repo.fullName}</strong>
                            <span>{repo.language ?? "Multi-language"}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {matchedIssues.length > 0 && (
                      <div className="nw-search-group">
                        <span className="nw-search-group-label">
                          Live SonarQube Issues ({matchedIssues.length})
                        </span>
                        {matchedIssues.map((issue) => (
                          <button
                            key={issue.key}
                            type="button"
                            className="nw-search-item"
                            onClick={() => {
                              setActive("Debt Queue");
                              setIsSearchOpen(false);
                            }}
                          >
                            <strong>
                              {issue.file}
                              {issue.line ? `:${issue.line}` : ""}
                            </strong>
                            <span>
                              {issue.priorityLevel} · {issue.message.slice(0, 48)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* VERTICAL YELLOW LASER ROUTE TRANSITION + AI COMPANION */}
      <RouteTransitionBar routeKey={active} label={active} />
      <AICompanion
        isOpen={isCompanionOpen}
        onClose={() => setIsCompanionOpen(false)}
        connectedRepository={connectedRepository}
        sonarAnalysis={sonarAnalysis}
        priorityQueue={priorityQueue}
        tirionRuns={tirionRuns}
        omegaWorkflows={omegaWorkflows}
        latestVerification={latestVerification}
        morningReport={morningReport}
      />

      {/* END APP SHELL CONTENT */}
        </>
      )}
    </div>
  );
}

export default App;
