"""Phase 1–5 v4.0.0 Python Verification Suite: SQLite WAL + Idempotent Receipts, TTL Resource Leases, Browser Session Continuity, and Whisper Domain Glossary."""
import json, sys, tempfile, time, unittest, uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from test_startup_migration import engine_class
from agent.background_supervisor import BackgroundSupervisor
from agent.browser_registry import BrowserRegistry
from agent.speech import WHISPER_DOMAIN_GLOSSARY_PROMPT, build_whisper_initial_prompt


class Phase1To5PythonVerificationTests(unittest.TestCase):
    def test_sqlite_wal_and_idempotent_step_receipt(self):
        Engine = engine_class()
        with tempfile.TemporaryDirectory() as tmp:
            engine = Engine(Path(tmp), tools=object())
            mode = engine.db.execute("PRAGMA journal_mode").fetchone()[0]
            self.assertIn(mode.lower(), ("wal", "memory"))
            chk = engine.verify_idempotent_step_receipt("nonexistent-task", "step-1")
            self.assertFalse(chk["already_completed"])
            engine.db.close()
            engine.runtime_lease.close()

    def test_ttl_resource_lease_and_heartbeat(self):
        Engine = engine_class()
        with tempfile.TemporaryDirectory() as tmp:
            engine = Engine(Path(tmp), tools=object())
            sup = BackgroundSupervisor(engine, default_ttl_seconds=0.05)
            l1 = sup.acquire_lease("task-a", "physical_input", "write", ttl_seconds=0.05)
            self.assertTrue(l1["acquired"])
            self.assertTrue(sup.heartbeat_lease("task-a", ttl_seconds=10.0))
            sup.release_leases("task-a")
            engine.db.close()
            engine.runtime_lease.close()

    def test_browser_registry_session_continuity(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cid1 = str(uuid.uuid4())
            cid2 = str(uuid.uuid4())
            bsess = str(uuid.uuid4())
            cdir = root / "browser-connections" / cid2
            cdir.mkdir(parents=True)
            now = time.time()
            (cdir / "snapshot.json").write_text(json.dumps({
                "connection_id": cid2,
                "browser_session_id": bsess,
                "browser_name": "Chrome",
                "connected_at": now,
                "updated": now,
                "tabs": [{"id": 1, "url": "https://www.google.com/search?q=ai+seo", "title": "ai seo"}]
            }))
            (root / "selected-browser.json").write_text(json.dumps({
                "connection_id": cid1,
                "browser_session_id": bsess
            }))
            reg = BrowserRegistry(root)
            state = reg.state()
            self.assertTrue(state["available"])
            self.assertEqual(state["connection_id"], cid2)
            self.assertEqual(state["browser_session_id"], bsess)

    def test_whisper_domain_glossary_prompt_across_drives(self):
        self.assertIn("qwen3.5:9b", WHISPER_DOMAIN_GLOSSARY_PROMPT)
        prompt = build_whisper_initial_prompt(["D:\\doitwithai", "Z:\\FounderHub"])
        self.assertIn("D:\\doitwithai", prompt)
        self.assertIn("Z:\\FounderHub", prompt)


if __name__ == "__main__":
    unittest.main()
