# v0.2.1 Ollama diagnostic fix

The former generic conversation error hid whether Ollama timed out, refused a connection or rejected the request. This update exposes the actual service error and extends the local model response timeout from three to nine minutes. The cause on the owner's PC has not yet been confirmed. No automatic retry or action execution is added.

Close the app, merge this ZIP into D:/PC-Voice-Agent, keep data and .venv, run Update.ps1 then Start.ps1. Start a new voice session with qwen3:8b selected. If it fails, copy the complete new error. Existing speech model and data are preserved.

Direct local endpoint test in a separate PowerShell window:

```powershell
ollama list
ollama ps
$body = @{ model = "qwen3:8b"; messages = @(@{ role = "user"; content = "Reply with just OK." }); stream = $false; think = $false } | ConvertTo-Json -Depth 8
Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/chat" -Method Post -ContentType "application/json" -Body $body -TimeoutSec 540 | ConvertTo-Json -Depth 8
```

Open WebUI may use a different endpoint. A successful simple request does not prove schema compatibility. Share the actual new error before changing model settings or removing validation. Checks: 32 backend tests plus simulated speech and interface checks. Real owner-PC diagnosis is pending.
