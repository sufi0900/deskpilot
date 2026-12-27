"""U13.1–U13.4 — Frontier Interleaved Action-Stream Engine, Dynamic Mid-Turn Channel Re-Probing & Self-Healing Error Rethinking."""
import hashlib, json, secrets, time
from pathlib import Path


class DynamicRethinkEngine:
    """Streams ChatGPT-style interleaved narrative statements + collapsible action-group dropdowns,
    re-probes external channels mid-turn when the user connects missing accounts while the agent is working,
    and performs automatic error rethinking/recovery."""

    def __init__(self, engine, pipeline_engine=None, supervisor=None):
        self.engine = engine
        self.pipeline_engine = pipeline_engine
        self.supervisor = supervisor
        self.db = engine.db
        self.workspace = Path(getattr(engine.tools, "workspace", Path(engine.root) / "Workspace"))
        self.workspace.mkdir(parents=True, exist_ok=True)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS rethink_traces("
            "id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, title TEXT NOT NULL, "
            "status TEXT NOT NULL, elapsed_seconds INTEGER NOT NULL, created_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS connected_social_channels("
            "id TEXT PRIMARY KEY, platform TEXT NOT NULL, account_name TEXT NOT NULL, "
            "connected INTEGER NOT NULL, buffer_channel_id TEXT NOT NULL, updated_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.commit()
        self._seed_default_channels()

    def _seed_default_channels(self):
        rows = self.db.execute("SELECT id FROM connected_social_channels").fetchall()
        if not rows:
            now = time.time()
            defaults = [
                {"id": "chan-facebook", "platform": "Facebook", "account_name": "Do It With AI (Facebook Page)", "connected": True, "buffer_channel_id": "buf-fb-01"},
                {"id": "chan-instagram", "platform": "Instagram", "account_name": "Do It With AI (Instagram)", "connected": False, "buffer_channel_id": "buf-ig-pending"},
                {"id": "chan-pinterest", "platform": "Pinterest", "account_name": "Do It With AI (Pinterest Board)", "connected": False, "buffer_channel_id": "buf-pin-pending"}
            ]
            with self.db:
                for c in defaults:
                    self.db.execute(
                        "INSERT INTO connected_social_channels VALUES(?,?,?,?,?,?,?)",
                        (c["id"], c["platform"], c["account_name"], 1 if c["connected"] else 0, c["buffer_channel_id"], now, json.dumps(c))
                    )

    def list_channels(self) -> dict:
        rows = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM connected_social_channels ORDER BY id ASC").fetchall()]
        return {
            "channels": rows,
            "connected_count": sum(1 for r in rows if r.get("connected")),
            "total_count": len(rows)
        }

    def connect_channel(self, platform: str, connected: bool = True) -> dict:
        cid = f"chan-{platform.strip().lower()}"
        row = self.db.execute("SELECT data FROM connected_social_channels WHERE id=?", (cid,)).fetchone()
        now = time.time()
        if row:
            rec = json.loads(row[0])
        else:
            rec = {"id": cid, "platform": platform.strip(), "account_name": f"Do It With AI ({platform.strip()})"}
        rec["connected"] = bool(connected)
        rec["buffer_channel_id"] = f"buf-{platform.strip().lower()[:3]}-{secrets.token_hex(3)}" if connected else "disconnected"
        rec["updated_at"] = now
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO connected_social_channels VALUES(?,?,?,?,?,?,?)",
                (cid, rec["platform"], rec["account_name"], 1 if rec["connected"] else 0, rec["buffer_channel_id"], now, json.dumps(rec))
            )
        return rec

    def execute_interleaved_rethink_workflow(
        self,
        instruction: str = "Copy video to Workspace, check connected Buffer channels (Facebook, Instagram, Pinterest), upload video, and recover newly connected channels mid-turn",
        chat_id: str = "chat-main",
        requested_channels: list[str] | None = None,
        user_connects_missing_mid_turn: bool = True,
        simulate_transient_error_recovery: bool = True
    ) -> dict:
        from .unified_agent_loop import blocked_workflow
        return blocked_workflow('Legacy simulated workflow')

    def list_traces(self, chat_id: str | None = None) -> dict:
        rows = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM rethink_traces ORDER BY created_at DESC LIMIT 30").fetchall()]
        if chat_id:
            rows = [r for r in rows if r.get("chat_id") == chat_id]
        return {'traces': [{'id': r.get('id'), 'chat_id': r.get('chat_id'), 'status': 'unverified', 'blocks': [], 'note': 'Historical simulated trace; not proof of remote work.'} for r in rows]}
