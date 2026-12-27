# DeskPilot

**Local-first autonomous AI workstation agent for Windows — chat, voice, multi-tab browser research, Windows automation, screen capture, scheduled tasks, and coding.**

DeskPilot combines an **Electron + React 19** desktop interface with a local **Python 3.12** automation engine (`127.0.0.1:8776`) so you can talk or type to your Windows PC using **any Cloud API key** (**Google Gemini free tier**, **Groq free tier**, **OpenRouter**, **OpenAI**, **Anthropic Claude**, **DeepSeek**, **Mistral**, **xAI**, or **any Custom OpenAI-compatible URL**) OR **100% local offline models** (**Ollama**, **LM Studio**, or any local OpenAI server) — with Windows DPAPI encrypted key storage, explicit approval gates, and zero third-party telemetry.

---

## Core Capabilities

- **Unified Chat, Voice Notes & Voice Calls:** Switch seamlessly between typing, reviewed voice notes, and turn-based voice calls with local Whisper speech recognition and Piper neural offline TTS.
- **Universal Multi-Provider AI Hub & First-Run Setup Wizard:** On first launch, choose **Cloud API Key** (auto-detects Gemini, Groq, OpenRouter, OpenAI, Claude, DeepSeek, Mistral, xAI, or Custom URL with 1-click connection testing) or **Local Model** (auto-scans Ollama & LM Studio). All keys are encrypted locally on Windows via Electron `safeStorage` (DPAPI).
- **Autonomous Web Research & Stealth Browser Worker:** Multi-tab Playwright research with anti-bot stealth hardening, Google AI Overview + DuckDuckGo self-healing fallback, `0–100` Intent Score & Evidence Bucket verification, and opt-in live Chrome tab control (`tab-extension/`).
- **Windows Desktop, Files & Screen Capture:** Focus apps, manage audio volume (`pycaw`), read/write approved folders, export **PDF + Word (`.docx`) + Excel + Markdown** reports, and capture high-DPI **screenshots (`.png`) & `.mp4` window recordings**.
- **Durable Scheduled Tasks & Cron Engine:** Schedule one-off delays, recurring intervals, daily routines, and startup workflows that survive PC restarts.
- **Autonomous Coding Agent:** Multi-file project scaffolding, symbol `RepoMap` navigation, `SEARCH/REPLACE` patching, and iterative Plan → Edit → Test → Self-Heal loops.

---

## Quick Start (Windows Installer — Recommended)

1. Download **`DeskPilot-Setup-1.1.1.exe`** from the [Latest GitHub Release](https://github.com/sufi0900/deskpilot/releases/latest).
2. Run the per-user installer (no Python or Node.js installation required).
3. Launch **DeskPilot** — the **Quick Setup Wizard** opens automatically so you can paste any Cloud API key (including free Gemini, Groq, or OpenRouter keys) or connect your local Ollama / LM Studio model in seconds.

*(Your encrypted chats, keys, and settings are stored in `%LOCALAPPDATA%\DeskPilot\data`, completely separate from program files so updates never wipe your data.)*

---

## Run From Source (Developer Mode)

Requires **Windows 10/11**, **Python 3.12**, and **Node.js 20+**:

```powershell
git clone https://github.com/sufi0900/deskpilot.git
cd deskpilot
powershell -NoProfile -ExecutionPolicy Bypass -File .\Setup.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\Start.ps1
```

Optional local voice add-ons:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Setup-Voice.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\Setup-Piper.ps1
```

### Build the Windows `.exe` Installer Locally
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\installer\Build-Installer.ps1
```

### Ship a New Release Automatically (GitHub Actions)
```powershell
.\installer\Release.ps1 1.0.1
```

---

## Project Structure

- `desktop/` — Electron main process (`main.cjs`), encrypted `safeStorage` stores, Cognitive Task Arbiter, Intent Score Engine, Scheduler, and Coding Agent
- `ui/` — React 19 unified assistant, voice, browser, memory, and diagnostics interface (built to `dist/` via `esbuild`)
- `agent/` — Python 3.12 FastAPI engine (`server.py`, `engine_main.py`), Playwright browser worker, Windows automation, screen capture, and speech pipelines
- `tab-extension/` — Manifest V3 Chrome/Edge/Brave extension (`DeskPilot Tabs`) for opt-in live tab reading
- `installer/` — PyInstaller backend sidecar spec, icon generator, local installer builder, and 1-command release script

---

## Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org). *(Application pending — current releases are unsigned until approval.)*

- **Committers, reviewers, and approvers:** [sufi0900](https://github.com/sufi0900)
- Only binaries built by GitHub Actions from this public repository are signed.

**Privacy policy:** This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. Full policy: https://deskpilot-web.vercel.app/privacy

---

## License

MIT License — see [LICENSE](LICENSE).
