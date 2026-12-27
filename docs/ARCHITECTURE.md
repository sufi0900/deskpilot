# Phase 1 architecture and acceptance

Electron owns one Python backend process and a random per-launch token. Its isolated React renderer calls a fixed IPC method/path allowlist. Python listens on loopback only; neither a web-hosted Next.js app nor the mobile dashboard is required. The desktop app must run on the PC being controlled. An optional cloud model would replace planning/transcription providers, not the local execution component.

Command flow: typed instruction or microphone recording → optional local transcription → Ollama structured plan → schema/path validation → visible review → explicit approval → sequential bounded tools → verified outputs and persisted status. The voice recording is temporary and deleted after transcription. Task records persist prompts, plans and results; audio history is not implemented.

Task states: review → running → completed / failed / cancelled. Unsupported requests have no actions and cannot be approved. Unfinished running tasks become interrupted after restart. A task ID can execute only once. A new plan may be prepared after the active task completes or is stopped. Stop also closes the dedicated browser; completed effects remain.

Executor tools operate directly on files, Windows APIs and Playwright. File tools do not move the mouse. Window tools share the real Windows desktop. The independent background Chrome profile avoids using the owner's personal Chrome session; it is not an independent Windows desktop. Future GUI automation must have exclusive ownership of desktop input while active. Browser DOM automation can generally run independently of human input in another browser.

Boundaries: workspace paths reject traversal, reserved names and links; files are new-only. Browser URLs and outgoing requests reject private/local address resolutions and credentials. No generated Python, arbitrary shell or generated JavaScript is executed. Extracted website text is displayed as data, never fed back into an action planner in Phase 1. Dependencies, local-account compromise, DNS races and Windows-specific behavior require further security review.

## Local acceptance checklist
1. Start existing Ollama. Install this separate draft and open it.
2. Folder demo: no folder before approval; three completed steps after approval; read output matches file contents.
3. Ask the same file-write command twice: second write must fail without changing the original file.
4. Public-page demo: opens example.com headlessly and displays page text; personal Chrome remains separate.
5. Window list: choose a uniquely named Notepad window, approve, verify it minimises. Test with PC unlocked.
6. Optional voice setup: Talk → speak → Stop & transcribe → correct/edit transcript → prepare → approve. Repeat in your preferred language. Check microphone privacy indicator disappears after capture stops.
7. Stop a running task; confirm cancelled/failed status with completed outputs retained. Restart the app; task history remains, unfinished tasks are not replayed.
8. Confirm existing PC Assistant remains usable independently.

## Verification in the build environment
22 backend tests cover confinement, refusals, no replay, no overwrite, cancellation, restart recovery, authentication/origin/host checks and approved API execution. Interface build and JavaScript syntax checks pass. An additional simulated UI test checks connection, unavailable-voice gating, visible review and one approval. This does not substitute for Windows, real Chrome, Ollama or microphone acceptance testing.

## 0.7.0 desktop control and approval transport
Incoming owner transcription has an independent promise queue; action dispatch awaits the input queue before interpreting approval. Approval remains bound to exact task ID and input revision. Gemini 2.5 Flash confirmation uses zero thinking budget, 128 output tokens and a 5-second deadline. No offline keyword approval fallback.

Windows UI Automation runs on a dedicated MTA worker. Session opt-in is enforced by LiveTools before plan saving. Controls are bounded, visible, enabled, non-password, identity-bound and single-use. Desktop input requires review; media renaming is an explicitly requested no-overwrite automatic action. Screenshot permission does not grant desktop input permission. Both are separate saved settings.

## 0.7.1 direct Gemini policy
The HTTP /live/start entry point creates a direct-action session. LiveTools checks desktop permission and one-step control-reference rules before executing. All currently supported requested operations run immediately in this session. Destructive operations are not in the contracts. Legacy explicit review sessions remain available internally for manual/Ollama compatibility. The Gemini model declaration excludes approve_plan, and its instructions do not request repeated confirmation. Screen delivery status and post-action snapshots are separate from action-verification evidence.
