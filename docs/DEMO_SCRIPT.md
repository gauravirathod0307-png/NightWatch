# NightWatch — ≤ 3-Minute Demo Video Script & Submission Checklist

**Hackathon:** WeMakeDevs Night Shift Hackathon 2026  
**Deadline:** December 23, 2026, 11:59 PM IST  
**Target length:** 2:30 – 2:55 (strictly under 3:00)

---

## Pre-Recording Setup (Do 5 Minutes Before)

1. Start Backend (`http://localhost:3000`):
   ```powershell
   npm.cmd --workspace apps/api run dev
   ```
2. Start Frontend (`http://localhost:5173`):
   ```powershell
   npm.cmd --workspace apps/web run dev
   ```
3. Open `http://localhost:5173` in Chrome (zoom 100%, close unrelated tabs).
4. Have `gauravirathod0307-png/NightWatch` connected (pre-scanned on `https://sonarqube.us`).
5. Keep one PowerShell window ready showing `runs/overnight/overnight-log.jsonl`.

---

## Scene-by-Scene Script

### 0:00 – 0:25 | Hook & 3D Landing Page
- **Show:** 3D animated Landing Page (move cursor gently across the floating triangles and toggle **Day / Night** theme briefly).
- **Say:** *"Software teams wake up to bugs, security warnings, and growing technical debt. I built **NightWatch** — an autonomous overnight software maintenance platform that detects, prioritizes, fixes, and verifies bugs while you sleep."*
- Click **`Launch Control Center →`**.

### 0:25 – 0:55 | Connect Any GitHub Repo + Live SonarQube
- **Show:** 6-stage live pipeline strip → click **`Change repository`** → show both tabs (**Any public GitHub URL** and **Connected GitHub account**). Close modal and scroll to **SonarQube analysis**.
- **Say:** *"NightWatch works with any public GitHub repository in any language. It connects directly to SonarQube Cloud for real Quality Gate status, bugs, vulnerabilities, and code smells — and never shows fake zeros for unscanned repositories."*

### 0:55 – 1:30 | Priority Debt Queue & Safety Controls
- **Show:** Click **`Debt Queue`** in the sidebar. Click filter pills (`All`, `Bugs`, `Needs Approval`). Point out the **`P1 · 60`** score, rationale, **`Auto-Fix Eligible`** badge, status dropdown, and **`Fix with Tirion (0/2)`** button.
- **Say:** *"Every real SonarQube issue is ranked P0 to P3 by severity, type, and quick-win effort. Risky security, auth, and migration issues are automatically blocked behind a human approval gate. Safe issues can run through Tirion — strictly on isolated Git branches with a maximum of 2 attempts per issue, never touching `main`."*

### 1:30 – 2:00 | Omega Orchestration & Crash Recovery
- **Show:** Back on **Overview**, click **`Run Omega workflow (Plan)`** → watch the 6-step durable checklist complete. Briefly show the real `RECOVERY_DETECTED` log lines from your `SIGINT` → `--resume` pull-the-plug test.
- **Say:** *"Omega coordinates every step as a durable workflow with idempotency keys and disk checkpoints. In our pull-the-plug test, interrupting mid-run with `SIGINT` and restarting with `--resume` recovered cleanly right from Cycle 2 without duplicating work."*

### 2:00 – 2:40 | Automated Verification & Morning Engineering Report
- **Show:** Scroll to **Verification & Morning Engineering Report**. Show the real `API Build PASS`, `Web Build PASS`, Before → After Quality Gate, and the generated Markdown report preview.
- **Say:** *"NightWatch never marks an issue fixed until both production builds pass and SonarQube verifies the issue is gone. Every morning it writes a real Markdown and JSON engineering report saved directly under `runs/reports/`."*

### 2:40 – 2:55 | Close
- **Show:** Return briefly to the **NightWatch** landing page / GitHub repo.
- **Say:** *"NightWatch is open-source under the MIT License on GitHub. Thanks for watching!"*

---

## Final Submission Checklist

- [ ] Public GitHub repository: https://github.com/gauravirathod0307-png/NightWatch
- [ ] `LICENSE` (MIT License) present
- [ ] `README.md` up to date
- [ ] `main` branch passes SonarQube Quality Gate (`OK`)
- [ ] Genuine 6-hour overnight run completed (`runs/overnight/`)
- [ ] Pull-the-plug recovery evidence saved (`runs/overnight/overnight-log.jsonl`)
- [ ] Demo video recorded (≤ 3:00)
- [ ] Official hackathon feedback form submitted
- [ ] Final submission completed before **December 23, 2026, 11:59 PM IST**
