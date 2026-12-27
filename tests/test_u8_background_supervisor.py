"""Deep unit tests for U8 & U9: SQLite BackgroundSupervisor schedules, annotations, staged drafts, and CommercialPilot 11-gate qualification."""
import sys, tempfile, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from test_startup_migration import engine_class
from agent.background_supervisor import BackgroundSupervisor
from agent.commercial_pilot import CommercialPilot

class U8AndU9SupervisorPilotTests(unittest.TestCase):
    def test_sqlite_schedules_annotations_staged_drafts_and_grand_qualification(self):
        Engine = engine_class()
        with tempfile.TemporaryDirectory() as tmp:
            engine = Engine(Path(tmp), tools=object())
            sup = BackgroundSupervisor(engine)
            pilot = CommercialPilot(engine, sup)

            # 1. Create, toggle, and list persistent schedule
            sched = sup.create_schedule("Morning Duplicate Check", "Find duplicates in folder Workspace", cadence="daily")
            self.assertTrue(sched["enabled"])
            toggled = sup.toggle_schedule(sched["id"], False)
            self.assertFalse(toggled["enabled"])
            self.assertEqual(len(sup.list_schedules()["schedules"]), 1)

            # 2. Save visual annotation and invalidate on layout revision change
            ann = sup.save_annotation({"mode": "guide", "shape": "circle", "layout_revision": 1, "label": "Save button"})
            self.assertTrue(ann["valid"])
            inv = sup.invalidate_annotations(2)
            self.assertEqual(inv["invalidated_count"], 1)
            self.assertEqual(len(inv["active_annotations"]), 0)

            # 3. Stage authenticated draft and verify ACCOUNT_MISMATCH guard
            draft = sup.stage_authenticated_draft({"service": "gmail", "account": "sufian@example.com", "observed_account": "sufian@example.com", "to": "team@example.com", "subject": "Update", "body": "Ready"})
            self.assertTrue(draft["draft_saved"])
            self.assertFalse(draft["send_authorized"])
            with self.assertRaisesRegex(ValueError, "ACCOUNT_MISMATCH"):
                sup.stage_authenticated_draft({"service": "gmail", "account": "sufian@example.com", "observed_account": "wrong@example.com", "to": "team@example.com", "subject": "Update", "body": "Ready"})

            # 4. Record telemetry and run 11-gate grand qualification
            pilot.record_telemetry({"provider": "chatgpt", "model": "gpt-5", "verified": True, "latency_ms": 610, "tokens": 480})
            qual = pilot.run_grand_qualification()
            self.assertTrue(qual["all_gates_passed"])
            self.assertEqual(len(qual["gates"]), 15)

            sup.delete_schedule(sched["id"])
            self.assertEqual(len(sup.list_schedules()["schedules"]), 0)
            engine.db.close(); engine.runtime_lease.close()

if __name__ == "__main__":
    unittest.main()
