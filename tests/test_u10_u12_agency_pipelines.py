"""Deep unit & integration tests for U10 (PipelineEngine & ProgressWaitMonitor) and U11–U12 (AgencyGraph 3-Tier Hierarchy)."""
import asyncio, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "tests") not in sys.path:
    sys.path.insert(0, str(ROOT / "tests"))

from test_startup_migration import engine_class
from agent.pipeline_engine import PipelineEngine
from agent.agency_graph import AgencyGraph


class U10ToU12AgencyAndPipelinesTests(unittest.TestCase):
    def test_u10_multi_stage_pipeline_execution_and_progress_narrations(self):
        Engine = engine_class()
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            class DummyTools:
                workspace = tmp_path / "Workspace"
            engine = Engine(tmp_path, tools=DummyTools())
            pe = PipelineEngine(engine)

            compiled = pe.compile_multi_stage_pipeline(
                "Generate 10 website images in ChatGPT, download to PinterestAssets, and upload to Pinterest",
                chat_id="chat-pinterest-01",
                agent_id="agent-pinterest-01",
                target_folder="PinterestAssets",
                item_count=10,
                platform="Pinterest"
            )
            self.assertEqual(compiled["status"], "planned")
            self.assertEqual(len(compiled["stages"]), 4)
            self.assertTrue(compiled["unlimited_session_survival"])

            # Run full 4-stage pipeline simulation
            completed = asyncio.run(pe.execute_pipeline_simulation(compiled["id"]))
            self.assertEqual(completed["status"], "completed")
            self.assertEqual(completed["percent"], 100)
            self.assertFalse(completed["active_waiting"])
            self.assertEqual(len(completed["artifacts"]), 10)

            # Verify 10% -> 50% -> 80% -> 100% progress narrations were recorded
            percents = [n["percent"] for n in completed["progress_narrations"]]
            for expected_p in (10, 50, 80, 100):
                self.assertIn(expected_p, percents)

            # Verify all 10 files exist on disk in Workspace/PinterestAssets
            for art in completed["artifacts"]:
                self.assertTrue((DummyTools.workspace / art["relative_path"]).is_file())

    def test_u11_and_u12_agency_graph_clone_handoff_interrupt_and_main_assistant_dispatch(self):
        Engine = engine_class()
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            class DummyTools:
                workspace = tmp_path / "Workspace"
            engine = Engine(tmp_path, tools=DummyTools())
            pe = PipelineEngine(engine)
            ag = AgencyGraph(engine, pe)

            # 1. Provision Pinterest & Facebook multi-agent groups under Main Assistant
            overview = ag.provision_default_agency_blueprint()
            self.assertEqual(overview["main_assistant_id"], "agent-main-assistant")
            self.assertEqual(overview["total_groups"], 2)
            # 1 Main Assistant + (1 Head + 2 Workers for Pinterest) + (1 Head + 3 Workers for Facebook) = 8 agents
            self.assertEqual(overview["total_agents"], 8)

            # 2. Clone a worker agent (U10.4)
            p_group = next(g for g in overview["groups"] if "Pinterest" in g["name"])
            creator_id = p_group["worker_agent_ids"][0]
            publisher_id = p_group["worker_agent_ids"][1]
            cloned = ag.clone_agent(creator_id, "Pinterest Creator #2 (High-Volume Copy)")
            self.assertEqual(cloned["cloned_from"], creator_id)
            self.assertNotEqual(cloned["browser_profile"], p_group["workers"][0]["browser_profile"])

            # 3. Node-to-node artifact handoff (Creator -> Publisher) (U11.3)
            handoff = ag.handoff_between_nodes(
                creator_id,
                publisher_id,
                artifacts=[{"filename": "pin-01.png", "sha256": "abc123"}],
                instruction="Publish pin-01.png with SEO description"
            )
            self.assertEqual(handoff["status"], "delivered_and_queued")

            # 4. Main Personal Assistant executive dispatch -> Pinterest Group Head -> Workers division (U12.3)
            dispatched = ag.dispatch_from_main_assistant(
                "Yaar jao Pinterest wale ko bolo ke aaj aapne ye 3 mazeed pins upload karni hain"
            )
            self.assertEqual(dispatched["delegated_to_group"], "Pinterest Growth Agency")
            self.assertEqual(len(dispatched["worker_assignments"]), 2)
            self.assertIn("3 mazeed pins", dispatched["worker_assignments"][0]["assigned_subtask"])

            # 5. Group Head interruption authority over all workers in its group (U12.2)
            interrupted = ag.interrupt_group(
                p_group["id"],
                reason="Urgent campaign change from Founder",
                new_directive="Pause current batch and switch to Eid Collection pins"
            )
            self.assertEqual(len(interrupted["interrupted_workers"]), 2)
            self.assertTrue(all(w["new_status"] == "reassigned_by_head" for w in interrupted["interrupted_workers"]))


if __name__ == "__main__":
    unittest.main()
