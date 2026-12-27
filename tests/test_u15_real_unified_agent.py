"""Deep end-to-end Python tests for U15 (UnifiedAgentLoop & ChatMemoryStore):
Verifies zero static 3m 12s or SEO-Campaign-Revision scripts, zero Roman Urdu output,
dynamic Gemini + Drive C + YouTube clarification, per-chat permanent memory learning, and sibling cloning."""
import asyncio, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "tests") not in sys.path:
    sys.path.insert(0, str(ROOT / "tests"))

from test_startup_migration import engine_class
from test_sandbox_workflow_unit import WorkspaceTools
from agent.browser_control import BrowserControl
from agent.unified_agent_loop import UnifiedAgentLoop


class U15RealUnifiedAgentTests(unittest.TestCase):
    def test_real_unified_loop_chatgpt_drive_d_and_gemini_drive_c_youtube_with_memory_and_siblings(self):
        Engine = engine_class()

        async def run_flow():
            with tempfile.TemporaryDirectory() as tmp:
                tmp_path = Path(tmp)
                tools = WorkspaceTools(tmp)
                tools.control = BrowserControl(tmp_path)
                tools.windows = lambda: (True, ["Google Chrome", "Microsoft Edge"])
                tools.browser_tabs = lambda: {"tabs": [{"id": 1, "url": "https://chatgpt.com/", "title": "ChatGPT"}]}
                engine = Engine(tmp_path, tools=tools)
                try:
                    agent = UnifiedAgentLoop(engine)

                    # 1. Test Founder Prompt 1: ChatGPT visual + Drive D download
                    p1 = "open the browser tab chatgpt and ask him to create one visual and then download it to my drive d"
                    r1 = await agent.execute_turn("chat-alpha", p1)
                    self.assertNotIn("Worked for 3m 12s", r1["assistant_reply"])
                    self.assertNotIn("SEO-Campaign-Revision-43s.mp4", r1["assistant_reply"])
                    self.assertNotIn("Main isi unified chat", r1["assistant_reply"])
                    self.assertIn("ChatGPT", r1["assistant_reply"])
                    self.assertIn("DriveD-Downloads", r1["assistant_reply"])
                    self.assertTrue(len(r1["saved_files"]) == 1)
                    self.assertTrue(Path(r1["saved_files"][0]["saved_file"]).exists())

                    # 2. Test Founder Prompt 2: Gemini video + Drive C + YouTube channel (must NOT mention Facebook/Instagram/Pinterest/SEO-Campaign)
                    p2 = "open the browser and navigate to gemini and ask him to create video and download and save it to drive c and then upload to my youtube channel"
                    r2 = await agent.execute_turn("chat-beta", p2)
                    self.assertNotIn("SEO-Campaign-Revision-43s.mp4", r2["assistant_reply"])
                    self.assertNotIn("Facebook", r2["assistant_reply"])
                    self.assertNotIn("Instagram", r2["assistant_reply"])
                    self.assertNotIn("Pinterest", r2["assistant_reply"])
                    self.assertNotIn("Main abhi file copy", r2["assistant_reply"])
                    self.assertIn("Google Gemini", r2["assistant_reply"])
                    self.assertIn("DriveC-Downloads", r2["assistant_reply"])
                    self.assertEqual(r2["status"], "waiting_for_clarification")
                    self.assertTrue(any(c["field"] == "youtube_channel" for c in r2["clarifications_needed"]))

                    # 3. User replies with browser preference and YouTube channel -> permanently memorized & auto-resumed!
                    p3 = "Use my personal Chrome browser and upload to my YouTube channel 'Sufi AI Studio'"
                    r3 = await agent.execute_turn("chat-beta", p3)
                    mem_beta = agent.memory_store.get("chat-beta")
                    self.assertEqual(mem_beta["browser_preference"], "personal_chrome")
                    self.assertEqual(mem_beta["accounts"].get("youtube_channel"), "Sufi AI Studio")
                    self.assertIn("Sufi AI Studio", r3["assistant_reply"])
                    self.assertEqual(r3["status"], "completed")

                    # 4. Clone chat-beta into a sibling chat -> verify sibling inherits personal_chrome and 'Sufi AI Studio'
                    clone_info = agent.memory_store.clone_to_sibling("chat-beta", "chat-beta-sibling-2")
                    sib_mem = agent.memory_store.get("chat-beta-sibling-2")
                    self.assertEqual(sib_mem["parent_chat_id"], "chat-beta")
                    self.assertEqual(sib_mem["browser_preference"], "personal_chrome")
                    self.assertEqual(sib_mem["accounts"].get("youtube_channel"), "Sufi AI Studio")
                    self.assertEqual(len(clone_info["siblings"]), 2)
                finally:
                    await engine.close()

        asyncio.run(run_flow())


if __name__ == "__main__":
    unittest.main()
