"""Phase 3 (v5.9.0) regression suite: 20-page multi-site research runner, persistent manifest,
start/middle/end marker verification, crash-after-page-7 recovery with zero duplicate notes,
and honest partial/blocked/unfetched source accounting.
"""
import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import httpx

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from agent.web_research import run_live_public_research


def _build_20_page_urls_and_pages():
    urls = []
    pages = {}
    for i in range(1, 11):
        u_a = f"https://site-alpha.example.org/article-{i}"
        urls.append(u_a)
        body_a = (
            f"<html><head><title>Alpha Article {i}</title></head><body>"
            f"<p>START_FACT_A{i:02d}: Alpha baseline metric {i}</p>"
            + ("<p>" + ("Detailed longitudinal evidence block for Alpha page. " * 220) + "</p>")
            + f"<p>MID_FACT_A{i:02d}: Alpha intermediate checkpoint {i * 10}</p>"
            + ("<p>" + ("Additional deep architectural analysis paragraph. " * 220) + "</p>")
            + f"<p>END_FACT_A{i:02d}: Alpha final conclusion marker {i * 100}</p>"
            f"</body></html>"
        )
        pages[u_a] = (200, body_a)

    for i in range(1, 11):
        u_b = f"https://site-beta.example.org/report-{i}"
        urls.append(u_b)
        body_b = (
            f"<html><head><title>Beta Report {i}</title></head><body>"
            f"<p>START_FACT_B{i:02d}: Beta opening observation {i}</p>"
            + ("<p>" + ("Extended empirical measurement section for Beta report. " * 220) + "</p>")
            + f"<p>MID_FACT_B{i:02d}: Beta midpoint finding {i * 10}</p>"
            + ("<p>" + ("Further cross-checked validation notes. " * 220) + "</p>")
            + f"<p>END_FACT_B{i:02d}: Beta terminal verification marker {i * 100}</p>"
            f"</body></html>"
        )
        pages[u_b] = (200, body_b)

    return urls, pages


class Phase3MultiPageRecoveryTests(unittest.TestCase):
    def test_1_unfetched_empty_urls_never_claim_verified_sources(self):
        async def run():
            with tempfile.TemporaryDirectory() as tmp:
                res = await run_live_public_research(tmp, "Phase 3 Unfetched Honesty Check", urls=[])
                self.assertEqual(res["verified_sources"], 0)
                self.assertEqual(len(res["sources"]), 0)
                self.assertGreaterEqual(len(res["discovery_suggestions"]), 3)
                for s in res["discovery_suggestions"]:
                    self.assertEqual(s["status"], "unfetched_suggestion")
        asyncio.run(run())

    def test_2_healthy_20_page_run_creates_20_folders_and_preserves_start_mid_end_facts(self):
        async def run():
            urls, pages = _build_20_page_urls_and_pages()
            call_counts = {}

            def handler(request: httpx.Request) -> httpx.Response:
                u = str(request.url)
                call_counts[u] = call_counts.get(u, 0) + 1
                code, html = pages[u]
                return httpx.Response(code, text=html, headers={"content-type": "text/html; charset=utf-8"})

            transport = httpx.MockTransport(handler)
            with tempfile.TemporaryDirectory() as tmp:
                with patch("agent.web_research.public_url", side_effect=lambda u, **kw: u):
                    res = await run_live_public_research(
                        tmp,
                        "20 Page Benchmark",
                        urls=urls,
                        run_id="run-20-healthy",
                        save_per_page_notes=True,
                        chunk_size=4096,
                        transport=transport
                    )

                self.assertEqual(res["verified_sources"], 20)
                self.assertEqual(len(res["sources"]), 20)
                self.assertEqual(len(call_counts), 20)

                run_dir = Path(tmp) / "Research" / "run-20-healthy"
                note_files = sorted(run_dir.glob("*/note.txt"))
                self.assertEqual(len(note_files), 20)

                manifest = json.loads((run_dir / "manifest.json").read_text(encoding="utf-8"))
                self.assertEqual(manifest["summary_counts"]["verified"], 20)
                self.assertEqual(manifest["summary_counts"]["pending"], 0)

                # Verify every single note has its unique START, MID, and END facts intact
                for i in range(1, 11):
                    sid_a = f"A{i:02d}"
                    sid_b = f"B{i:02d}"
                    rec_a = manifest["pages"][sid_a]
                    rec_b = manifest["pages"][sid_b]
                    text_a = Path(rec_a["note_path"]).read_text(encoding="utf-8")
                    text_b = Path(rec_b["note_path"]).read_text(encoding="utf-8")

                    self.assertIn(f"START_FACT_A{i:02d}", text_a)
                    self.assertIn(f"MID_FACT_A{i:02d}", text_a)
                    self.assertIn(f"END_FACT_A{i:02d}", text_a)
                    self.assertIn(f"END_FACT_A{i:02d}", rec_a["last_line"])

                    self.assertIn(f"START_FACT_B{i:02d}", text_b)
                    self.assertIn(f"MID_FACT_B{i:02d}", text_b)
                    self.assertIn(f"END_FACT_B{i:02d}", text_b)
                    self.assertIn(f"END_FACT_B{i:02d}", rec_b["last_line"])

        asyncio.run(run())

    def test_3_interrupt_after_page_7_resumes_cleanly_to_20_with_zero_duplicate_fetches_or_notes(self):
        async def run():
            urls, pages = _build_20_page_urls_and_pages()
            call_counts = {}

            def handler(request: httpx.Request) -> httpx.Response:
                u = str(request.url)
                call_counts[u] = call_counts.get(u, 0) + 1
                code, html = pages[u]
                return httpx.Response(code, text=html)

            transport = httpx.MockTransport(handler)
            with tempfile.TemporaryDirectory() as tmp:
                with patch("agent.web_research.public_url", side_effect=lambda u, **kw: u):
                    # First run interrupted after page 7
                    part = await run_live_public_research(
                        tmp,
                        "20 Page Crash Recovery",
                        urls=urls,
                        run_id="run-20-resume",
                        save_per_page_notes=True,
                        interrupt_after=7,
                        transport=transport
                    )
                    self.assertTrue(part["interrupted"])
                    self.assertEqual(part["verified_sources"], 7)
                    self.assertEqual(part["manifest"]["summary_counts"]["pending"], 13)

                    run_dir = Path(tmp) / "Research" / "run-20-resume"
                    self.assertEqual(len(list(run_dir.glob("*/note.txt"))), 7)

                    # Resume the same run_id without interrupt_after
                    full = await run_live_public_research(
                        tmp,
                        "20 Page Crash Recovery",
                        urls=urls,
                        run_id="run-20-resume",
                        save_per_page_notes=True,
                        transport=transport
                    )
                    self.assertFalse(full["interrupted"])
                    self.assertEqual(full["verified_sources"], 20)
                    self.assertEqual(full["manifest"]["summary_counts"]["pending"], 0)
                    self.assertEqual(len(list(run_dir.glob("*/note.txt"))), 20)

                    # Every URL must have been fetched strictly once across both runs (zero re-fetch of pages 1..7)
                    for u in urls:
                        self.assertEqual(call_counts.get(u), 1, f"URL {u} should be fetched exactly once across interrupt+resume")

        asyncio.run(run())

    def test_4_broken_blocked_and_partial_pages_produce_honest_status_never_false_verified(self):
        async def run():
            urls, pages = _build_20_page_urls_and_pages()
            # Sabotage 3 pages: 1 blocked (403), 1 failed (500), 1 truncated/partial
            u_blocked = urls[3]   # A04
            u_failed = urls[11]   # B02
            u_partial = urls[15]  # B06
            pages[u_blocked] = (403, "<html><body>Please sign in to continue</body></html>")
            pages[u_failed] = (500, "<html><body>Internal Server Error</body></html>")
            pages[u_partial] = (200, "<html><head><title>Partial Beta 6</title></head><body><p>START_FACT_B06</p><p>... [continue reading]</p></body></html>")

            def handler(request: httpx.Request) -> httpx.Response:
                code, html = pages[str(request.url)]
                return httpx.Response(code, text=html)

            transport = httpx.MockTransport(handler)
            with tempfile.TemporaryDirectory() as tmp:
                with patch("agent.web_research.public_url", side_effect=lambda u, **kw: u):
                    res = await run_live_public_research(
                        tmp,
                        "20 Page Partial Honesty",
                        urls=urls,
                        run_id="run-20-partial",
                        save_per_page_notes=True,
                        transport=transport
                    )

                self.assertEqual(res["verified_sources"], 17)
                self.assertEqual(len(res["blocked_sources"]), 1)
                self.assertEqual(len(res["partial_sources"]), 1)
                self.assertEqual(res["manifest"]["pages"]["A04"]["status"], "blocked")
                self.assertEqual(res["manifest"]["pages"]["B02"]["status"], "failed")
                self.assertEqual(res["manifest"]["pages"]["B06"]["status"], "partial")

        asyncio.run(run())


if __name__ == "__main__":
    unittest.main()
