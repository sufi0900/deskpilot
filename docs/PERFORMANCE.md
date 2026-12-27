# v0.2.2 performance measurement update

Owner confirmed voice conversation, audible replies and approved folder creation. Owner measured roughly 5–15 seconds and showed qwen3:8b at 100% GPU with context 8192. The distribution of that delay is not yet known.

This update measures client elapsed transcription, thinking and voice-start time. Total-to-audio starts when recording stops, includes transport and processing, and ends at the speech playback start event. It excludes the 1.2-second end-of-speech silence detector and excludes reply playback duration. If no audio starts, total-to-audio remains unavailable. Values are measurements, not performance promises.

Ollama requests now retain the model for 15 idle minutes after a request. This consumes GPU/RAM longer; End Session stops listening/work but does not force-unload Ollama, which may be shared with Open WebUI. There is no proactive model warm-up, so the first request can still load slowly. Conversation requests include the latest 12 messages (six exchanges) rather than 16; saved history remains up to 20 messages per session. Older follow-up references may require restating details.

Local English Windows voice initialization waits for voiceschanged for up to two seconds before reporting a missing voice. Successful playback clears the voice/session error display. Playback errors are shown. End Session cancels a pending voice-initialization wait.

Upgrade: close the app, merge release files into D:/PC-Voice-Agent while preserving data and .venv, run Update.ps1 then Start.ps1. No new model download is required.

Test three short turns, record the displayed stage timings, and compare first and subsequent turns. Check audible replies, End Session, and an approved folder task. Repeat after a fresh app start to check voice availability. Real hardware performance improvement remains unverified until the owner reports these measurements. This release does not add Gemini, streaming audio or full-duplex speech.
