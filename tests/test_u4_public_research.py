"""Deep unit tests for U4: live research runner, route comparison, report saving, and deterministic research planning."""
import ast, asyncio, sys, tempfile, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from agent.contracts import Plan, Step
from agent.web_research import save_workspace_research_report, compare_browser_routes, run_live_public_research

def load_compiler():
    tree = ast.parse((ROOT / "agent/core.py").read_text(encoding="utf-8"))
    fn_node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "compile_deterministic_plan")
    ns = {"Plan": Plan, "Step": Step}
    exec(compile(ast.Module(body=[fn_node], type_ignores=[]), str(ROOT / "agent/core.py"), "exec"), ns)
    return ns["compile_deterministic_plan"]

class U4PublicResearchTests(unittest.TestCase):
    def setUp(self):
        self.compiler = load_compiler()

    def test_research_plan_and_route_comparison(self):
        plan = self.compiler("Research next-generation frontier models and save report")
        self.assertIsNotNone(plan)
        self.assertEqual([s.tool for s in plan.steps], ["folder.create", "file.write", "file.read"])
        comp = compare_browser_routes(object(), {"available": True, "tabs": [{"id": 1}]})
        self.assertEqual(comp["recommended_research_route"], "playwright_agent_profile")
        self.assertEqual(len(comp["routes"]), 3)

    def test_live_public_research_and_saved_report(self):
        async def run():
            with tempfile.TemporaryDirectory() as tmp:
                res = await run_live_public_research(tmp, "AI Agent Safety Standards 2026")
                self.assertTrue(res["saved"])
                self.assertEqual(res["verified_sources"], 0)
                self.assertGreaterEqual(len(res["discovery_suggestions"]), 3)
                md_path = Path(tmp) / res["relative_md"]
                html_path = Path(tmp) / res["relative_html"]
                self.assertTrue(md_path.is_file())
                self.assertTrue(html_path.is_file())
                self.assertIn("AI Agent Safety Standards 2026", md_path.read_text(encoding="utf-8"))
        asyncio.run(run())

if __name__ == "__main__":
    unittest.main()
