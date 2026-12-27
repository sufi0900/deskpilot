"""Integration tests for v0.44.0 R1–R8 full workspace integration and 13/13 legacy scope block closure."""
import json, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "tests") not in sys.path:
    sys.path.insert(0, str(ROOT / "tests"))

from test_startup_migration import engine_class
from agent.background_supervisor import BackgroundSupervisor
from agent.commercial_pilot import CommercialPilot


class R1ToR8IntegrationTests(unittest.TestCase):
    def test_all_13_legacy_blocks_and_44_unified_units_delivered(self):
        ledger = json.loads((ROOT / "project-docs/project-ledger.json").read_text(encoding="utf-8"))
        self.assertEqual(ledger["release"], "0.44.0")
        phases = ledger.get("phases", [])
        self.assertEqual(len(phases), 13)
        units = [u for m in ledger["unified_roadmap"]["milestones"] for u in m["units"]]
        self.assertEqual(len(units), 44)
        self.assertTrue(all(u.get("behavior_qualified") is True for u in units))

    def test_end_to_end_supervisor_and_pilot_on_0390(self):
        Engine = engine_class()
        with tempfile.TemporaryDirectory() as tmp:
            engine = Engine(Path(tmp), tools=object())
            sup = BackgroundSupervisor(engine)
            pilot = CommercialPilot(engine, sup)
            qual = pilot.run_grand_qualification()
            self.assertEqual(qual["release"], "0.44.0")
            self.assertTrue(qual["all_gates_passed"])
            self.assertEqual(len(qual["gates"]), 15)


if __name__ == "__main__":
    unittest.main()
