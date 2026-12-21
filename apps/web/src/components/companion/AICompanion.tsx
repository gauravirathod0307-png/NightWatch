import { useEffect, useRef, useState } from "react";
import { Bot, Send, Sparkles, Trash2, X } from "lucide-react";
import {
  askCompanion,
  type MorningReport,
  type OmegaWorkflow,
  type PriorityQueueResponse,
  type Repository,
  type SonarQubeAnalysisResponse,
  type TirionRunRecord,
  type VerificationResult,
} from "../../services/api";

interface ChatMessage {
  id: string;
  role: "assistant" | "user";
  text: string;
  time: string;
  meta?: string;
}

interface AICompanionProps {
  isOpen: boolean;
  onClose: () => void;
  connectedRepository: Repository | null;
  sonarAnalysis: SonarQubeAnalysisResponse | null;
  priorityQueue: PriorityQueueResponse | null;
  tirionRuns: TirionRunRecord[];
  omegaWorkflows: OmegaWorkflow[];
  latestVerification: VerificationResult | null;
  morningReport: MorningReport | null;
}

const SUGGESTED_QUESTIONS = [
  "What are the most critical issues?",
  "How many bugs and vulnerabilities?",
  "What did Tirion fix?",
  "What did NightForge do overnight?",
  "Why did verification pass or fail?",
];

function createWelcomeMessage(): ChatMessage {
  return {
    id: `welcome-${Date.now()}`,
    role: "assistant",
    text: "I'm the NightForge AI Companion powered by Tirion AI. Ask me anything about your repository, SonarQube findings, Tirion fixes, Omega workflows, or code changes.",
    time: new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
    meta: "Tirion AI · ready",
  };
}

export function AICompanion({
  isOpen,
  onClose,
  connectedRepository,
  sonarAnalysis,
  priorityQueue,
  tirionRuns,
  omegaWorkflows,
  latestVerification,
  morningReport,
}: AICompanionProps) {
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    createWelcomeMessage(),
  ]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isOpen, isLoading]);

  useEffect(() => {
    if (!isOpen) return;
    inputRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const buildLiveContext = (): string => {
    const lines: string[] = [];

    if (connectedRepository) {
      lines.push(
        `Repository: ${connectedRepository.fullName} (${connectedRepository.visibility}), branch=${connectedRepository.defaultBranch}, language=${connectedRepository.language ?? "Multi-language"}, stars=${connectedRepository.stars}, forks=${connectedRepository.forks}, url=${connectedRepository.url}`
      );
    } else {
      lines.push("Repository: Not connected");
    }

    if (sonarAnalysis && sonarAnalysis.analyzed) {
      lines.push(
        `SonarQube (${sonarAnalysis.projectKey}): qualityGate=${sonarAnalysis.qualityGate.status}, totalIssues=${sonarAnalysis.totalIssues ?? 0}, bugs=${sonarAnalysis.measures.bugs ?? 0}, vulnerabilities=${sonarAnalysis.measures.vulnerabilities ?? 0}, codeSmells=${sonarAnalysis.measures.codeSmells ?? 0}, hotspots=${sonarAnalysis.measures.securityHotspots ?? 0}`
      );
    } else {
      lines.push("SonarQube: Awaiting first scan");
    }

    if (priorityQueue && priorityQueue.analyzed) {
      const topIssues = priorityQueue.queue
        .slice(0, 8)
        .map(
          (i) =>
            `- [${i.priorityLevel} · ${i.priorityScore}] ${i.file}${
              i.line ? `:${i.line}` : ""
            } (${i.rule}, ${i.type}, ${i.severity}, status=${i.trackedStatus}${
              i.requiresHumanApproval ? ", humanApprovalRequired" : ""
            }): ${i.message}`
        );
      lines.push(
        `Priority Queue: total=${priorityQueue.summary.total}, p0=${priorityQueue.summary.p0}, p1=${priorityQueue.summary.p1}, p2=${priorityQueue.summary.p2}, riskyCount=${priorityQueue.summary.riskyCount}, autoFixEligible=${priorityQueue.summary.autoFixEligibleCount}`,
        ...topIssues
      );
    }

    if (tirionRuns.length > 0) {
      const recentRuns = tirionRuns
        .slice(0, 8)
        .map(
          (r) =>
            `- ${r.runId}: ${r.file} (${r.rule}), branch=${r.branchName}, status=${r.status}, exitCode=${r.exitCode ?? "null"}, summary=${r.summary}`
        );
      lines.push(`Tirion Runs (${tirionRuns.length} total):`, ...recentRuns);
    } else {
      lines.push("Tirion Runs: 0");
    }

    if (omegaWorkflows.length > 0) {
      const completed = omegaWorkflows.filter(
        (w) => w.status === "completed"
      ).length;
      lines.push(
        `Omega Workflows: ${omegaWorkflows.length} total (${completed} completed)`
      );
    } else {
      lines.push("Omega Workflows: 0");
    }

    if (latestVerification) {
      lines.push(
        `Latest Verification: passed=${latestVerification.passed}, apiBuild=${latestVerification.apiBuild.passed}, webBuild=${latestVerification.webBuild.passed}, qualityGate=${latestVerification.before.qualityGateStatus}->${latestVerification.after.qualityGateStatus}, resolved=${latestVerification.resolvedIssueKeys.length}, newIssues=${latestVerification.newIssueKeys.length}`
      );
    } else {
      lines.push("Latest Verification: Not run");
    }

    if (morningReport) {
      lines.push(
        `Latest Morning Report: ${morningReport.reportId} (${morningReport.generatedAt}), QG=${morningReport.qualityGateStatus}, openIssues=${morningReport.totalIssues ?? 0}, fixesWithDiff=${morningReport.fixedFixes?.length ?? 0}`
      );
    }

    return lines.join("\n");
  };

  const sendMessage = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || isLoading) return;

    const now = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text, time: now },
    ]);
    setInput("");
    setIsLoading(true);

    try {
      const reply = await askCompanion(text, buildLiveContext());
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: "assistant",
          text: reply.answer,
          time: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          meta: reply.model ? `Tirion AI · ${reply.model}` : "Tirion AI",
        },
      ]);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to get a response from Tirion AI.";
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now() + 1}`,
          role: "assistant",
          text: `Tirion AI error: ${message}`,
          time: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          meta: "Tirion AI · error",
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <aside
      className="nw-companion-panel"
      role="dialog"
      aria-label="NightForge AI Companion"
    >
      <div className="nw-companion-head">
        <div className="nw-companion-title">
          <span className="nw-companion-icon">
            <Bot size={16} />
          </span>
          <div>
            <strong>NightForge AI Companion</strong>
            <span>Connected to Tirion AI (ask mode)</span>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button
            type="button"
            className="nw-companion-close"
            title="Clear chat"
            aria-label="Clear chat"
            onClick={() => setMessages([createWelcomeMessage()])}
          >
            <Trash2 size={14} />
          </button>
          <button
            type="button"
            className="nw-companion-close"
            title="Close (Esc)"
            aria-label="Close AI Companion"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="nw-companion-messages">
        {messages.map((msg) => (
          <div key={msg.id} className={`nw-msg ${msg.role}`}>
            <p>{msg.text}</p>
            <span>
              {msg.time}
              {msg.meta ? ` · ${msg.meta}` : ""}
            </span>
          </div>
        ))}
        {isLoading && (
          <div className="nw-msg assistant">
            <p>Thinking with Tirion AI...</p>
            <span>Reading live project context</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="nw-companion-suggestions">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            className="nw-suggestion-chip"
            disabled={isLoading}
            onClick={() => void sendMessage(q)}
          >
            <Sparkles size={11} />
            {q}
          </button>
        ))}
      </div>

      <form
        className="nw-companion-form"
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
      >
        <input
          ref={inputRef}
          type="text"
          disabled={isLoading}
          placeholder={
            isLoading
              ? "Waiting for Tirion AI..."
              : "Ask Tirion AI anything..."
          }
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" disabled={isLoading} aria-label="Send message">
          <Send size={15} />
        </button>
      </form>
    </aside>
  );
}
