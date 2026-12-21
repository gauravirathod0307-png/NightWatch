# NightForge

### Autonomous Overnight Software Maintenance Platform

Built for **WeMakeDevs Night Shift Hackathon 2026**, **NightForge** connects GitHub repositories, automatically scans source code with **SonarQube**, prioritizes bugs and technical debt (`P0–P3`), runs **Tirion** coding agents on isolated Git branches, orchestrates durable crash-proof workflows with **Omega**, verifies production builds and Quality Gates, and delivers an actionable **Morning Engineering Report**.

---

## Architecture

```mermaid
flowchart TB
    User["Developer (Browser)"] --> Web["Web Dashboard (apps/web)<br/>React · Vite · TypeScript"]
    Web -->|"REST API"| API["Backend API (apps/api)<br/>Fastify · TypeScript (:3000)"]

    API --> GH["GitHub REST API<br/>(Account & Public Repos)"]
    API --> Scanner["Auto-Scanner Service<br/>(shallow git clone + sonarqube-scanner)"]
    Scanner --> Sonar["SonarQube Cloud / Server<br/>(Quality Gate · Issues · Measures)"]
    API --> Sonar

    API --> Prio["Prioritization Engine<br/>(P0–P3 Scoring · Approval Gates)"]
    API --> Omega["Omega Orchestrator<br/>(Idempotency · Checkpoints · Resume)"]
    API --> Tirion["Tirion Coding Agent<br/>(Isolated Fix Branches · Max 2 Attempts)"]
    API --> Verify["Verification & Morning Report<br/>(Builds · Approved Bugs · Verified Diffs)"]

    API --> Runs[("runs/<br/>Logs · Checkpoints · Reports")]
    API --> DB[("PostgreSQL + Prisma<br/>(Optional / Ready)")]
    Runner["Overnight Runner & Pull-the-Plug<br/>(scripts/*.mjs)"] --> API
    Runner --> Runs
```

### Pipeline Flow

```text
GitHub Repository (Connected Account or Any Public URL)
  → Automatic SonarQube Scan (non-blocking background scan + live status polling)
    → Issue Prioritization Engine (P0–P3 scoring, risk flags & human approval gates)
      → Omega Durable Workflow (idempotency keys, disk checkpoints & crash recovery)
        → Tirion Coding Agent (isolated Git branches, max 2 attempts/issue)
          → Automated Verification (API Build, Web Build, SonarQube Before/After)
            → Morning Engineering Report (all approved bugs, hotspots, next steps & verified diffs)
```

### Project Structure

```text
NightWatch/
├── apps/
│   ├── api/                        # Fastify backend API (:3000)
│   │   ├── prisma/schema.prisma    # PostgreSQL + Prisma data model
│   │   └── src/
│   │       ├── server.ts           # HTTP routes & integration wiring
│   │       └── services/
│   │           ├── sonarqube.ts    # SonarQube auth, project create & analysis
│   │           ├── scanner.ts      # Background clone + scan + CE polling
│   │           ├── prioritization.ts # P0–P3 scoring & issue approval store
│   │           ├── tirion.ts       # Isolated branch fixes & AI companion
│   │           ├── omega.ts        # Durable workflow checkpoints & resume
│   │           ├── verification.ts # Builds, verification & Morning Report
│   │           └── database.ts     # Database status helper
│   └── web/                        # React + Vite + TypeScript frontend (:5173)
│       └── src/
│           ├── LandingPage.tsx     # NightForge landing page
│           ├── App.tsx             # Control Center, auto-scan polling & modals
│           ├── RepositoriesPage.tsx # Repo history, verification & report review
│           ├── DebtQueuePage.tsx   # Prioritized P0–P3 debt queue
│           ├── SettingsPage.tsx    # System & account settings
│           ├── components/         # MorningReportModal, AICompanion, etc.
│           └── services/api.ts     # Typed API client
├── scripts/
│   ├── overnight-runner.mjs        # Unattended overnight execution & resume
│   └── pull-the-plug-demo.mjs      # 6-step crash recovery verification test
├── infrastructure/
│   └── docker-compose.yml          # Local PostgreSQL service
├── docs/                           # Demo & pull-the-plug guides
└── runs/                           # Real logs, checkpoints, scans & reports
```

---

## Key Features

- **Automatic SonarQube Scanning for Any Repo** — Connecting an unscanned repository automatically registers it in SonarQube, runs a fast shallow clone + scan in the background (`-Dsonar.sca.enabled=false`, `-Dsonar.scm.disabled=true` to prevent dependency-install hangs), polls Compute Engine indexing, and streams live phase updates to the UI (`creating_project` → `cloning` → `scanning` → `indexing` → `done`).
- **Honest Metrics** — Unscanned projects never display fabricated `0 bugs`. Projects with `NONE` Quality Gate status include a plain-English explanation.
- **P0–P3 Priority Queue & Human Approval Gates** — Transparent scoring by severity, type, and effort. Security, authentication, credential, and database migration issues are blocked until explicitly approved.
- **Isolated Tirion Fixes** — Every fix runs on its own `nightwatch/fix-<issueKey>-a<attempt>` branch with a strict 2-attempt limit (`HTTP 429` beyond that) and never touches `main` directly.
- **Durable Workflows & Pull-the-Plug Recovery** — Omega checkpoints every step to disk so interrupted overnight runs resume right where they stopped with zero duplicate work.
- **Executive Morning Engineering Report** — Saved as both Markdown and JSON (`runs/reports/`), featuring:
  - Readiness verdict (`Action Required`, `Needs Attention`, `Healthy`, or `Awaiting First Scan`)
  - **All approved bugs & issues** linked to their latest Tirion run and fix status (`awaiting_fix` / `no changes` / verified diff)
  - Verified `git diff`s filtered to the target file (unrelated branch commits are excluded)
  - Code health KPI table, `P0–P3` priority breakdown, **Top Hotspot Files**, and data-driven **Recommended Next Steps**
- **Built-In AI Companion** — Read-only Tirion AI assistant to ask questions about your repository, SonarQube findings, Tirion runs, and reports.

---

## Agents & How to Run Them

NightForge combines specialized agents and durable orchestrators that each have a strict responsibility and safety boundary:

| Agent / Runner | What It Does | Safety Boundary |
| --- | --- | --- |
| **Tirion Coding Agent** (`tirion.exe`) | Takes a prioritized SonarQube issue, edits the code to fix it, and commits changes on an isolated branch (`nightwatch/fix-<issueKey>-a<attempt>`). | Never touches `main` directly · Max **2 attempts/issue** (`HTTP 429`) · Risky issues require approval (`HTTP 403`). |
| **Tirion AI Companion** | Read-only Q&A assistant answering questions about the connected repo, SonarQube issues, Tirion runs, and reports. | Read-only (`ask` mode) — never modifies files or branches. |
| **Omega Workflow Orchestrator** | Coordinates multi-step maintenance runs with idempotency keys, disk-persisted checkpoints, and crash recovery. | Skips already-completed steps on resume so work is never duplicated. |
| **Overnight Runner** | Runs repeated `plan` or maintenance cycles unattended over hours, logging state in `runs/overnight/`. | Supports clean `SIGINT` interruption and `--resume`. |

### Running the Agents

**1. Run Tirion on a specific SonarQube issue** (from the dashboard or via API):
```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/tirion/fix `
  -ContentType "application/json" `
  -Body '{"projectKey":"gauravirathod0307-png_NightWatch","issueKey":"YOUR_ISSUE_KEY"}'
```
Check status & history: `GET http://localhost:3000/api/tirion/status` and `GET http://localhost:3000/api/tirion/runs`.

**2. Ask the Tirion AI Companion** (from the chat icon in the dashboard or via API):
```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/companion/ask `
  -ContentType "application/json" `
  -Body '{"question":"What are the top P0 issues and what should I fix first?"}'
```

**3. Start & resume an Omega durable workflow**:
```powershell
# Start (idempotent)
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/omega/workflows/start `
  -ContentType "application/json" `
  -Body '{"projectKey":"gauravirathod0307-png_NightWatch","mode":"plan","idempotencyKey":"demo-run-1"}'

# Resume after interruption/failure
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/omega/workflows/YOUR_WORKFLOW_ID/resume
```

**4. Trigger an automatic SonarQube scan on any GitHub repo**:
```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/sonarqube/scan `
  -ContentType "application/json" `
  -Body '{"repoUrl":"https://github.com/owner/repo","projectKey":"owner_repo","name":"repo","async":true}'
```
Poll progress: `GET http://localhost:3000/api/sonarqube/scan/status?projectKey=owner_repo`.

**5. Generate a Morning Engineering Report** (includes all approved bugs, hotspot files, readiness verdict, and verified diffs):
```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/reports/morning `
  -ContentType "application/json" `
  -Body '{"projectKey":"gauravirathod0307-png_NightWatch"}'
```

---

## AI Tools Used (Besides Tirion)

- **Google Gemini (model backend)** — Optional configurable LLM configured via `TIRION_BUILD_BASE_MODEL` (e.g., `gemini-3.5-flash-lite`) used by Tirion for code reasoning and explanations.
- **Google Antigravity** — AI coding assistant used during development for debugging, refactoring, automatic SonarQube scanner fixes, Morning Report upgrades, landing page UI updates, and documentation.
- **SonarQube Cloud / Server** — Static analysis engine (non-generative) used as the source of truth for real bugs, vulnerabilities, code smells, and Quality Gate status.

*(If any additional AI tools were used for logo artwork or brainstorming outside this repository, list them here.)*

---

## Safety Guarantees

- **Never modifies `main` directly** — all Tirion changes happen on isolated branches.
- **Max 2 attempts per issue** — enforced in backend code (`HTTP 429`).
- **Human approval required for risky fixes** — enforced in backend code (`HTTP 403`).
- **Strict verification** — passes only when both API & Web production builds succeed **and** SonarQube Quality Gate is `OK`.
- **Idempotency keys** — repeating a workflow start returns the existing run instead of duplicating work.
- **Secret protection** — `.env` is gitignored, tokens are never returned by API endpoints, and scanner error logs redact tokens automatically.

---

## Tech Stack

- **Frontend:** React, Vite, TypeScript, Framer Motion, Recharts, Lucide
- **Backend:** Node.js, Fastify, TypeScript
- **Static Analysis:** SonarQube Cloud (`sonarqube.us` / `sonarcloud.io`) or self-hosted SonarQube
- **AI Coding Agent:** Tirion CLI (`tirion.exe`) with configurable `TIRION_BUILD_BASE_MODEL`
- **Orchestration:** Omega (`@future-agi/omega-core`, `omega-memory`, `omega-sdk`)
- **Database:** PostgreSQL + Prisma (`apps/api/prisma/schema.prisma`, `infrastructure/docker-compose.yml`)
- **Version Control:** Git + GitHub REST API

---

## Getting Started

### Prerequisites

- Node.js 20+
- Git
- SonarQube Cloud or local SonarQube token
- Tirion CLI on `PATH` (for automated fixes)

### 1. Clone & Install

```powershell
git clone https://github.com/gauravirathod0307-png/NightWatch.git
cd NightWatch
npm.cmd install
```

*(On Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm.ps1`.)*

### 2. Configure Environment

```powershell
Copy-Item .env.example .env
```

Fill in your local credentials in `.env`:

| Variable | Description |
| --- | --- |
| `GITHUB_TOKEN` | GitHub personal access token |
| `GITHUB_API_URL` | `https://api.github.com` |
| `SONAR_HOST_URL` | `https://sonarqube.us`, `https://sonarcloud.io`, or `http://localhost:9000` |
| `SONAR_TOKEN` | SonarQube user token |
| `SONAR_ORGANIZATION` | SonarQube Cloud organization key |
| `SONAR_PROJECT_KEY` | Default project key (e.g. `gauravirathod0307-png_NightWatch`) |
| `TIRION_BUILD_BASE_MODEL` | Optional model override (e.g. `gemini-3.5-flash-lite`) |
| `DATABASE_URL` | Optional PostgreSQL connection URL |

### 3. Run Locally

**Terminal 1 — Backend API (`http://localhost:3000`):**
```powershell
npm.cmd --workspace apps/api run dev
```

**Terminal 2 — Frontend Dashboard (`http://localhost:5173`):**
```powershell
npm.cmd --workspace apps/web run dev
```

### 4. Production Builds

```powershell
npm.cmd --workspace apps/api run build
npm.cmd --workspace apps/web run build
```

---

## API Reference

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/health` | API health check |
| `GET` | `/api/system` | Live status of all integrations |
| `GET` | `/api/repositories` | Connected GitHub account repositories |
| `GET` | `/api/repositories/lookup?url=...` | Lookup any public GitHub repo URL or `owner/repo` |
| `GET` | `/api/sonarqube/status` | Verify SonarQube authentication & host |
| `GET` | `/api/sonarqube/analysis?projectKey=...` | Quality Gate, measures, and unresolved issues |
| `POST` | `/api/sonarqube/projects` | Register a repository in SonarQube |
| `POST` | `/api/sonarqube/scan` | Scan a GitHub repo (`async: true` returns `202` immediately) |
| `GET` | `/api/sonarqube/scans` | List active and recent SonarQube scans |
| `GET` | `/api/sonarqube/scan/status?projectKey=...` | Live scan phase, status, and error for a project |
| `GET` | `/api/prioritization/queue?projectKey=...` | Ranked `P0–P3` queue with risk & approval flags |
| `PATCH` | `/api/prioritization/issues/:issueKey/status` | Approve, skip, or update issue status |
| `GET` | `/api/tirion/status` | Local Tirion CLI version & status |
| `GET` | `/api/tirion/runs` | Recorded Tirion execution history |
| `POST` | `/api/tirion/fix` | Run Tirion safely on an isolated branch |
| `GET` | `/api/omega/status` | Omega package status & workflow count |
| `GET` | `/api/omega/workflows` | List persisted Omega workflows |
| `POST` | `/api/omega/workflows/start` | Start an idempotent Omega workflow (`plan` / `execute`) |
| `POST` | `/api/omega/workflows/:workflowId/resume` | Resume an interrupted/failed workflow |
| `GET` | `/api/database/status` | PostgreSQL + Prisma configuration status |
| `GET` | `/api/verification/latest` | Latest automated verification result |
| `POST` | `/api/verification/run` | Run API build + Web build + SonarQube before/after check |
| `GET` | `/api/reports/latest` | Latest Morning Engineering Report |
| `POST` | `/api/reports/morning` | Generate a fresh Morning Engineering Report |
| `POST` | `/api/companion/ask` | Ask the read-only Tirion AI Companion |

---

## Pull-the-Plug Crash Recovery Test

Verify durable checkpoint recovery in ~20 seconds:

```powershell
# 1. Clear any previous checkpoint
node scripts/pull-the-plug-demo.mjs reset

# 2. Run and simulate a crash at Step 3/6
node scripts/pull-the-plug-demo.mjs start --auto-crash

# 3. Resume — skips Steps 1–3 and finishes Steps 4–6
node scripts/pull-the-plug-demo.mjs resume

# Inspect saved state at any time
node scripts/pull-the-plug-demo.mjs status
```

To crash manually during a live demo, run `node scripts/pull-the-plug-demo.mjs start`, press **`Ctrl+C`** (or close the terminal) when **`PULL THE PLUG NOW!`** appears, then run `node scripts/pull-the-plug-demo.mjs resume`.

---

## Unattended Overnight Runner

Run a quick 2-cycle check:
```powershell
node scripts/overnight-runner.mjs --project gauravirathod0307-png_NightWatch --mode plan --max-cycles 2 --interval-seconds 5
```

Start a 6-hour overnight run:
```powershell
node scripts/overnight-runner.mjs --project gauravirathod0307-png_NightWatch --mode plan --hours 6 --interval-seconds 300
```

Resume after an interruption:
```powershell
node scripts/overnight-runner.mjs --resume
```

---

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).
