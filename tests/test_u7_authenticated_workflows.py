"""Unit tests for U7 authenticated workflows, Gmail draft compilation, and write reconciliation."""
import ast, sys, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from agent.contracts import Plan, Step
from agent.task_records import sync_task_record

def load_compiler():
    tree = ast.parse((ROOT / "agent/core.py").read_text(encoding="utf-8"))
    fn_node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "compile_deterministic_plan")
    ns = {"Plan": Plan, "Step": Step}
    exec(compile(ast.Module(body=[fn_node], type_ignores=[]), str(ROOT / "agent/core.py"), "exec"), ns)
    return ns["compile_deterministic_plan"]

class U7AuthenticatedWorkflowsTests(unittest.TestCase):
    def setUp(self):
        self.compiler = load_compiler()

    def test_gmail_draft_planner_pattern(self):
        plan = self.compiler("Prepare Gmail draft to team@example.com with subject Q1 Launch Plan and message Here is our roadmap update.")
        self.assertIsNotNone(plan)
        self.assertEqual(plan.steps[0].tool, "chrome.draft")
        self.assertEqual(plan.steps[0].target, "team@example.com")

    def test_reconcile_write_clears_uncertainty(self):
        task = {
            "id": "123456789012345678901234",
            "prompt": "Test draft write",
            "plan": {"summary": "Write", "steps": [{"tool": "chrome.draft", "target": "test", "text": ""}]},
            "status": "dispatched",
            "log": [{"tool": "chrome.draft", "status": "dispatched", "step_index": 0, "revision_id": "123456789012345678901234:r1"}],
            "reconciliation": "required"
        }
        sync_task_record(task)
        self.assertTrue(task["task_record"]["reconciliation_required"])
        for l in task.get("log", []):
            if l.get("status") in ("dispatched", "uncertain"):
                l["status"] = "completed"
                l["output"] = {"execution_contract": {"requested_satisfied": True, "evidence": {"verified": True}}}
        task["reconciliation"] = "not_required"
        task["status"] = "completed"
        sync_task_record(task)
        self.assertFalse(task["task_record"]["reconciliation_required"])
        self.assertEqual(task["task_record"]["state"], "succeeded")

if __name__ == "__main__":
    unittest.main()
