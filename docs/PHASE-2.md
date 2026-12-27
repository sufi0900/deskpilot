# Phase 2 draft — Live voice sessions, version 0.2.0

Built 8 October 2026. Status: implemented prototype, automated checks passed; owner Windows/audio acceptance pending. PC Assistant remains unchanged and separate. This release implements automatic turn-based conversation, not streaming transcription/full-duplex audio or voice barge-in.

## Existing installation
1. Close the PC Voice Agent window and wait for its terminal to return. Keep Ollama running.
2. Back up your current source if wanted. Copy the new archive's PC-Voice-Agent contents into D:\PC-Voice-Agent, replacing code files. Do not delete .venv, data, SpeechModel, Workspace or task databases.
3. Run:
```powershell
cd D:\PC-Voice-Agent
powershell -NoProfile -ExecutionPolicy Bypass -File .\Update.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\Start.ps1
```
Update refreshes dependencies and builds the interface; the existing speech model is preserved. New users run Setup.ps1 and optional Setup-Voice.ps1 instead. PyAV is pinned to 18.1.0 with faster-whisper 1.2.1 to prevent the known metadata_errors failure.

## New interface
Live conversation appears above the existing tools. Select a microphone or use Windows default input, then Start voice session. Permission is requested normally. Initial microphone labels may be unavailable until permission has been granted; restart a session after changing device choice.

Speak clearly, then leave about 1.2 seconds of silence. The interface shows Listening, Transcribing, Thinking and Speaking. It detects speech from a simple local amplitude threshold, rather than a trained voice-activity model. Loud background noise and very soft speech can affect detection. A turn is capped at 30 seconds and 8 MiB; quiet periods cycle without submitting a command. Headphones are recommended during initial testing.

Listening pauses while processing and speaking, so the assistant should not hear its own reply. It resumes after the spoken reply, with a short settling delay. This is automatic turn-taking, not simultaneous listening and speaking. Microphone tracks remain owned by the session and disabled during processing/playback; End session releases them. No wake word or screen-off Android behavior is included.

Replies use an installed local English Windows speech voice through speechSynthesis. If no local English voice is available, the app shows the reply and explains the missing voice. It does not silently choose a remote voice. Speech quality/availability and latency require Windows testing. Conversation reasoning uses the selected Ollama model; STT uses the existing optional local speech model. No API key is required.

Interrupt reply is an on-screen button. It stops spoken playback; with a pending plan it returns to plan review, otherwise it resumes listening. Speaking “Stop” during playback cannot interrupt because this draft intentionally is not listening then. End session and the top Stop control immediately stop local capture/playback and request backend cancellation. Already-running CPU transcription may finish its calculation, but a closed session discards the result and cannot execute it. Completed actions are not undone.

## PC commands and approvals
Ask for one of the Phase 1-supported actions. The assistant can ask questions and use recent conversation context. A generated plan appears in Task review & results and voice listening waits. Click Approve & run to execute it. After execution, choose Continue listening and ask about the result or give another instruction. The backend supplies the observed last-task result to that follow-up.

Spoken “yes” does not execute a plan. There is no voice-only approval in this draft. Choosing Continue listening and giving another turn replaces an unexecuted old plan; End session cancels a pending review plan. Task IDs cannot replay. Unsupported actions must be explained rather than represented as executed.

The tools are still folder.create, file.write (new only), file.read, public browser.open/read, windows.list and unique exact-title window.minimize. This phase does not add arbitrary clicks, screen vision, authenticated website control, phone task submission, cloud models or the shared PC Assistant lease. It also does not promise a fully autonomous Incredible-like feature set yet.

## Session context and storage
Recent turns are held in the conversation and stored in tasks.sqlite3's conversations table, capped at 20 messages per session. The model sees at most 16 recent messages plus current observations. Starting a new session starts new context. Previous sessions are not automatically reactivated after restart. The current conversation panel shows only the active session; a history browsing/deletion UI is not implemented yet. Task and conversation text can contain private content; protect the data folder. Raw audio is temporary and removed after STT. No cloud fallback or transcript telemetry is added.

## Acceptance on the owner's PC
1. Start session. Ask “Can you hear me?” Verify a transcript, a relevant text reply and audible English playback.
2. State a simple fact, then ask a related follow-up. Check same-session context.
3. Speak a short Pakistani Urdu question. Check transcript accuracy and English reply separately.
4. Ask “Create a new folder named VoiceTest01.” Verify no folder exists before approval. Approve, then Continue listening and ask “Did the action complete?” Check the filesystem and logged result rather than only speech.
5. Request an unsupported action or ambiguous window. Check it asks/explains and does not silently perform another action.
6. While speaking, click Interrupt reply. Check playback stops and the appropriate listening/review state returns.
7. End session during listening, thinking and pending plan review. Confirm mic privacy indicator is released, late replies do not appear and a pending review plan cannot execute after cancellation.
8. Disconnect/stop Ollama, try a turn, then recover and Continue listening. Check visible error and no unintended action.
9. Switch between physical and virtual microphones between sessions. Verify actual capture; a connected meter alone is insufficient.
10. Check the existing folder demo and typed planner still work after ending the session.

Record microphone, noise conditions, model, capture time, STT delay, model delay, response delay and outcome. No end-to-end latency measurements are available from the build machine.

## Build evidence
26 Python tests pass, including four conversation tests for follow-up context, no automatic execution, invalid path rejection, cancellation and single-session/result context. Simulated UI approval flow and simulated automatic speech-turn/playback/resume/track-cleanup checks pass. Production interface build and main-process syntax check pass. These tests mock the audio/model/browser where appropriate; real Windows microphones, voices, Ollama output and hardware were not certified in this environment.
