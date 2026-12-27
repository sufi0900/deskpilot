"""CP5i backend tests: deterministic task compilation, origin-bound task proposals, revision-fenced approval, and verified task closure."""
import ast, asyncio, copy, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "tests") not in sys.path:
    sys.path.insert(0, str(ROOT / "tests"))

try:
    from agent.contracts import Plan, Step
except Exception:
    from agent.tool_policy import OPERATIONS
    class Step:
        def __init__(self, tool="", target="", text="", **extra):
            if extra or tool not in OPERATIONS or len(str(target)) > 1000 or len(str(text)) > 120000:
                raise ValueError("INVALID_PLAN")
            self.tool = tool
            self.target = str(target)
            self.text = str(text)
        def model_dump(self):
            return {"tool": self.tool, "target": self.target, "text": self.text}

    class Plan:
        def __init__(self, summary="", steps=None, **extra):
            if extra or not isinstance(summary, str) or len(summary) > 2000 or steps is None or len(steps) > 8:
                raise ValueError("INVALID_PLAN")
            self.summary = summary
            self.steps = [s if isinstance(s, Step) else Step(**s) for s in steps]
        @classmethod
        def model_validate(cls, data):
            if isinstance(data, cls):
                return data
            if not isinstance(data, dict):
                raise ValueError("INVALID_PLAN")
            return cls(**data)
        def model_dump(self):
            return {"summary": self.summary, "steps": [s.model_dump() for s in self.steps]}

from test_startup_migration import engine_class
from test_sandbox_workflow_unit import WorkspaceTools


def load_core_helpers():
    tree = ast.parse((ROOT / "agent/core.py").read_text(encoding="utf-8"))
    fn_node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "compile_deterministic_plan")
    ns = {"Plan": Plan}
    exec(compile(ast.Module(body=[fn_node], type_ignores=[]), str(ROOT / "agent/core.py"), "exec"), ns)
    return ns["compile_deterministic_plan"]


class CP5iDurableWorkTests(unittest.TestCase):
    def setUp(self):
        self.compile_plan = load_core_helpers()
        self.Engine = engine_class()
        for method_name in ("start", "execute", "revise_review", "prepare_sandbox", "propose_task"):
            fn = getattr(self.Engine, method_name, None)
            if fn is not None:
                fn.__globals__["Plan"] = Plan
                fn.__globals__["compile_deterministic_plan"] = self.compile_plan

    def test_compile_deterministic_plan_variants(self):
        p1 = self.compile_plan("Create a folder named Reports, write Reports/q1.txt with Revenue up 15%, then read it back")
        self.assertIsNotNone(p1)
        self.assertEqual([s.tool for s in p1.steps], ["folder.create", "file.write", "file.read"])
        self.assertEqual(p1.steps[0].target, "Reports")
        self.assertEqual(p1.steps[1].target, "Reports/q1.txt")
        self.assertEqual(p1.steps[1].text, "Revenue up 15%")
        self.assertEqual(p1.steps[2].text, "Revenue up 15%")

        p2 = self.compile_plan("Open https://example.com and read the page")
        self.assertIsNotNone(p2)
        self.assertEqual([s.tool for s in p2.steps], ["browser.open", "browser.read"])
        self.assertEqual(p2.steps[0].target, "https://example.com")

        p3 = self.compile_plan("List open windows")
        self.assertIsNotNone(p3)
        self.assertEqual([s.tool for s in p3.steps], ["windows.list"])

    def test_propose_revise_approve_and_verify_close(self):
        async def run():
            with tempfile.TemporaryDirectory() as tmp:
                engine = self.Engine(Path(tmp), tools=WorkspaceTools(tmp))
                try:
                    task = await engine.propose_task(
                        "Create a folder named Notes, write Notes/todo.txt with Check CP5i task closure, then read it back",
                        model="auto",
                        chat_id="chat-cp5i-01",
                        turn_id="turn-cp5i-01",
                        modality="voice_call"
                    )
                    self.assertEqual(task["status"], "review")
                    self.assertEqual(task["chat_id"], "chat-cp5i-01")
                    self.assertEqual(task["modality"], "voice_call")
                    rec1 = task["task_record"]
                    self.assertEqual(rec1["origin"]["chat_id"], "chat-cp5i-01")
                    self.assertEqual(rec1["revision_id"], f"{task['id']}:r1")

                    # Revise plan before approval (r1 -> r2)
                    revised_plan = copy.deepcopy(task["plan"])
                    revised_plan["steps"][1]["text"] = "Updated CP5i text"
                    revised_plan["steps"][2]["text"] = "Updated CP5i text"
                    task2 = engine.revise_review(
                        task["id"],
                        expected_revision=rec1["revision_id"],
                        goal="Updated CP5i goal",
                        plan=revised_plan
                    )
                    rec2 = task2["task_record"]
                    self.assertEqual(rec2["revision_id"], f"{task['id']}:r2")

                    # Stale approval with r1 must reject
                    with self.assertRaisesRegex(ValueError, "STALE_TASK_REVISION"):
                        engine.start(task["id"], expected_revision=rec1["revision_id"])

                    # Approve with r2 and wait for background execution to complete
                    engine.start(task["id"], expected_revision=rec2["revision_id"])
                    if engine.runner:
                        await engine.runner
                    final_task = engine.get(task["id"])
                    self.assertEqual(final_task["status"], "completed")
                    self.assertEqual(final_task["task_record"]["state"], "succeeded")
                    self.assertTrue(final_task["task_record"]["outcome"]["requested_satisfied"])
                    self.assertEqual(final_task["task_record"]["progress"]["verified_steps"], 3)
                finally:
                    await engine.close()
        asyncio.run(run())


if __name__ == "__main__":
    unittest.main()
