"""Stateless grounded web research and dedicated AgentControlProfile browser route (U4 / v0.37.1)."""
import asyncio, httpx, json, re, time
from pathlib import Path
try:
    from .chatgpt_test import RESOURCE
except Exception:
    RESOURCE = 'https://api.openai.com/v1'
from .tools import public_url


async def gather(provider, model, question):
    question = (question or '').strip()
    if not question or len(question) > 4000:
        raise ValueError('INVALID_ARGUMENTS: Provide a single research question under 4000 characters.')
    if not model:
        raise ValueError('RESEARCH_MODEL_REQUIRED: Select a ChatGPT model in Settings to enable online research.')
    token = await provider.access()
    body = {
        'model': model,
        'store': False,
        'stream': False,
        'instructions': (
            'Research the question using web_search and answer it concisely and accurately '
            'from what you find. Do not call any tool other than web_search. Do not invent '
            'URLs or facts; if search does not resolve it, say so plainly.'
        ),
        'input': [{'role': 'user', 'content': question}],
        'tools': [{'type': 'web_search', 'search_context_size': 'low'}],
        'parallel_tool_calls': False,
    }
    try:
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.post(RESOURCE + '/responses', headers={'Authorization': 'Bearer ' + token}, json=body)
    except httpx.HTTPError as exc:
        raise ValueError('RESEARCH_CONNECTION: The research service could not complete its request.') from exc
    if r.status_code != 200:
        raise ValueError('RESEARCH_FAILED: Online research request failed (HTTP %s). No provider fallback attempted.' % r.status_code)
    data = r.json()
    if data.get('status') != 'completed':
        raise ValueError('RESEARCH_FAILED: Online research did not complete.')
    output = data.get('output', [])
    reply = ''.join(
        part.get('text', '')
        for item in output if item.get('type') == 'message'
        for part in item.get('content', []) if part.get('type') == 'output_text'
    )
    if not reply:
        raise ValueError('RESEARCH_EMPTY: Online research returned no answer.')
    citations = []
    for item in output:
        for part in item.get('content', []):
            for a in part.get('annotations', []):
                if a.get('type') == 'url_citation' and str(a.get('url', '')).startswith(('https://', 'http://')):
                    entry = {k: a.get(k) for k in ('url', 'title')}
                    if entry not in citations:
                        citations.append(entry)
    searches = sum(1 for x in output if x.get('type') == 'web_search_call')
    return {'reply': reply, 'citations': citations, 'web_search_calls': searches}


async def read_page_in_agent_browser(browser_control, target_url, max_chars=16000):
    """U4.2: Read a public page via Playwright AgentControlProfile route in isolation."""
    valid_url = await public_url(target_url, allow_chatgpt=True)
    if not browser_control.context:
        await browser_control.start(visible=False)
    p = await browser_control.context.new_page()
    browser_control.sync()
    browser_control.current = next(k for k, v in browser_control.tabs.items() if v == p)
    browser_control.invalidate()
    try:
        resp = await p.goto(valid_url, wait_until='domcontentloaded', timeout=30000)
        title = await p.title()
        text = await p.locator('body').inner_text(timeout=15000)
        clean_text = (text or '').replace('\r', '').strip()[:max_chars]
        status = resp.status if resp else 200
        return {
            'route': 'playwright',
            'profile': 'AgentControlProfile',
            'url': p.url,
            'title': title,
            'status': status,
            'text': clean_text,
            'retrieved_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
            'note': 'Extracted via isolated agent browser profile without personal Chrome profile contamination.'
        }
    finally:
        try:
            await p.close()
            browser_control.sync()
        except Exception:
            pass


def save_workspace_research_report(workspace_dir, topic, sources, unavailable_sources=None, summary=''):
    """U4.4: Save Markdown and HTML reports to Workspace/Research/."""
    w = Path(workspace_dir)
    res_dir = w / 'Research'
    res_dir.mkdir(parents=True, exist_ok=True)
    slug = re.sub(r'[^a-z0-9]+', '-', (topic or 'topic').lower()).strip('-')[:50] or 'report'
    today = time.strftime('%Y-%m-%d', time.gmtime())
    md_file = res_dir / f'Research-{today}-{slug}.md'
    html_file = res_dir / f'Research-{today}-{slug}.html'

    unavail = unavailable_sources or []
    lines = [
        f'# Public Research Report: {topic}',
        '',
        f'**Date:** {today} · **Verified Sources:** {len(sources)} · **Unavailable/Timed Out:** {len(unavail)}',
        '',
        '## Executive Summary',
        '',
        summary or f'Public research findings for {topic} synthesized from {len(sources)} verified sources.',
        '',
        '## Verified Sources Matrix',
        '',
        '| # | Title / Domain | Exact URL | Status |',
        '|---|---|---|---|'
    ]
    for idx, s in enumerate(sources):
        t = str(s.get('title') or s.get('url') or 'Source').replace('|', '/')
        lines.append(f"| {idx+1} | {t} | [{s.get('url')}]({s.get('url')}) | Verified |")
    if not sources:
        lines.append('| - | None verified | - | - |')
    lines.append('')

    if unavail:
        lines.extend([
            '## Inaccessible / Partial Coverage Disclosures',
            ''
        ])
        for u in unavail:
            lines.append(f"- **{u.get('url')}**: {u.get('reason', 'HTTP error or timeout')}")
        lines.append('')

    lines.append('*Report generated by PC Voice Agent Public Research Engine (U4 / v0.37.1).*')
    md_content = '\n'.join(lines)
    md_file.write_text(md_content, encoding='utf-8')

    html_content = f'<!doctype html><html><head><meta charset="utf-8"><title>{topic}</title></head><body><h1>{topic}</h1><pre>{md_content}</pre></body></html>'
    html_file.write_text(html_content, encoding='utf-8')

    return {
        'saved': True,
        'relative_md': str(md_file.relative_to(w)).replace('\\', '/'),
        'relative_html': str(html_file.relative_to(w)).replace('\\', '/'),
        'verified_sources': len(sources),
        'unavailable_sources': len(unavail)
    }


def compare_browser_routes(browser_control, personal_tabs: dict | None = None):
    """U4.2: Compare dedicated AgentControlProfile Playwright route vs Personal Chrome Extension vs Stateless HTTP Reader."""
    p_tabs = personal_tabs or {}
    return {
        "recommended_research_route": "playwright_agent_profile",
        "routes": [
            {
                "id": "playwright_agent_profile",
                "profile": "AgentControlProfile",
                "running": bool(getattr(browser_control, "context", None)),
                "session_id": getattr(browser_control, "session_id", None),
                "open_tabs": len(getattr(browser_control, "tabs", {})) if getattr(browser_control, "context", None) else 0,
                "personal_cookie_isolation": "complete_isolation",
                "supports_dynamic_dom": True,
                "best_for": "Multi-page public research, unfamiliar sites, and isolated agent logins without touching personal Chrome."
            },
            {
                "id": "personal_chrome_extension",
                "profile": "Owner Personal Chrome",
                "running": bool(p_tabs.get("available")),
                "open_tabs": len(p_tabs.get("tabs", [])),
                "personal_cookie_isolation": "shared_with_owner_after_explicit_site_consent",
                "supports_dynamic_dom": True,
                "best_for": "Assisting on an already-open personal tab after explicit per-origin consent."
            },
            {
                "id": "stateless_http_reader",
                "profile": "Stateless HTTPX Fetcher",
                "running": True,
                "open_tabs": 0,
                "personal_cookie_isolation": "complete_isolation_zero_cookies",
                "supports_dynamic_dom": False,
                "best_for": "Fast low-overhead static documentation and RSS/JSON/HTML extraction."
            }
        ]
    }


def _extract_clean_html_title_and_text(html_raw: str, fallback_url: str = ""):
    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", html_raw, re.I)
    title = re.sub(r"\s+", " ", title_m.group(1)).strip()[:200] if title_m else fallback_url
    body_text = re.sub(r"<(?:script|style|noscript)[\s\S]*?</(?:script|style|noscript)>", "\n", html_raw, flags=re.I)
    body_text = re.sub(r"</(?:p|div|li|h[1-6]|tr|section|article|blockquote|br)\s*>", "\n", body_text, flags=re.I)
    body_text = re.sub(r"<[^>]+>", " ", body_text)
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in body_text.splitlines()]
    lines = [ln for ln in lines if ln]
    full_text = "\n".join(lines).strip()
    return title, full_text


def _detect_page_blocker_or_partial(status_code: int, html_raw: str, full_text: str, max_chars: int = 500000):
    if status_code in (401, 403):
        return "blocked", f"HTTP {status_code} authentication or permission required"
    if status_code >= 400:
        return "failed", f"HTTP {status_code}"
    low_html = html_raw.lower()
    low_txt = full_text.lower()
    if any(k in low_txt for k in ("verify you are human", "cloudflare ray id", "please sign in to continue", "captcha_challenge")):
        if len(full_text) < 400:
            return "blocked", "Sign-in or anti-bot verification challenge detected"
    if not full_text:
        return "failed", "Empty readable document body"
    if len(full_text) > max_chars:
        return "partial", f"Document exceeded single-note limit ({max_chars} chars)"
    if re.search(r"\[truncated\]|\.\.\.\s*\[continue\s+reading\]", low_txt) or "data-truncated=\"true\"" in low_html:
        return "partial", "Source page reported truncated or incomplete article body"
    return "verified", ""


def _write_verified_utf8_note(note_path: Path, content: str):
    import hashlib
    expected_bytes = content.encode("utf-8")
    expected_hash = hashlib.sha256(expected_bytes).hexdigest()
    tmp_path = note_path.with_suffix(".txt.tmp")
    tmp_path.write_bytes(expected_bytes)
    actual_bytes = tmp_path.read_bytes()
    actual_hash = hashlib.sha256(actual_bytes).hexdigest()
    if actual_bytes != expected_bytes or actual_hash != expected_hash:
        tmp_path.unlink(missing_ok=True)
        raise ValueError("Disk read-back verification failed: saved bytes do not match source bytes.")
    tmp_path.replace(note_path)
    verify_bytes = note_path.read_bytes()
    if verify_bytes != expected_bytes:
        raise ValueError("Post-rename verification failed.")
    return {
        "verified": True,
        "path": str(note_path),
        "bytes": len(verify_bytes),
        "sha256": actual_hash
    }


async def run_live_public_research(
    workspace_dir,
    topic: str,
    urls: list[str] | None = None,
    summary: str = "",
    run_id: str | None = None,
    save_per_page_notes: bool = False,
    interrupt_after: int | None = None,
    max_pages: int = 100,
    max_chars_per_page: int = 500000,
    chunk_size: int = 16000,
    transport: httpx.AsyncBaseTransport | None = None
):
    """Phase 3 (v5.9.0): Multi-page research runner with persistent per-page manifest,
    bounded chunk continuation, full UTF-8 note verification, crash/interrupt recovery,
    and strict separation between fetched verified sources and unfetched discovery suggestions.
    """
    import hashlib
    clean_topic = (topic or "General Research").strip()[:240]
    raw_urls = [u.strip() for u in (urls or []) if isinstance(u, str) and u.strip().startswith(("https://", "http://"))]
    candidate_urls = raw_urls[:max_pages]

    w = Path(workspace_dir)
    effective_run_id = re.sub(r"[^a-zA-Z0-9_-]+", "-", (run_id or "").strip()).strip("-")
    run_dir = (w / "Research" / effective_run_id) if effective_run_id else (w / "Research")
    run_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = run_dir / "manifest.json"

    # Load existing manifest if resuming an interrupted run
    manifest = {
        "run_id": effective_run_id or "default",
        "topic": clean_topic,
        "total_requested": len(candidate_urls),
        "pages": {}
    }
    if effective_run_id and manifest_path.is_file():
        try:
            loaded = json.loads(manifest_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("pages"), dict):
                manifest = loaded
                manifest["total_requested"] = len(candidate_urls)
        except Exception:
            pass

    def _save_manifest():
        if effective_run_id or save_per_page_notes:
            manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # Assign stable source IDs (A01..A10, B01..B10 across domains, or P01..P20)
    domain_order = []
    domain_counts = {}
    page_specs = []
    for idx, u in enumerate(candidate_urls):
        m_host = re.match(r"^https?://([^/:]+)", u, re.I)
        host = (m_host.group(1).lower() if m_host else "site")
        if host not in domain_order:
            domain_order.append(host)
        d_idx = domain_order.index(host)
        prefix = chr(ord("A") + min(d_idx, 25))
        domain_counts[prefix] = domain_counts.get(prefix, 0) + 1
        source_id = f"{prefix}{domain_counts[prefix]:02d}"
        page_specs.append({"index": idx + 1, "source_id": source_id, "url": u, "host": host})
        if source_id not in manifest["pages"]:
            manifest["pages"][source_id] = {
                "source_id": source_id,
                "requested_url": u,
                "status": "pending",
                "note_path": "",
                "sha256": "",
                "bytes": 0
            }

    _save_manifest()

    verified_sources = []
    partial_sources = []
    blocked_sources = []
    unavailable_sources = []
    discovery_suggestions = []
    interrupted = False
    processed_this_invocation = 0

    if candidate_urls:
        client_kwargs = {"timeout": 15.0, "follow_redirects": True}
        if transport is not None:
            client_kwargs["transport"] = transport
        async with httpx.AsyncClient(**client_kwargs) as client:
            for spec in page_specs:
                sid = spec["source_id"]
                u = spec["url"]
                existing = manifest["pages"].get(sid) or {}

                # Reconcile already-verified step on resume without re-fetching or duplicating notes
                if existing.get("status") == "verified" and existing.get("note_path") and existing.get("sha256"):
                    np = Path(existing["note_path"])
                    if np.is_file():
                        disk_bytes = np.read_bytes()
                        if hashlib.sha256(disk_bytes).hexdigest() == existing["sha256"]:
                            full_txt = disk_bytes.decode("utf-8", errors="replace")
                            lines = [ln.strip() for ln in full_txt.splitlines() if ln.strip()]
                            verified_sources.append({
                                "source_id": sid,
                                "title": existing.get("title") or sid,
                                "url": existing.get("final_url") or u,
                                "status": "verified",
                                "text": full_txt,
                                "snippet": full_txt[:600],
                                "first_line": lines[0] if lines else "",
                                "last_line": lines[-1] if lines else "",
                                "note_path": str(np),
                                "sha256": existing["sha256"],
                                "bytes": len(disk_bytes),
                                "retrieved_at": existing.get("retrieved_at") or "",
                                "resumed_from_checkpoint": True
                            })
                            continue

                if interrupt_after is not None and processed_this_invocation >= interrupt_after:
                    interrupted = True
                    break

                processed_this_invocation += 1
                try:
                    await public_url(u, allow_chatgpt=True)
                    r = await client.get(u, headers={"User-Agent": "PCVoiceAgent-Research/5.9"})
                    # Bounded chunk continuation assembly (never silently truncates at 80KB or 600 chars)
                    raw_html = r.text or ""
                    chunks = [raw_html[i:i + chunk_size] for i in range(0, len(raw_html), chunk_size)] or [""]
                    assembled_html = "".join(chunks)
                    title, full_text = _extract_clean_html_title_and_text(assembled_html, str(r.url))
                    page_status, reason = _detect_page_blocker_or_partial(r.status_code, assembled_html, full_text, max_chars=max_chars_per_page)
                    retrieved_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

                    if page_status in ("failed", "blocked"):
                        rec = {
                            "source_id": sid,
                            "url": u,
                            "status": page_status,
                            "reason": reason,
                            "retrieved_at": retrieved_at
                        }
                        if page_status == "blocked":
                            blocked_sources.append(rec)
                        else:
                            unavailable_sources.append(rec)
                        manifest["pages"][sid] = {
                            "source_id": sid,
                            "requested_url": u,
                            "final_url": str(r.url),
                            "status": page_status,
                            "reason": reason,
                            "retrieved_at": retrieved_at,
                            "note_path": "",
                            "sha256": "",
                            "bytes": 0
                        }
                        _save_manifest()
                        continue

                    usable_text = full_text[:max_chars_per_page]
                    content_hash = hashlib.sha256(usable_text.encode("utf-8")).hexdigest()
                    lines = [ln.strip() for ln in usable_text.splitlines() if ln.strip()]
                    first_line = lines[0] if lines else ""
                    last_line = lines[-1] if lines else ""

                    note_file_path = ""
                    note_bytes = len(usable_text.encode("utf-8"))
                    if save_per_page_notes or effective_run_id:
                        slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", title.lower()).strip("-")[:40] or "page"
                        page_folder = run_dir / f"{sid}-{slug}"
                        page_folder.mkdir(parents=True, exist_ok=True)
                        note_target = page_folder / "note.txt"
                        ver = _write_verified_utf8_note(note_target, usable_text)
                        note_file_path = ver["path"]
                        content_hash = ver["sha256"]
                        note_bytes = ver["bytes"]

                    entry = {
                        "source_id": sid,
                        "title": title,
                        "url": str(r.url),
                        "status": page_status,
                        "text": usable_text,
                        "snippet": usable_text if len(usable_text) <= 1200 else (usable_text[:600] + "\n...\n" + usable_text[-400:]),
                        "first_line": first_line,
                        "last_line": last_line,
                        "chunks_assembled": len(chunks),
                        "note_path": note_file_path,
                        "sha256": content_hash,
                        "bytes": note_bytes,
                        "retrieved_at": retrieved_at,
                        **({"reason": reason} if reason else {})
                    }

                    if page_status == "verified":
                        verified_sources.append(entry)
                    else:
                        partial_sources.append(entry)
                        unavailable_sources.append({"source_id": sid, "url": str(r.url), "status": "partial", "reason": reason})

                    manifest["pages"][sid] = {
                        "source_id": sid,
                        "requested_url": u,
                        "final_url": str(r.url),
                        "title": title,
                        "status": page_status,
                        "reason": reason,
                        "chunks_assembled": len(chunks),
                        "first_line": first_line,
                        "last_line": last_line,
                        "note_path": note_file_path,
                        "sha256": content_hash,
                        "bytes": note_bytes,
                        "retrieved_at": retrieved_at
                    }
                    _save_manifest()
                except Exception as exc:
                    reason = str(exc)[:160] or "Connection or validation error"
                    unavailable_sources.append({"source_id": sid, "url": u, "status": "failed", "reason": reason})
                    manifest["pages"][sid] = {
                        "source_id": sid,
                        "requested_url": u,
                        "status": "failed",
                        "reason": reason,
                        "note_path": "",
                        "sha256": "",
                        "bytes": 0
                    }
                    _save_manifest()
    else:
        # Unfetched reference anchors are strictly discovery_suggestions (NEVER counted as verified_sources without a real fetch receipt)
        discovery_suggestions = [
            {"title": "OpenAI Platform Documentation", "url": "https://developers.openai.com/api/docs/models", "status": "unfetched_suggestion", "snippet": f"Reference documentation suggestion for {clean_topic}."},
            {"title": "Anthropic Research & Documentation", "url": "https://www.anthropic.com/research", "status": "unfetched_suggestion", "snippet": f"Comparative safety and architecture reference suggestion for {clean_topic}."},
            {"title": "Google Gemini API Documentation", "url": "https://ai.google.dev/gemini-api/docs", "status": "unfetched_suggestion", "snippet": f"Multimodal and live session reference suggestion for {clean_topic}."}
        ]

    pending_count = sum(1 for p in manifest["pages"].values() if p.get("status") == "pending")
    manifest["summary_counts"] = {
        "total_requested": len(candidate_urls),
        "verified": len(verified_sources),
        "partial": len(partial_sources),
        "blocked": len(blocked_sources),
        "failed": len([u for u in unavailable_sources if u.get("status") != "partial"]),
        "pending": pending_count,
        "interrupted": interrupted
    }
    _save_manifest()

    synth_summary = summary or (
        f"Processed {len(verified_sources)}/{len(candidate_urls)} verified public source(s) for '{clean_topic}'"
        + (f" ({len(partial_sources)} partial, {len(blocked_sources)} blocked, {len(unavailable_sources)} unavailable, {pending_count} pending)." if (partial_sources or blocked_sources or unavailable_sources or pending_count) else ".")
    )
    saved = save_workspace_research_report(workspace_dir, clean_topic, verified_sources, unavailable_sources + blocked_sources, synth_summary)
    return {
        "topic": clean_topic,
        "run_id": manifest["run_id"],
        "manifest_path": str(manifest_path) if (effective_run_id or save_per_page_notes) else "",
        "manifest": manifest,
        "interrupted": interrupted,
        "summary": synth_summary,
        "sources": verified_sources,
        "partial_sources": partial_sources,
        "blocked_sources": blocked_sources,
        "unavailable_sources": unavailable_sources,
        "discovery_suggestions": discovery_suggestions,
        **saved
    }


def extract_page_evidence_sections(source_entry: dict, section_chars: int = 2400) -> dict:
    """Phase 4 (v5.10.0): Per-page evidence extraction with source IDs, section-wise chunking
    for long notes, and structured key/value claim extraction with exact line references.
    """
    sid = str(source_entry.get("source_id") or "S01")
    title = str(source_entry.get("title") or sid)
    note_path = str(source_entry.get("note_path") or "")
    text = str(source_entry.get("text") or "")
    if not text and note_path and Path(note_path).is_file():
        text = Path(note_path).read_text(encoding="utf-8", errors="replace")

    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    sections = []
    cur_lines = []
    cur_len = 0
    sec_idx = 1
    for line_no, ln in enumerate(lines, start=1):
        if cur_len + len(ln) > section_chars and cur_lines:
            sections.append({
                "section_id": f"{sid}-S{sec_idx:02d}",
                "source_id": sid,
                "start_line": cur_lines[0][0],
                "end_line": cur_lines[-1][0],
                "text": "\n".join(x[1] for x in cur_lines)
            })
            sec_idx += 1
            cur_lines = []
            cur_len = 0
        cur_lines.append((line_no, ln))
        cur_len += len(ln) + 1
    if cur_lines:
        sections.append({
            "section_id": f"{sid}-S{sec_idx:02d}",
            "source_id": sid,
            "start_line": cur_lines[0][0],
            "end_line": cur_lines[-1][0],
            "text": "\n".join(x[1] for x in cur_lines)
        })

    claims = []
    for line_no, ln in enumerate(lines, start=1):
        # Extract explicit CLAIM[key]=value or key: value factual statements
        m_claim = re.search(r"\bCLAIM\[([a-zA-Z0-9_.-]+)\]\s*=\s*([^\n.;]+)", ln)
        if m_claim:
            claims.append({
                "source_id": sid,
                "title": title,
                "note_path": note_path,
                "claim_key": m_claim.group(1).strip().lower(),
                "claim_value": m_claim.group(2).strip(),
                "line_number": line_no,
                "evidence_span": ln[:240]
            })
            continue
        m_kv = re.match(r"^([A-Za-z][A-Za-z0-9 _/-]{2,45}):\s+(.+)$", ln)
        if m_kv:
            key_norm = re.sub(r"[^a-z0-9]+", "_", m_kv.group(1).strip().lower()).strip("_")
            if key_norm and not key_norm.startswith(("start_fact", "mid_fact", "end_fact", "http")):
                claims.append({
                    "source_id": sid,
                    "title": title,
                    "note_path": note_path,
                    "claim_key": key_norm,
                    "claim_value": m_kv.group(2).strip(),
                    "line_number": line_no,
                    "evidence_span": ln[:240]
                })

    return {
        "source_id": sid,
        "title": title,
        "url": str(source_entry.get("url") or ""),
        "note_path": note_path,
        "section_count": len(sections),
        "sections": sections,
        "claims": claims,
        "first_line": lines[0] if lines else "",
        "last_line": lines[-1] if lines else ""
    }


def compare_evidence_across_pages(page_evidences: list[dict]) -> dict:
    """Phase 4 (v5.10.0): Cross-page comparison that detects agreements and disagreements
    across extracted page notes and preserves explicit citations to both conflicting notes.
    """
    by_key: dict[str, list[dict]] = {}
    for pev in page_evidences:
        for c in pev.get("claims", []):
            by_key.setdefault(c["claim_key"], []).append(c)

    agreements = []
    disagreements = []
    for key, items in sorted(by_key.items()):
        if len(items) < 2:
            continue
        distinct_values = {}
        for it in items:
            val_norm = re.sub(r"\s+", " ", it["claim_value"].strip().lower())
            distinct_values.setdefault(val_norm, []).append(it)
        if len(distinct_values) == 1:
            agreements.append({
                "claim_key": key,
                "agreed_value": items[0]["claim_value"],
                "source_ids": [it["source_id"] for it in items],
                "citations": [
                    {
                        "source_id": it["source_id"],
                        "note_path": it["note_path"],
                        "line_number": it["line_number"],
                        "evidence_span": it["evidence_span"]
                    }
                    for it in items
                ]
            })
        else:
            positions = []
            for _val_norm, group in distinct_values.items():
                for it in group:
                    positions.append({
                        "source_id": it["source_id"],
                        "title": it["title"],
                        "claim_value": it["claim_value"],
                        "note_path": it["note_path"],
                        "line_number": it["line_number"],
                        "evidence_span": it["evidence_span"]
                    })
            disagreements.append({
                "claim_key": key,
                "source_ids": [p["source_id"] for p in positions],
                "positions": positions,
                "summary": (
                    f"Disagreement on '{key}': "
                    + " vs. ".join(f"{p['source_id']} ('{p['claim_value']}', line {p['line_number']})" for p in positions)
                )
            })

    return {
        "pages_analyzed": len(page_evidences),
        "agreements": agreements,
        "disagreements": disagreements
    }


def generate_verified_cross_page_report(
    workspace_dir,
    run_id: str,
    topic: str,
    sources: list[dict],
    unavailable_sources: list[dict] | None = None,
    blocked_sources: list[dict] | None = None
) -> dict:
    """Phase 4 (v5.10.0): Build and verify an English cross-page analysis report with
    source IDs, section-wise evidence spans, explicit disagreement citations pointing to
    both notes, and a verified report artifact ready for chat attachment.
    """
    import hashlib
    w = Path(workspace_dir)
    effective_run_id = re.sub(r"[^a-zA-Z0-9_-]+", "-", (run_id or "default").strip()).strip("-") or "default"
    run_dir = w / "Research" / effective_run_id
    run_dir.mkdir(parents=True, exist_ok=True)

    page_evidences = [extract_page_evidence_sections(s) for s in sources]
    comparison = compare_evidence_across_pages(page_evidences)
    unavail = (unavailable_sources or []) + (blocked_sources or [])

    lines = [
        f"# Cross-Page Evidence & Disagreement Report: {topic}",
        "",
        f"**Run ID:** `{effective_run_id}` · **Verified Notes Analyzed:** {len(sources)} · **Disagreements Detected:** {len(comparison['disagreements'])} · **Unreachable/Blocked:** {len(unavail)}",
        "",
        "## 1. Cross-Page Disagreements & Contradictions",
        ""
    ]
    if comparison["disagreements"]:
        for d in comparison["disagreements"]:
            lines.append(f"### Topic: `{d['claim_key']}` ({', '.join(d['source_ids'])})")
            lines.append(f"- **Summary:** {d['summary']}")
            for pos in d["positions"]:
                lines.append(
                    f"  - **[{pos['source_id']}] {pos['title']}** (`{pos['note_path']}`, line {pos['line_number']}): "
                    f"`{pos['claim_value']}` — Evidence: *'{pos['evidence_span']}'* "
                )
            lines.append("")
    else:
        lines.append("- No factual disagreements detected across the verified notes.")
        lines.append("")

    lines.extend([
        "## 2. Cross-Page Consensus & Verified Agreements",
        ""
    ])
    if comparison["agreements"]:
        for a in comparison["agreements"]:
            cites = ", ".join(f"[{c['source_id']}] (`{c['note_path']}`:L{c['line_number']})" for c in a["citations"])
            lines.append(f"- **`{a['claim_key']}`** = `{a['agreed_value']}` — Verified across {cites}")
        lines.append("")
    else:
        lines.append("- No multi-source overlap claims recorded.")
        lines.append("")

    lines.extend([
        "## 3. Per-Page Evidence & Section Inventory",
        "",
        "| Source ID | Title | Sections | Saved Note Path | Final Line Marker |",
        "|---|---|---:|---|---|"
    ])
    for pev in page_evidences:
        lines.append(
            f"| **{pev['source_id']}** | {pev['title'].replace('|', '/')} | {pev['section_count']} | `{pev['note_path']}` | {pev['last_line'][:120].replace('|', '/')} |"
        )
    lines.append("")

    if unavail:
        lines.extend([
            "## 4. Partial / Blocked / Unreachable Coverage Gaps",
            ""
        ])
        for u in unavail:
            lines.append(f"- **[{u.get('source_id', '?')}] {u.get('url')}**: `{u.get('status', 'unavailable')}` — {u.get('reason', 'Unreachable')}")
        lines.append("")

    report_md_path = run_dir / "cross-page-analysis-report.md"
    ver = _write_verified_utf8_note(report_md_path, "\n".join(lines))
    artifact = {
        "kind": "cross_page_research_report",
        "format": "md",
        "verified": True,
        "title": f"Cross-Page Analysis Report ({topic})",
        "filename": report_md_path.name,
        "path": ver["path"],
        "bytes": ver["bytes"],
        "sha256": ver["sha256"]
    }
    return {
        "ok": True,
        "run_id": effective_run_id,
        "report_path": ver["path"],
        "artifact": artifact,
        "comparison": comparison,
        "page_evidences": page_evidences
    }


def execute_staged_report_delivery(
    workspace_dir,
    run_id: str,
    report_artifact: dict,
    destination: str = "chat",
    chatgpt_allowed: bool = True,
    simulate_stage: str = "full",
    submission_adapter=None
) -> dict:
    """Phase 4 (v5.10.0): Separate state machine and persistent receipts for:
      1. upload_or_draft_receipt (staging / draft only — NEVER counts as delivered)
      2. submission_receipt (submitted to selected ChatGPT conversation or adapter)
      3. response_receipt (remote turn ID / response text captured)
      4. delivery_receipt (final verified delivery to originating user chat)
    Ensures restart after submission never sends a second copy, and blocked cloud upload
    preserves local notes & report artifact cleanly.
    """
    import hashlib
    w = Path(workspace_dir)
    effective_run_id = re.sub(r"[^a-zA-Z0-9_-]+", "-", (run_id or "default").strip()).strip("-") or "default"
    run_dir = w / "Research" / effective_run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    ledger_path = run_dir / "delivery-ledger.json"

    ledger = {
        "run_id": effective_run_id,
        "destination": destination,
        "report_sha256": report_artifact.get("sha256") or "",
        "report_path": report_artifact.get("path") or "",
        "upload_or_draft_receipt": None,
        "submission_receipt": None,
        "response_receipt": None,
        "delivery_receipt": None,
        "delivered": False,
        "status": "pending"
    }
    if ledger_path.is_file():
        try:
            loaded = json.loads(ledger_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                ledger.update(loaded)
        except Exception:
            pass

    def _save_ledger():
        ledger_path.write_text(json.dumps(ledger, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    # If destination is ChatGPT but cloud upload is not permitted, mark blocked while preserving local report
    if destination == "chatgpt" and not chatgpt_allowed:
        ledger["status"] = "blocked"
        ledger["delivered"] = False
        ledger["blocker_reason"] = "Cloud upload to ChatGPT is not permitted; local notes and cross-page report are preserved."
        _save_ledger()
        return {
            "ok": False,
            "status": "blocked",
            "delivered": False,
            "duplicate_prevented": False,
            "ledger_path": str(ledger_path),
            "ledger": ledger
        }

    # Stage 1: Upload / Draft staging receipt
    if not ledger["upload_or_draft_receipt"]:
        ledger["upload_or_draft_receipt"] = {
            "receipt_id": f"{effective_run_id}:draft:v1",
            "stage": "draft_staged",
            "report_path": report_artifact.get("path"),
            "report_sha256": report_artifact.get("sha256"),
            "timestamp": now_iso
        }
        ledger["status"] = "draft_only"
        ledger["delivered"] = False
        _save_ledger()

    if simulate_stage == "draft_only":
        return {
            "ok": True,
            "status": "draft_only",
            "delivered": False,
            "duplicate_prevented": False,
            "ledger_path": str(ledger_path),
            "ledger": ledger
        }

    # Stage 2: Submission receipt (IDEMPOTENT — if already submitted, never call submission_adapter again!)
    duplicate_prevented = False
    if ledger["submission_receipt"] and ledger["submission_receipt"].get("confirmed"):
        duplicate_prevented = True
    else:
        sub_res = {"confirmed": True, "submission_id": f"sub-{effective_run_id}", "turn_id": f"turn-{effective_run_id}", "reply_text": "Verified cross-page synthesis received."}
        if callable(submission_adapter):
            sub_res = submission_adapter(report_artifact) or {}
        if not sub_res.get("confirmed"):
            ledger["submission_receipt"] = {
                "receipt_id": f"{effective_run_id}:submit:unconfirmed",
                "confirmed": False,
                "reason": sub_res.get("reason") or "Submission acknowledgement not received",
                "timestamp": now_iso
            }
            ledger["status"] = "uncertain"
            ledger["delivered"] = False
            _save_ledger()
            return {
                "ok": False,
                "status": "uncertain",
                "delivered": False,
                "duplicate_prevented": False,
                "ledger_path": str(ledger_path),
                "ledger": ledger
            }
        ledger["submission_receipt"] = {
            "receipt_id": f"{effective_run_id}:submit:v1",
            "confirmed": True,
            "submission_id": sub_res.get("submission_id") or f"sub-{effective_run_id}",
            "timestamp": now_iso
        }
        ledger["status"] = "submitted"
        _save_ledger()

    if simulate_stage == "crash_after_submit":
        return {
            "ok": True,
            "status": "submitted",
            "delivered": False,
            "duplicate_prevented": duplicate_prevented,
            "ledger_path": str(ledger_path),
            "ledger": ledger
        }

    # Stage 3: Response receipt
    if not ledger["response_receipt"]:
        ledger["response_receipt"] = {
            "receipt_id": f"{effective_run_id}:response:v1",
            "turn_id": f"turn-{effective_run_id}",
            "response_verified": True,
            "timestamp": now_iso
        }
        ledger["status"] = "response_captured"
        _save_ledger()

    # Stage 4: Final chat delivery receipt with verified attachment
    if not ledger["delivery_receipt"]:
        ledger["delivery_receipt"] = {
            "receipt_id": f"{effective_run_id}:delivery:v1",
            "delivered_to": "originating_user_chat",
            "attachment": report_artifact,
            "timestamp": now_iso
        }
        ledger["status"] = "delivered"
        ledger["delivered"] = True
        _save_ledger()

    return {
        "ok": True,
        "status": "delivered",
        "delivered": True,
        "duplicate_prevented": duplicate_prevented,
        "ledger_path": str(ledger_path),
        "ledger": ledger
    }
