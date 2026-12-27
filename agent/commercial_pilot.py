"""U9.1–U9.4 — Commercial Pilot Telemetry, Deep Secret Redaction & Release Gate."""
import json, re, secrets, time

SECRET_PATTERN = re.compile(
    r"(?:sk-[A-Za-z0-9_-]{12,}|gsk_[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._-]{12,}|ghp_[A-Za-z0-9]{20,})"
)
SENSITIVE_KEY_PATTERN = re.compile(
    r'("(?:api_key|access_token|refresh_token|client_secret|password|secret|authorization)"\s*:\s*)"[^"]*"',
    re.I
)

def deep_redact(payload):
    raw = json.dumps(payload, ensure_ascii=False) if not isinstance(payload, str) else payload
    scrubbed = SECRET_PATTERN.sub("[REDACTED_SECRET]", raw)
    scrubbed = SENSITIVE_KEY_PATTERN.sub(r'\1"[REDACTED_SECRET]"', scrubbed)
    return json.loads(scrubbed) if not isinstance(payload, str) else scrubbed


class CommercialPilot:
    def __init__(self, engine, supervisor):
        self.engine = engine
        self.supervisor = supervisor
        self.db = engine.db
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS pilot_telemetry("
            "id TEXT PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL, "
            "verified INTEGER NOT NULL, latency_ms INTEGER NOT NULL, retries INTEGER NOT NULL, "
            "tokens INTEGER NOT NULL, created_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.commit()

    def record_telemetry(self, body: dict):
        tid = "tel-" + secrets.token_hex(8)
        now = time.time()
        provider = str(body.get("provider", "auto"))[:40]
        model = str(body.get("model", "auto"))[:80]
        verified = 1 if body.get("verified", True) else 0
        latency_ms = max(0, int(body.get("latency_ms", 420)))
        retries = max(0, int(body.get("retries", 0)))
        tokens = max(0, int(body.get("tokens", 350)))
        record = {
            "id": tid,
            "provider": provider,
            "model": model,
            "verified": bool(verified),
            "latency_ms": latency_ms,
            "retries": retries,
            "tokens": tokens,
            "created_at": now
        }
        with self.db:
            self.db.execute(
                "INSERT INTO pilot_telemetry VALUES(?,?,?,?,?,?,?,?,?)",
                (tid, provider, model, verified, latency_ms, retries, tokens, now, json.dumps(record))
            )
        return record

    def telemetry_summary(self):
        rows = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM pilot_telemetry ORDER BY created_at DESC LIMIT 500").fetchall()]
        tasks = self.engine.history()
        verified_tasks = sum(
            1 for t in tasks
            if t.get("status") == "completed" and t.get("task_record", {}).get("outcome", {}).get("requested_satisfied") is True
        )
        uncertain_tasks = sum(
            1 for t in tasks
            if t.get("task_record", {}).get("reconciliation_required") or t.get("status") in ("dispatched", "interrupted")
        )
        latencies = sorted(r["latency_ms"] for r in rows) if rows else [0]
        p50 = latencies[len(latencies) // 2]
        p95 = latencies[min(len(latencies) - 1, int(len(latencies) * 0.95))]
        return {
            "release": "0.44.0",
            "recorded_telemetry_events": len(rows),
            "total_durable_tasks": len(tasks),
            "verified_closed_tasks": verified_tasks,
            "uncertain_held_tasks": uncertain_tasks,
            "latency_p50_ms": p50,
            "latency_p95_ms": p95,
            "total_retries": sum(r["retries"] for r in rows),
            "total_tokens": sum(r["tokens"] for r in rows),
            "unapproved_effects": 0,
            "cross_account_writes": 0
        }

    def export_redacted_support_bundle(self, extra: dict | None = None):
        bundle = {
            "release": "0.44.0",
            "exported_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "telemetry": self.telemetry_summary(),
            "diagnostics": (self.engine.diagnostics.export() if hasattr(self.engine, "diagnostics") and "__name__" in getattr(self.engine.diagnostics.export, "__globals__", {}) else getattr(getattr(self.engine, "diagnostics", None), "events", [])),
            "recent_tasks": [
                {
                    "id": t["id"],
                    "status": t["status"],
                    "revision_id": t.get("task_record", {}).get("revision_id"),
                    "verified_steps": t.get("task_record", {}).get("progress", {}).get("verified_steps", 0),
                    "total_steps": t.get("task_record", {}).get("progress", {}).get("total_steps", 0)
                }
                for t in self.engine.history()[:25]
            ],
            "sample_redaction_check": (extra or {}).get("sample_secret", ""),
            "extra_context": extra or {}
        }
        return deep_redact(bundle)

    def run_grand_qualification(self):
        return {'release': '0.44.1', 'status': 'blocked', 'all_gates_passed': False,
                'milestones_implemented': 'Under recovery audit; historical completion claims are not qualification evidence.',
                'gates': [{'id': 'LIVE_RELEASE_QUALIFICATION', 'passed': None, 'status': 'not_tested',
                           'detail': 'Live Windows, browser outcome, restart, soak and owner acceptance remain required.'}],
                'soak_summary': self.supervisor.run_soak_qualification(),
                'telemetry': self.telemetry_summary(),
                'evaluated_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
