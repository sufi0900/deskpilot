# DeskPilot — Agent & Maintainer Guide

- **Repository:** `https://github.com/sufi0900/deskpilot`
- **Architecture:** Electron 41 (`desktop/main.cjs`) + React 19 (`ui/`, built via `node build.cjs` → `dist/`) + Python 3.12 FastAPI engine (`agent/`, port `8776`) + Manifest V3 Chrome extension (`tab-extension/`).
- **Packaged Data Path:** When `app.isPackaged` is true, `desktop/main.cjs` stores all encrypted user data in `%LOCALAPPDATA%\DeskPilot\data` and spawns `resources/backend/deskpilot-engine.exe`.
- **Never commit runtime data or secrets:** `data/`, `runtime-data/`, `models/`, `.venv/`, `node_modules/`, `backend-dist/`, `dist-installer/`, `*.sqlite3*`, `*.key`, and `.env*` stay gitignored.
- **Releasing a new version:** Commit cleanly on `main` and run `.\installer\Release.ps1 <X.Y.Z>` — GitHub Actions (`.github/workflows/release.yml`) automatically builds the PyInstaller backend sidecar, React UI, `DeskPilot-Setup-<X.Y.Z>.exe`, `SHA256SUMS.txt`, and publishes the GitHub Release.
