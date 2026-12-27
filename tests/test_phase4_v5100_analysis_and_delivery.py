"""Phase 4 (v5.10.0) regression suite: per-page evidence extraction with section-wise chunking,
cross-page disagreement detection with explicit citations to both conflicting notes,
verified English report artifact generation, and 4-stage delivery receipt isolation
(draft/unconfirmed send never counts as delivered; restart after submission never double-sends).
"""
import asyncio
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import httpx

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from agent.web_research import (
    run_live_public_research,
    extract_page_evidence_sections,
    compare_evidence_across_pages,
    generate_verified_cross_page_report,
    execute_staged_report_delivery
)


class Phase4CrossPageAnalysisAndDeliveryTests(unittest.TestCase):
    def test_1_section_chunking_and_cross_page_disagreement_survives_into_report_with_both_note_citations(self):
        async def run():
            urls = []
            pages = {}
            for i in range(1, 11):
                ua = f"https://site-alpha.example.org/page-{i}"
                urls.append(ua)
                # Inject known disagreement on A08 vs B04 (matching Engineering Review page 13 demo sentence!)
                extra_claim_a = "<p>CLAIM[recommended_context_window]=8192 tokens</p>" if i == 8 else "<p>CLAIM[shared_protocol]=MCP-v1</p>"
                pages[ua] = (
                    f"<html><head><title>Alpha Study {i}</title></head><body>"
                    f"<p>START_A{i:02d}</p>"
                    + ("<p>" + ("Longitudinal section content for chunking verification. " * 90) + "</p>")
                    + extra_claim_a
                    + f"<p>END_A{i:02d}</p></body></html>"
                )
            for i in range(1, 11):
                ub = f"https://site-beta.example.org/page-{i}"
                urls.append(ub)
                extra_claim_b = "<p>CLAIM[recommended_context_window]=4096 tokens</p>" if i == 4 else "<p>CLAIM[shared_protocol]=MCP-v1</p>"
                pages[ub] = (
                    f"<html><head><title>Beta Study {i}</title></head><body>"
                    f"<p>START_B{i:02d}</p>"
                    + ("<p>" + ("Empirical section content for chunking verification. " * 90) + "</p>")
                    + extra_claim_b
                    + f"<p>END_B{i:02d}</p></body></html>"
                )

            transport = httpx.MockTransport(lambda req: httpx.Response(200, text=pages[str(req.url)]))
            with tempfile.TemporaryDirectory() as tmp:
                with patch("agent.web_research.public_url", side_effect=lambda u, **kw: u):
                    res = await run_live_public_research(
                        tmp,
                        "Context Window Benchmark",
                        urls=urls,
                        run_id="research-42",
                        save_per_page_notes=True,
                        transport=transport
                    )

                self.assertEqual(res["verified_sources"], 20)
                rep = generate_verified_cross_page_report(
                    tmp,
                    run_id="research-42",
                    topic="Context Window Benchmark",
                    sources=res["sources"]
                )
                self.assertTrue(rep["ok"])
                self.assertTrue(rep["artifact"]["verified"])
                report_path = Path(rep["report_path"])
                self.assertTrue(report_path.is_file())
                report_text = report_path.read_text(encoding="utf-8")

                # Verify long notes were chunked into multiple sections
                self.assertGreaterEqual(rep["page_evidences"][0]["section_count"], 2)

                # Verify known disagreement between A08 and B04 survived into the report and points to BOTH notes
                disagreements = rep["comparison"]["disagreements"]
                self.assertEqual(len(disagreements), 1)
                d0 = disagreements[0]
                self.assertEqual(d0["claim_key"], "recommended_context_window")
                self.assertIn("A08", d0["source_ids"])
                self.assertIn("B04", d0["source_ids"])

                note_a08 = res["manifest"]["pages"]["A08"]["note_path"]
                note_b04 = res["manifest"]["pages"]["B04"]["note_path"]
                self.assertIn("recommended_context_window", report_text)
                self.assertIn("8192 tokens", report_text)
                self.assertIn("4096 tokens", report_text)
                self.assertIn(note_a08, report_text)
                self.assertIn(note_b04, report_text)

        asyncio.run(run())

    def test_2_draft_or_unconfirmed_submission_never_counts_as_delivered(self):
        with tempfile.TemporaryDirectory() as tmp:
            art = {"path": str(Path(tmp) / "report.md"), "sha256": "abc123", "verified": True}

            # 1. Draft only -> delivered must be False
            d_draft = execute_staged_report_delivery(
                tmp,
                run_id="run-draft",
                report_artifact=art,
                simulate_stage="draft_only"
            )
            self.assertEqual(d_draft["status"], "draft_only")
            self.assertFalse(d_draft["delivered"])
            self.assertIsNotNone(d_draft["ledger"]["upload_or_draft_receipt"])
            self.assertIsNone(d_draft["ledger"]["delivery_receipt"])

            # 2. Unconfirmed submission -> status uncertain, delivered must be False
            d_unconf = execute_staged_report_delivery(
                tmp,
                run_id="run-unconfirmed",
                report_artifact=art,
                submission_adapter=lambda _a: {"confirmed": False, "reason": "Connection reset before ACK"}
            )
            self.assertFalse(d_unconf["ok"])
            self.assertEqual(d_unconf["status"], "uncertain")
            self.assertFalse(d_unconf["delivered"])
            self.assertIsNone(d_unconf["ledger"]["delivery_receipt"])

            # 3. Blocked ChatGPT upload -> status blocked, delivered False
            d_blocked = execute_staged_report_delivery(
                tmp,
                run_id="run-blocked",
                report_artifact=art,
                destination="chatgpt",
                chatgpt_allowed=False
            )
            self.assertFalse(d_blocked["ok"])
            self.assertEqual(d_blocked["status"], "blocked")
            self.assertFalse(d_blocked["delivered"])

    def test_3_restart_after_submission_reconciles_receipt_and_never_sends_second_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            art = {"path": str(Path(tmp) / "report.md"), "sha256": "def456", "verified": True}
            send_calls = []

            def adapter(a):
                send_calls.append(a["sha256"])
                return {"confirmed": True, "submission_id": "sub-001"}

            # Simulate crash right after submission (before response/delivery)
            crashed = execute_staged_report_delivery(
                tmp,
                run_id="run-idempotent",
                report_artifact=art,
                simulate_stage="crash_after_submit",
                submission_adapter=adapter
            )
            self.assertEqual(crashed["status"], "submitted")
            self.assertFalse(crashed["delivered"])
            self.assertEqual(len(send_calls), 1)

            # Restart / resume same run_id to completion -> must NOT call submission_adapter a second time!
            resumed = execute_staged_report_delivery(
                tmp,
                run_id="run-idempotent",
                report_artifact=art,
                simulate_stage="full",
                submission_adapter=adapter
            )
            self.assertTrue(resumed["ok"])
            self.assertEqual(resumed["status"], "delivered")
            self.assertTrue(resumed["delivered"])
            self.assertTrue(resumed["duplicate_prevented"])
            self.assertEqual(len(send_calls), 1, "Restart after confirmed submission must NEVER send a duplicate copy")


if __name__ == "__main__":
    unittest.main()
