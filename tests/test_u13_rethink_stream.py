"""Deep unit & integration tests for U13 (DynamicRethinkEngine, Mid-Turn Channel Recovery, and Per-Chat Browser Profiles)."""
import sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "tests") not in sys.path:
    sys.path.insert(0, str(ROOT / "tests"))

from test_startup_migration import engine_class
from agent.browser_control import BrowserControl
from agent.background_supervisor import BackgroundSupervisor
from agent.pipeline_engine import PipelineEngine
from agent.rethink_engine import DynamicRethinkEngine


class U13RethinkStreamTests(unittest.TestCase):
    def test_interleaved_stream_mid_turn_channel_recovery_and_per_chat_browser_profile(self):
        Engine = engine_class()
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            bc = BrowserControl(tmp_path)

            class DummyTools:
                workspace = tmp_path / "Workspace"
                control = bc

            engine = Engine(tmp_path, tools=DummyTools())
            sup = BackgroundSupervisor(engine)
            pe = PipelineEngine(engine)
            rethink = DynamicRethinkEngine(engine, pe, sup)

            # Execute interleaved workflow where Facebook is initially connected,
            # and Instagram + Pinterest are connected mid-turn while Facebook is uploading!
            trace = rethink.execute_interleaved_rethink_workflow(
                instruction="Upload SEO video to Facebook, Instagram, and Pinterest via Buffer",
                chat_id="chat-buffer-01",
                requested_channels=["Facebook", "Instagram", "Pinterest"],
                user_connects_missing_mid_turn=True,
                simulate_transient_error_recovery=True
            )

            self.assertEqual(trace["status"], "completed")
            self.assertEqual(trace["browser_profile"], "AgentProfile-chat-buffer-01")
            self.assertTrue(trace["unified_pc_access"])
            self.assertEqual(trace["initially_connected_channels"], ["Facebook"])
            self.assertEqual(trace["mid_turn_recovered_channels"], ["Instagram", "Pinterest"])
            self.assertEqual(trace["final_uploaded_channels"], ["Facebook", "Instagram", "Pinterest"])
            self.assertTrue(trace["transient_error_self_healed"])

            # Verify interleaved structure: Narrative -> ActionGroup 1 -> Mid-Turn Narrative -> ActionGroup 2 -> Closing Narrative
            block_types = [b["type"] for b in trace["blocks"]]
            self.assertEqual(block_types, ["narrative", "action_group", "narrative", "action_group", "narrative"])

            # Verify inspector drawer has Scheduled, Outputs, and Sources
            drawer = trace["inspector_drawer"]
            self.assertTrue(len(drawer["scheduled"]) >= 1)
            self.assertTrue(len(drawer["outputs"]) >= 1)
            self.assertIn("Local PC Workspace", drawer["sources"])

            # Verify per-chat profile directory was created on disk
            profiles = bc.list_chat_profiles()
            self.assertEqual(len(profiles["bound_chat_profiles"]), 1)
            self.assertEqual(profiles["bound_chat_profiles"][0]["profile_name"], "AgentProfile-chat-buffer-01")


if __name__ == "__main__":
    unittest.main()
