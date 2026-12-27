"""Unit tests for U9 commercial release readiness, server wiring, UI/UX layout CSS, and documentation catalog."""
import json, sys, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


class U9CommercialReleaseTests(unittest.TestCase):
    def test_ledger_all_44_units_and_snapshot_ready_for_build(self):
        pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
        ledger = json.loads((ROOT / "project-docs/project-ledger.json").read_text(encoding="utf-8"))
        self.assertEqual(pkg["version"], "0.44.0")
        self.assertEqual(ledger["release"], "0.44.0")
        self.assertTrue(any(s.get("release") == "0.44.0" for s in ledger.get("snapshots", [])))
        milestones = ledger["unified_roadmap"]["milestones"]
        self.assertEqual(len(milestones), 10)
        units = [u for m in milestones for u in m["units"]]
        self.assertEqual(len(units), 44)
        self.assertTrue(all(u.get("implemented") is True for u in units))
        self.assertTrue(all(e.get("request") and e.get("hurdle") and e.get("decision") and e.get("evidence") for e in ledger["events"]))

    def test_documentation_catalog_is_array_and_contains_release_0380(self):
        catalog = json.loads((ROOT / "ui/documentation.generated.json").read_text(encoding="utf-8"))
        self.assertIsInstance(catalog, list)
        self.assertGreater(len(catalog), 100)
        rel_doc = next((d for d in catalog if d.get("id") == "RELEASE-0.44.0.md"), None)
        self.assertIsNotNone(rel_doc)
        self.assertEqual(rel_doc["category"], "Current plan")

    def test_server_and_ui_bundle_wiring_complete(self):
        server_txt = (ROOT / "agent/server.py").read_text(encoding="utf-8")
        self.assertIn("supervisor=BackgroundSupervisor(engine)", server_txt)
        self.assertIn("pilot=CommercialPilot(engine,supervisor)", server_txt)
        self.assertIn("return supervisor.save_annotation(body)", server_txt)
        self.assertIn("'release':'0.44.0'", server_txt)

        for css_file in ["ui/style.css", "dist/style.css"]:
            css = (ROOT / css_file).read_text(encoding="utf-8")
            for selector in [".durable-work-service", ".durable-work-propose-row", ".durable-work-phase-grid", ".durable-work-card", ".verified-closed-badge"]:
                self.assertIn(selector, css)

        dist_js = (ROOT / "dist/app.js").read_text(encoding="utf-8")
        self.assertIn('var Em="0.44.0";', dist_js)
        self.assertIn('var $a=[{', dist_js)
        for route in ["/research/run", "/research/route-comparison", "/files/organize-preview", "/files/duplicates", "/guidance/annotate", "/knowledge/packs/search", "/workflows/stage-draft", "/supervisor/schedules", "/supervisor/soak-run", "/release/qualify", "/release/support-bundle"]:
            self.assertIn(route, dist_js)


if __name__ == "__main__":
    unittest.main()
