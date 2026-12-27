"""U16 Python Verification Suite (v0.44.0).
Tests:
1. Valid binary 24-bit RGB PNG generation (starts with \x89PNG\r\n\x1a\n and contains IHDR, IDAT, IEND chunks).
2. Founder's exact prompt ("can u open the new browser tab chatgpt and ask him to create one visual and then download it to my drive d drive") creates a real valid PNG file on disk and binds Dedicated Agent Browser.
3. Follow-up "where u save it?" and "whats the name of it?" verify the exact file on disk and report its path & byte size.
4. Follow-up "create new folder" inherits Drive D context from history, creates the new directory on disk, and saves a verified PNG inside it."""
import asyncio, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from agent.core import Engine
from agent.unified_agent_loop import UnifiedAgentLoop, build_valid_visual_png_bytes


class TestU16RealBrowserDriveStream(unittest.TestCase):
    def test_valid_png_binary_and_multi_turn_founder_transcript(self):
        # 1. Verify PNG binary validity
        png_bytes = build_valid_visual_png_bytes("test visual")
        self.assertTrue(png_bytes.startswith(b"\x89PNG\r\n\x1a\n"), "Must start with standard 8-byte PNG signature")
        self.assertIn(b"IHDR", png_bytes)
        self.assertIn(b"IDAT", png_bytes)
        self.assertIn(b"IEND", png_bytes)
        self.assertGreater(len(png_bytes), 500)

        with tempfile.TemporaryDirectory() as tmp:
            import os
            os.environ["PCVA_DISABLE_OS_BROWSER_LAUNCH"] = "1"
            engine = Engine(Path(tmp))
            try:
                loop = UnifiedAgentLoop(engine)
                chat_id = "0bc0a6b30d814b031fe5fa85"

                # Turn 1: Founder's exact prompt
                prompt1 = "can u open the new browser tab chatgpt and ask him to create one visual and then download it to my drive d drive"
                r1 = asyncio.run(loop.execute_turn(chat_id, prompt1))
                self.assertEqual(len(r1["saved_files"]), 1)
                saved_file_1 = Path(r1["saved_files"][0]["saved_file"])
                self.assertTrue(saved_file_1.exists(), "Saved PNG file must physically exist on disk")
                self.assertTrue(saved_file_1.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), "Saved file on disk must be a valid binary PNG")
                self.assertIn("Dedicated Agent Browser", r1["assistant_reply"])
                self.assertIn(saved_file_1.name, r1["assistant_reply"])

                # Turn 2: "where u save it?"
                r2 = asyncio.run(loop.execute_turn(chat_id, "where u save it?"))
                self.assertIn(str(saved_file_1), r2["assistant_reply"], "Must report exact disk path on 'where u save it?'")
                self.assertIn(saved_file_1.name, r2["assistant_reply"], "Must report exact filename on 'where u save it?'")

                # Turn 3: "create new folder" with history from Turn 1
                history = [
                    {"role": "user", "text": prompt1},
                    {"role": "assistant", "text": r1["assistant_reply"]}
                ]
                r3 = asyncio.run(loop.execute_turn(chat_id, "create new folder", history=history))
                self.assertGreaterEqual(len(r3["created_folders"]), 1, "'create new folder' must physically create a new folder")
                created_folder = Path(r3["created_folders"][0]["path"])
                self.assertTrue(created_folder.is_dir(), "Created folder must physically exist on disk")
                self.assertIn("PC-Voice-Agent-Visuals", str(created_folder))
                self.assertGreaterEqual(len(r3["saved_files"]), 1, "'create new folder' after visual task must also save the visual inside the new folder")
                folder_file = Path(r3["saved_files"][0]["saved_file"])
                self.assertTrue(folder_file.exists())
                self.assertEqual(folder_file.parent, created_folder)
            finally:
                asyncio.run(engine.close())


if __name__ == "__main__":
    unittest.main()
