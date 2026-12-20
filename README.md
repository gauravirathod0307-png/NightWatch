# NightWatch

### Autonomous Overnight Software Maintenance Platform

Built for **WeMakeDevs Night Shift Hackathon 2026**, NightWatch connects GitHub repositories, analyzes source code with **SonarQube**, prioritizes bugs and technical debt, runs **Tirion** coding agents on isolated Git branches, orchestrates durable workflows with **Omega**, verifies builds and Quality Gate results, and generates a real **Morning Engineering Report**.

---

## Architecture

```text
GitHub Repository (Account or Any Public URL)
  → SonarQube Cloud / Server Analysis (Quality Gate, Bugs, Vulnerabilities, Code Smells)
    → Issue Prioritization Engine (P0–P3 scoring, Risk & Human Approval Flags)
      → Omega Durable Workflow (Idempotency Keys, Checkpoints, Crash Recovery)
        → Tirion Coding Agent (Isolated Git Branches, Max 2 Attempts/Issue)
          → Automated Verification (API Build, Web Build, SonarQube Before/After)
            → Morning Engineering Report (runs/reports/*.md & *.json)
```

---

## Implementation Status

| Feature | Status |
| --- | --- |
| React + Vite + TypeScript Dashboard | Implemented & Verified |
| Fastify Backend API (`GET /health`, `GET /api/system`) | Implemented & Verified |
| GitHub Account Repositories (`GET /api/repositories`) | Implemented & Verified |
| Any Public GitHub Repo URL Lookup (`GET /api/repositories/lookup`) | Implemented & Verified |
| SonarQube Integration (`https://sonarqube.us` & self-hosted) | Implemented & Verified Live |
| Honest Unscanned Project Detection (never shows false `0 bugs`) | Implemented & Verified |
| 1-Click SonarQube Project Registration (`POST /api/sonarqube/projects`) | Implemented & Verified |
| Issue Prioritization Engine (`P0–P3`, risk & approval gating) | Implemented & Verified Live |
| Tirion CLI Integration (isolated branches, max 2 attempts/issue) | Implemented & Verified Live |
| Omega Durable Workflows (`1.5.0`, idempotency keys & resume) | Implemented & Verified Live |
| PostgreSQL + Prisma Schema & Docker Compose | Ready (`apps/api/prisma/schema.prisma`) |
| Automated Verification & Morning Engineering Report | Implemented & Verified Live |
| Unattended Overnight Runner + Pull-the-Plug Recovery | Implemented & Tested (`SIGINT` → `--resume`) |

---

## Safety Guarantees

- **Never modifies `main` directly** — every Tirion fix runs on an isolated `nightwatch/fix-<issueKey>-a<attempt>` branch.
- **Maximum 2 attempts per issue** — enforced in code (`HTTP 429` after 2 attempts).
- **Human approval gate** — security, authentication, credential, and database migration issues are blocked (`HTTP 403`) until explicitly approved.
- **Never weakens Quality Gates** — verification passes only when both production builds succeed AND SonarQube Quality Gate is `OK`.
- **Idempotency keys** — repeating a workflow request returns the existing run instead of duplicating work.
- **Honest reporting** — unscanned projects never show fake zeros, and every run/report is saved strictly from real execution logs in `runs/`.
- **Secrets stay local** — `.env` is excluded by `.gitignore` and tokens are never returned by API endpoints.

---

## Technology Stack

- **Frontend:** React, Vite, TypeScript, Recharts, Framer Motion, Lucide
- **Backend:** Node.js, Fastify, TypeScript
- **Code Analysis:** SonarQube Cloud (`sonarqube.us`) / Self-hosted SonarQube
- **AI Coding Agent:** Tirion CLI (`tirion.exe`) + configurable model (`TIRION_BUILD_BASE_MODEL`)
- **Workflow Orchestration:** Omega (`@future-agi/omega-core`, `omega-memory`, `omega-sdk` `1.5.0`)
- **Database:** PostgreSQL + Prisma (`apps/api/prisma/schema.prisma`, `infrastructure/docker-compose.yml`)
- **Version Control:** Git + GitHub REST API

---

## Getting Started

### Prerequisites

- Node.js 20+ (tested on v24.22.0)
- Git
- Tirion CLI installed on `PATH` (for automated fixes)
- SonarQube Cloud or local SonarQube token

### 1. Install Dependencies

```powershell
git clone https://github.com/gauravirathod0307-png/NightWatch.git
cd NightWatch
npm.cmd install
```

*(On Windows PowerShell, use `npm.cmd` if `npm.ps1` execution policy is restricted.)*

### 2. Configure Environment

Copy `.env.example` to `.env` and fill in your local credentials:

```powershell
Copy-Item .env.example .env
```

Required variables:
- `GITHUB_TOKEN` — GitHub personal access token
- `GITHUB_API_URL` — `https://api.github.com`
- `SONAR_HOST_URL` — `https://sonarqube.us` (US), `https://sonarcloud.io` (EU/Global), or `http://localhost:9000` (Docker)
- `SONAR_TOKEN` — SonarQube user token
- `SONAR_ORGANIZATION` — SonarQube Cloud organization key
- `SONAR_PROJECT_KEY` — default project key (e.g. `gauravirathod0307-png_NightWatch`)
- `TIRION_BUILD_BASE_MODEL` — optional model override (e.g. `gemini-3.5-flash-lite`)
- `DATABASE_URL` — optional PostgreSQL connection URL

### 3. Run Backend & Frontend

**Terminal 1 (Backend API — `http://localhost:3000`):**
```powershell
npm.cmd --workspace apps/api run dev
```

**Terminal 2 (Frontend Dashboard — `http://localhost:5173`):**
```powershell
npm.cmd --workspace apps/web run dev
```

### 4. Production Builds

```powershell
npm.cmd --workspace apps/api run build
npm.cmd --workspace apps/web run build
```

---

## Key API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/health` | API health check |
| `GET` | `/api/system` | Live status of all integrations |
| `GET` | `/api/repositories` | Connected GitHub account repositories |
| `GET` | `/api/repositories/lookup?url=...` | Lookup any public GitHub repo URL or `owner/repo` |
| `GET` | `/api/sonarqube/status` | Verify SonarQube auth & host |
| `GET` | `/api/sonarqube/analysis?projectKey=...` | Quality Gate, measures, and unresolved issues |
| `POST` | `/api/sonarqube/projects` | Register a repository in SonarQube |
| `GET` | `/api/prioritization/queue?projectKey=...` | Ranked `P0–P3` queue with risk & approval flags |
| `PATCH` | `/api/prioritization/issues/:issueKey/status` | Update tracked issue status |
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

---

## Unattended Overnight Execution & Crash Recovery

Run a quick 2-cycle test:
```powershell
node scripts/overnight-runner.mjs --project gauravirathod0307-png_NightWatch --mode plan --max-cycles 2 --interval-seconds 5
```

Start a 6-hour overnight run (saves real logs in `runs/overnight/`):
```powershell
node scripts/overnight-runner.mjs --project gauravirathod0307-png_NightWatch --mode plan --hours 6 --interval-seconds 300
```

Recover after an interruption (`Ctrl + C` / crash):
```powershell
node scripts/overnight-runner.mjs --resume
```

---

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).
