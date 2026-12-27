"""Deep unit tests for U6: scoped project pack TF-IDF search, pack removal, cross-project isolation, and work memory edit/delete."""
import sqlite3, sys, tempfile, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from agent.knowledge import Knowledge
from agent.work_memory import WorkMemory

def mock_codec(data, decrypt=False):
    return data.decode("utf-8") if decrypt else data

class U6MemorySkillsTests(unittest.TestCase):
    def test_project_pack_search_isolation_and_removal(self):
        db = sqlite3.connect(":memory:")
        kn = Knowledge(db, root=ROOT / "knowledge")
        p1 = kn.ingest_project_pack("Cedarlab", "Cedar Deployment Guide", "Deploy Cedarlab frontend to Cloudflare Pages and API to VPS.", version=2)
        p2 = kn.ingest_project_pack("Atlas", "Atlas Secret Architecture", "Atlas internal database shard topology.", version=1)

        # Searching inside Cedarlab must find Cedar Deployment Guide and NEVER leak Atlas Secret Architecture
        cedar_search = kn.search_project_packs("Deployment database architecture", project="Cedarlab")
        self.assertTrue(cedar_search["cross_project_isolated"])
        ids = [r["id"] for r in cedar_search["results"]]
        self.assertIn(p1["id"], ids)
        self.assertNotIn(p2["id"], ids)

        # Remove pack and verify purge
        kn.remove_project_pack(p1["id"])
        after = kn.list_project_packs("Cedarlab")
        self.assertEqual(len(after["packs"]), 0)

    def test_work_memory_edit_and_deletion_propagation(self):
        with tempfile.TemporaryDirectory() as tmp:
            wm = WorkMemory(tmp, codec=mock_codec)
            saved = wm.save("Sprint Plan", "Initial sprint tasks", project="Cedar")
            mid = saved["id"]
            wm.edit(mid, "Sprint Plan (Revised)", "Updated sprint tasks with CP5i", project="Cedar")
            self.assertEqual(wm.read(mid)["text"], "Updated sprint tasks with CP5i")
            wm.remove(mid)
            self.assertEqual(len(wm.search("Sprint", project="Cedar")["artifacts"]), 0)

if __name__ == "__main__":
    unittest.main()
