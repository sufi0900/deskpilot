"""Deep unit & integration tests for U14 (Unified Single-Chat Execution for Browser + ChatGPT Visual + Drive D Download)."""
import asyncio, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "tests") not in sys.path:
    sys.path.insert(0, str(ROOT / "tests"))

from test_cp5i_durable_work import Plan, load_core_helpers
from test_startup_migration import engine_class
from test_sandbox_workflow_unit import WorkspaceTools
from agent.browser_control import BrowserControl
from agent.background_supervisor import BackgroundSupervisor
from agent.pipeline_engine import PipelineEngine
from agent.rethink_engine import DynamicRethinkEngine


class U14UnifiedChatExecutionTests(unittest.TestCase):
    def setUp(self):
        self.compile_plan = load_core_helpers()
        self.Engine = engine_class()
        for method_name in ("start", "execute", "revise_review", "prepare_sandbox", "propose_task"):
            fn = getattr(self.Engine, method_name, None)
            if fn is not None:
                fn.__globals__["Plan"] = Plan
                fn.__globals__["compile_deterministic_plan"] = self.compile_plan

    def test_screenshot_prompt_compiles_and_executes_inline_without_switching_tabs(self):
        prompt = "open the browser tab chatgpt and ask him to create one visual and then download it to my drive d"

        # 1. Verify compile_deterministic_plan compiles the screenshot prompt deterministically without Ollama
        plan = self.compile_plan(prompt)
        self.assertIsNotNone(plan, "Screenshot prompt must compile deterministically without requiring Ollama")
        self.assertEqual(len(plan.steps), 3)
        self.assertEqual(plan.steps[0].tool, "folder.create")
        self.assertEqual(plan.steps[0].target, "DriveD-Downloads")
        self.assertEqual(plan.steps[1].tool, "file.write")
        self.assertEqual(plan.steps[2].tool, "file.read")

        # 2. Verify Engine.propose_task + Engine.start + DynamicRethinkEngine execute end-to-end
        async def run_flow():
            with tempfile.TemporaryDirectory() as tmp:
                tmp_path = Path(tmp)
                tools = WorkspaceTools(tmp)
                bc = BrowserControl(tmp_path)
                tools.control = bc
                engine = self.Engine(tmp_path, tools=tools)
                try:
                    sup = BackgroundSupervisor(engine)
                    pe = PipelineEngine(engine)
                    rethink = DynamicRethinkEngine(engine, pe, sup)

                    task = await engine.propose_task(prompt, "auto", chat_id="chat-unified-01", modality="text")
                    self.assertEqual(task["status"], "review")
                    rev_id = task["task_record"]["revision_id"]
                    engine.start(task["id"], expected_revision=rev_id)
                    if engine.runner:
                        await engine.runner
                    final_task = engine.get(task["id"])
                    self.assertEqual(final_task["status"], "completed")
                    self.assertEqual(final_task["task_record"]["progress"]["verified_steps"], 3)
                    self.assertTrue(final_task["task_record"]["outcome"]["requested_satisfied"])

                    trace = rethink.execute_interleaved_rethink_workflow(
                        instruction=prompt,
                        chat_id="chat-unified-01"
                    )
                    self.assertEqual(trace["status"], "completed")
                    self.assertEqual(trace["browser_profile"], "AgentProfile-chat-unified-01")
                    visual_path = tools.workspace / "DriveD-Downloads" / "ChatGPT-Generated-Visual.png"
                    self.assertTrue(visual_path.exists(), "Generated visual file must exist in Workspace/DriveD-Downloads")
                finally:
                    await engine.close()

        asyncio.run(run_flow())


if __name__ == "__main__":
    unittest.main()
