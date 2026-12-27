"""U10.1–U10.4 — Progress-Aware Wait Engine, Live Milestone Narrator (10%->50%->80%->100%) & Multi-Stage Cross-Surface Pipelines."""
import asyncio, hashlib, json, secrets, time
from pathlib import Path

MILESTONE_THRESHOLDS = (10, 25, 50, 80, 100)


def format_progress_narration(stage_name: str, percent: int, detail: str = "") -> dict:
    p = max(0, min(100, int(percent)))
    if p >= 100:
        en = f"{stage_name} is 100% complete. Moving to the next step."
        ur = f"Bas {stage_name} 100% complete ho gayi hai! Ab agle step par ja rahe hain."
    elif p >= 80:
        en = f"{stage_name} is at {p}% — almost finished."
        ur = f"Abhi {stage_name} chal rahi hai — {p}% ho gaya, bas complete hone wali hai."
    elif p >= 50:
        en = f"{stage_name} is halfway done ({p}%)."
        ur = f"Abhi {stage_name} jari hai — {p}% mukammal ho gaya hai."
    elif p >= 10:
        en = f"{stage_name} is in progress ({p}% completed)."
        ur = f"Abhi {stage_name} ho rahi hai — {p}% ho gaya hai, main wait kar raha hoon."
    else:
        en = f"Starting {stage_name} ({p}%)..."
        ur = f"{stage_name} shuru ho gayi hai ({p}%)..."
    return {
        "stage_name": stage_name,
        "percent": p,
        "detail": detail,
        "message_en": en,
        "message_ur": ur,
        "active_waiting": p < 100,
        "never_timeout_while_progressing": True,
        "recorded_at": time.time()
    }


class PipelineEngine:
    """Manages long-running multi-stage Browser <-> PC Folder <-> Platform Upload pipelines with heartbeat wait sense."""

    def __init__(self, engine):
        self.engine = engine
        self.db = engine.db
        self.workspace = Path(getattr(engine.tools, "workspace", Path(engine.root) / "Workspace"))
        self.workspace.mkdir(parents=True, exist_ok=True)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS durable_pipelines("
            "id TEXT PRIMARY KEY, title TEXT NOT NULL, chat_id TEXT, agent_id TEXT, "
            "status TEXT NOT NULL, current_stage INTEGER NOT NULL, total_stages INTEGER NOT NULL, "
            "percent INTEGER NOT NULL, last_heartbeat_at REAL NOT NULL, created_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.commit()

    def compile_multi_stage_pipeline(self, instruction: str, chat_id: str | None = None, agent_id: str | None = None, target_folder: str = "CampaignAssets", item_count: int = 10, platform: str = "Pinterest") -> dict:
        clean_instr = (instruction or "").strip()[:4000]
        if not clean_instr:
            raise ValueError("INVALID_PIPELINE: Supply a multi-stage pipeline instruction.")
        pid = "pipe-" + secrets.token_hex(8)
        now = time.time()
        count = max(1, min(int(item_count or 10), 50))
        folder_rel = (target_folder or "CampaignAssets").strip().strip("/\\")
        stages = [
            {
                "index": 0,
                "id": "stage_browser_generate",
                "name": f"Browser Generation (ChatGPT · {count} assets)",
                "surface": "isolated_browser",
                "status": "pending",
                "percent": 0,
                "wait_policy": "active_waiting_heartbeat",
                "description": f"Open dedicated AgentControlProfile in ChatGPT, submit prompts for {count} high-quality assets, and wait for generation completion without session timeout."
            },
            {
                "index": 1,
                "id": "stage_pc_download_verify",
                "name": f"PC Folder Download & Byte/SHA-256 Verification ({folder_rel})",
                "surface": "pc_filesystem",
                "status": "pending",
                "percent": 0,
                "wait_policy": "active_waiting_byte_progress",
                "target_folder": folder_rel,
                "expected_items": count,
                "description": f"Download all {count} generated files into Workspace/{folder_rel}, monitor byte progress (10% -> 50% -> 80% -> 100%) until temp (.crdownload/.part) files finish, and verify SHA-256 integrity."
            },
            {
                "index": 2,
                "id": "stage_platform_upload",
                "name": f"Platform Batch Upload & Description Entry ({platform})",
                "surface": "isolated_browser",
                "status": "pending",
                "percent": 0,
                "wait_policy": "active_waiting_upload_progress",
                "platform": platform,
                "description": f"Open dedicated {platform} browser profile, upload all {count} verified assets one by one with tailored titles/descriptions, and wait for 100% upload confirmation."
            },
            {
                "index": 3,
                "id": "stage_final_report",
                "name": "Verified Multi-Stage Completion Report",
                "surface": "assistant_report",
                "status": "pending",
                "percent": 0,
                "wait_policy": "immediate",
                "description": f"Compile final receipt with all {count} downloaded file paths, SHA-256 hashes, and {platform} publication statuses."
            }
        ]
        record = {
            "id": pid,
            "title": clean_instr[:140],
            "instruction": clean_instr,
            "chat_id": chat_id or "chat-main",
            "agent_id": agent_id or "agent-main",
            "target_folder": folder_rel,
            "item_count": count,
            "platform": platform,
            "status": "planned",
            "active_waiting": False,
            "unlimited_session_survival": False,
            "current_stage": 0,
            "total_stages": len(stages),
            "percent": 0,
            "stages": stages,
            "progress_narrations": [],
            "artifacts": [],
            "last_heartbeat_at": now,
            "created_at": now
        }
        self._save(record)
        return record

    def _save(self, record: dict):
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO durable_pipelines VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                (
                    record["id"],
                    record["title"],
                    record.get("chat_id"),
                    record.get("agent_id"),
                    record["status"],
                    int(record["current_stage"]),
                    int(record["total_stages"]),
                    int(record["percent"]),
                    float(record["last_heartbeat_at"]),
                    float(record["created_at"]),
                    json.dumps(record)
                )
            )

    @staticmethod
    def _unverified_view(record):
        return {**record, 'status': 'unverified', 'active_waiting': False,
                'percent': 0, 'stages': [], 'artifacts': [], 'progress_narrations': [],
                'final_report': 'Historical pipeline record is unverified. No live generation or upload is established.',
                'historical_record_preserved': True}

    def get_pipeline(self, pipeline_id: str) -> dict:
        row = self.db.execute("SELECT data FROM durable_pipelines WHERE id=?", (pipeline_id,)).fetchone()
        if not row:
            raise ValueError("PIPELINE_NOT_FOUND: Pipeline ID does not exist.")
        return self._unverified_view(json.loads(row[0]))

    def list_pipelines(self, chat_id: str | None = None) -> dict:
        rows = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM durable_pipelines ORDER BY created_at DESC LIMIT 50").fetchall()]
        if chat_id:
            rows = [r for r in rows if r.get("chat_id") == chat_id]
        return {'pipelines': [self._unverified_view(r) for r in rows]}

    def record_wait_heartbeat(self, pipeline_id: str, stage_index: int, percent: int, bytes_done: int = 0, bytes_total: int = 0, detail: str = "") -> dict:
        from .unified_agent_loop import blocked_workflow
        return blocked_workflow('Caller-supplied progress')

    async def execute_pipeline_simulation(self, pipeline_id: str) -> dict:
        from .unified_agent_loop import blocked_workflow
        return blocked_workflow('Legacy simulated workflow')
