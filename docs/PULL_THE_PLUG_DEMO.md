# NightWatch — Pull-the-Plug Test (Demo Recording Guide)

Use this step to record the **crash recovery / durability proof** for your hackathon demo video (takes ~25 seconds).

## Option A — Live Crash Demo (Recommended for Video)

1. Start recording your screen with the terminal visible.
2. Start the job:
   ```powershell
   node scripts/pull-the-plug-demo.mjs start
   ```
3. Watch Steps **1/6 → 3/6** save live to `runs/pull-the-plug/checkpoint.json`.
4. When you see **`PULL THE PLUG NOW!`**, press **`Ctrl+C`** (or **close the terminal window** completely).
5. Reopen the terminal and resume:
   ```powershell
   node scripts/pull-the-plug-demo.mjs resume
   ```
6. Notice on screen:
   - `RECOVERY_DETECTED`
   - Steps **1–3 are skipped** (never repeated!)
   - It picks up directly from **Step 4/6 → 6/6** and finishes cleanly.

## Option B — One-Click Overnight Runner Recovery

You can also demonstrate the exact same real recovery on the full overnight runner:
```powershell
node scripts/overnight-runner.mjs --project gauravirathod0307-png_NightWatch --mode plan --hours 6 --interval-seconds 300
# Press Ctrl+C or close the terminal during the wait cycle
node scripts/overnight-runner.mjs --resume
```

## Reset Before Re-Recording

```powershell
node scripts/pull-the-plug-demo.mjs reset
```

## 25-Second Voiceover Script

> "Now let's test durability with the pull-the-plug test. I'll start a 6-step NightWatch agent job—it fetches live SonarQube data and saves every step to disk. Right in the middle at Step 3, I kill the terminal. Now I reopen it and run `resume`. NightWatch detects the saved checkpoint, skips Steps 1 to 3 so zero work is repeated, picks up right at Step 4, and completes cleanly."
