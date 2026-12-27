# PC Voice Agent 2.3.2

## What changed

The original archive passed 151 of 153 stability tests on Linux with Node 24. The general desktop planner was overwritten by a second assignment in round zero. The resulting fallback could claim a paste when the user only requested window inspection. A nested Node test process also inherited the outer runner environment and misreported its repair outcome.

The repaired routing preserves dedicated tab and file operations. The atomic planner receives the last tool observation, input names, clipboard readiness and source readiness. A failed step, malformed model reply, or exhausted step budget stops the chain. Only completed chains qualify for procedural memory. The local Qwen planner retains its 4096-token context and disabled thinking. Cloud planner requests use the selected provider adapter.

Browser read and close actions use the Python controller task lifecycle and chat ID. Web-to-editor transfers use observed page text, preserve an existing unnamed destination by opening a fresh tab, and check the selected tab, foreground window, clipboard and editor text. An app without the required accessibility patterns can return an unverified result. The deterministic transfer copies source text verbatim. Ambiguous browser tab titles stop the close operation.

Window screenshots check foreground identity and tab selection. A failed window capture returns a failure. Timed recordings and start/stop use FFmpeg gdigrab on Windows and require ffmpeg.exe on PATH. Atomic file search now supplies shell folders and mounted drives to the search engine. File transfers reserve the destination exclusively and verify the copy before removing the source on a move.

Validation on Linux with Node 24 passed all 153 stability tests and eight additional failure-path tests. The two existing browser fixtures now supply the same task and observation fields as the Python controller. The original test assertions were retained.

## Windows acceptance

Extract into a new folder. Run Setup.ps1 and Start.ps1. The standard setup requires Node.js LTS and Python 3.12. Set the local model in the app. Leave PC_AGENT_HEADLESS_TEST unset during desktop operation.

| Exercise | Evidence to inspect |
| --- | --- |
| Say “hi” and then ask which windows are open | The greeting has no action receipt. Window inspection lists real titles. |
| In Notepad open two scratch tabs, then ask for a screenshot of its first tab | Compare the saved PNG with the selected tab. Request a nonexistent tab and check that no PNG is returned. |
| Copy text from a short explicit webpage into Notepad while an unsaved draft is selected | The draft stays intact, a new tab contains matching text, and the UI reports the outcome. Repeat with a named clean tab. |
| Open a LinkedIn desktop window and ask what is visible | The response quotes visible UIA labels, or reports that the window could not be inspected. |
| Open two browser tabs with the same title and request a close by title | The ambiguous atomic close is declined. A unique URL closes only its matching tab. |
| Start recording, move a window, and stop recording. Also request a timed clip. | Play both files and compare motion, duration and requested capture area. |
| Copy a disposable file between drives and repeat into an existing destination | Verify the bytes at the destination and that the collision preserves both files. |

Run the headless tests in a separate PowerShell session with `$env:PC_AGENT_HEADLESS_TEST='1'`, then `node --test tests/phase1-v0450-stability.cjs tests/atomic-failure-receipts.cjs`. Windows UIA focus, installed-app behavior, FFmpeg playback, cloud credentials, live voice input and RX 580 model performance require testing on the target installation. The prebuilt renderer is included from the supplied archive.
