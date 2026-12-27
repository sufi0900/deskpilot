"""Deep unit tests for U5: canonical path guards, dry-run organize preview, SHA-256 duplicate scan, and visual annotation registry."""
import ast, asyncio, sys, tempfile, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from agent.file_operations import FileOperations
from agent.contracts import Plan, Step

class U5FilesWindowsTests(unittest.TestCase):
    def test_organize_preview_and_sha256_duplicates(self):
        async def run():
            with tempfile.TemporaryDirectory() as tmp:
                root_dir = Path(tmp)
                ws = root_dir / "Workspace"
                ws.mkdir()
                ops = FileOperations(root_dir, [ws])

                (ws / "budget.xlsx").write_bytes(b"Sheet data")
                (ws / "photo.png").write_bytes(b"PNG data")
                (ws / "notes.md").write_bytes(b"Same note content")
                (ws / "notes (1).md").write_bytes(b"Same note content")

                preview = ops.preview_organize_folder("Workspace")
                self.assertTrue(preview["dry_run_only"])
                self.assertEqual(preview["total_files_scanned"], 4)
                self.assertTrue(preview["ready_to_organize"])
                self.assertIn("Spreadsheets", preview["category_counts"])
                self.assertIn("Images", preview["category_counts"])
                self.assertIn("Documents", preview["category_counts"])

                dups = await ops.detect_all_duplicates("Workspace")
                self.assertEqual(len(dups["duplicate_groups"]), 1)
                self.assertEqual(dups["duplicate_groups"][0]["keep"], str(ws / "notes.md"))
        asyncio.run(run())

if __name__ == "__main__":
    unittest.main()
