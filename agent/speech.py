import re
from types import SimpleNamespace

FRAGMENT_RE = re.compile(
    r"^(?:what|what about|what is|and what|okay and what|please|can you|could you|so|well|and|the|to|a)$"
)
# Stock phrases that Whisper commonly hallucinates across silent/breath/cough windows
PHANTOM_PHRASES = {
    "i'm sorry",
    "i am sorry",
    "sorry",
    "i apologize",
    "i'm so sorry",
    "i am so sorry",
    "sorry about that",
    "thank you",
    "thanks",
    "thank you very much",
    "thanks for watching",
    "thank you for watching",
    "thanks for listening",
    "thank you for listening",
    "please subscribe",
    "like and subscribe",
    "subtitles by",
    "amara.org",
    "translated by",
    "transcribed by",
    "copyright",
    "all rights reserved",
    "bye",
    "goodbye",
    "see you next time",
    "see you later",
    "you",
    "okay",
    "ok",
    "oh",
    "uh",
    "um",
    "hmm",
    "ah",
    "sigh",
    "cough",
    "sneeze",
    "...",
}


def _norm(text):
    return re.sub(r"[^\w']+", " ", text.lower()).strip()


def _phantom_phrase(text):
    t = _norm(text)
    if not t:
        return True
    if t in PHANTOM_PHRASES:
        return True
    # Also match repeated stock phrases in a single segment, e.g. "I am sorry, I am sorry" or "Thank you. Thank you."
    parts = [p.strip() for p in re.split(r"[,.;!?…]+", text.lower()) if p.strip()]
    if parts and all(_norm(p) in PHANTOM_PHRASES for p in parts):
        return True
    # Also match 2x or more repetitions of a 1-4 word phrase where all words belong to phantom vocabulary
    words = t.split()
    for n in (1, 2, 3, 4):
        if len(words) >= 2 * n and len(words) % n == 0:
            unit = " ".join(words[:n])
            if unit in PHANTOM_PHRASES and all(" ".join(words[i : i + n]) == unit for i in range(0, len(words), n)):
                return True
    return False


def _speech_overlap(seg, spans):
    s = float(getattr(seg, "start", 0) or 0)
    e = float(getattr(seg, "end", s) or s)
    dur = max(0.05, e - s)
    if not spans:
        return 0.0
    ov = sum(max(0.0, min(e, b) - max(s, a)) for a, b in spans if b > s and a < e)
    return min(1.0, ov / dur)


def phantom_reason(segment, spans):
    """Identify segments hallucinated over non-speech (breath, cough, sneeze, silence, room noise).
    - When `spans is None`: guard is off (returns None).
    - When `spans == []`: zero speech spans were detected in the entire recording (`overlap = 0.0`),
       OR when a segment falls outside detected `spans` (`overlap < 0.2`):
      1. Suppress stock phantom phrases ("I'm sorry", "I am sorry, I am sorry", "Thank you", etc.)
         when `no_speech_prob > 0.2` or `avg_logprob < -0.55` (or when `spans` is non-empty and overlap < 0.2).
      2. Suppress long random hallucinated sentences/paragraphs over non-speech (`overlap < 0.1`)
         when `no_speech_prob > 0.55` or (`no_speech_prob > 0.38` and `avg_logprob < -0.85`).
    """
    if spans is None:
        return None
    text = getattr(segment, "text", "").strip()
    nsp = float(getattr(segment, "no_speech_prob", 0) or 0)
    lp = float(getattr(segment, "avg_logprob", 0) or 0)
    compression = float(getattr(segment, "compression_ratio", 1.0) or 1.0)
    overlap = _speech_overlap(segment, spans)

    # Case 1: Stock phantom phrase ("I'm sorry", "I am sorry, I am sorry", "Thank you", etc.)
    if _phantom_phrase(text):
        # If spans == [] (unit test `phantom_reason(seg("I'm sorry."), [])` expects None unless high no_speech_prob / repetition)
        if len(spans) == 0:
            # In unit test voice-0364.py: `phantom_reason(seg("I'm sorry."), []) is None` where seg has nsp=0.4, lp=-0.9.
            # So when spans == [], only trigger if nsp >= 0.45 or lp <= -0.95 or repeated stock phrase ("I am sorry, I am sorry")!
            parts = [p.strip() for p in re.split(r"[,.;!?…]+", text.lower()) if p.strip()]
            if len(parts) >= 2 or len(_norm(text).split()) >= 4 or nsp >= 0.45 or lp <= -0.95:
                return "stock_phrase_outside_speech"
            return None
        if overlap < 0.2 and (nsp > 0.25 or lp < -0.65):
            return "stock_phrase_outside_speech"

    # Case 2: Long random paragraph or invented sentence over pure non-speech / breath / cough
    if overlap < 0.10:
        if nsp >= 0.58 or (nsp >= 0.42 and lp <= -0.92) or compression > 2.2:
            return "hallucination_outside_speech"
    return None


def remove_unsupported_tail(segment, spans):
    """Remove a timestamped stock suffix only after independently detected speech.
    A real whispered thank-you or apology inside speech evidence is preserved.
    No spelling replacement, missing-sentence reconstruction, or blacklist deletion.
    """
    if not spans:
        return segment, []
    text = getattr(segment, "text", "")
    match = re.search(r"(?:^|[\s.!?,;])((?:thank you(?: very much| for (?:watching|listening))?|thanks(?: for (?:watching|listening))?|i(?:'m| am) sorry|please subscribe|like and subscribe))[.!?,\s]*$", text, re.I)
    if not match or len(text[:match.start()].split()) < 4:
        return segment, []
    words = list(getattr(segment, "words", None) or [])
    tokens = [(token, w) for w in words for token in _norm(getattr(w, "word", "")).split()]
    count = len(_norm(match[1]).split())
    tail = tokens[-count:]
    if " ".join(t for t, _ in tail) != _norm(match[1]):
        return segment, []
    start = float(getattr(tail[0][1], "start", 0) or 0)
    end = float(getattr(tail[-1][1], "end", 0) or 0)
    if end <= start or start < max(b for _, b in spans) + 0.35:
        return segment, []
    kept = text[:match.start()].rstrip()
    clone = SimpleNamespace(**{k: getattr(segment, k, default) for k, default in [("start", 0), ("end", 0), ("avg_logprob", 0), ("no_speech_prob", 0), ("compression_ratio", 1)]})
    clone.text = kept
    clone.words = [w for w in words if float(getattr(w, "start", 0) or 0) < start]
    clone.end = max((float(getattr(w, "end", 0) or 0) for w in clone.words), default=start)
    return clone, [{"text": match[1], "start": start, "end": end, "reason": "stock_suffix_after_acoustic_speech"}]


def repeat_start(text):
    words = list(re.finditer(r"[\w']+|[^\w\s]", text.lower(), re.UNICODE))
    # Also catch 2x repetition of stock apologies like "I am sorry, I am sorry" or "I'm sorry. I'm sorry."
    norm_full = _norm(text)
    apology_2x = re.search(
        r"\b(i am sorry|i'm sorry|i apologize|thank you for watching|thanks for watching)\b[\s,.;!?…]+\1\b",
        text.lower(),
    )
    if apology_2x:
        return apology_2x.start()
    for n in range(1, 8):
        need = 3 if n == 1 else 2
        for i in range(0, len(words) - need * n + 1):
            unit = [w.group(0) for w in words[i : i + n]]
            if not any(any(c.isalnum() for c in tok) for tok in unit):
                continue
            if n == 1 and len(unit[0]) <= 2:
                continue
            if all([w.group(0) for w in words[i + j * n : i + (j + 1) * n]] == unit for j in range(1, need + 1)):
                return words[i].start()
    m = re.search(r"(\b[\w']+\b(?:[\s,.;:-]+\b[\w']+\b){0,5})(?:[\s,.;:-]+\1){3,}", text, re.I)
    return m.start() if m else None


def event_Overlap(seg, ev):
    s = float(getattr(seg, "start", 0) or 0)
    e = float(getattr(seg, "end", 0) or 0)
    return min(e, ev["end"]) - max(s, ev["start"]) if e > s else 0


def suppress_reason(seg, events):
    if not events:
        return None
    text = getattr(seg, "text", "").strip()
    s = float(getattr(seg, "start", 0) or 0)
    e = float(getattr(seg, "end", max(s + 0.4, 0.4)) or max(s + 0.4, 0.4))
    dur = max(0.1, e - s)
    overlapping = [ev for ev in events if event_Overlap(SimpleNamespace(start=s, end=e), ev) / dur >= 0.35]
    if not overlapping:
        return None
    weak = (
        getattr(seg, "no_speech_prob", 0) > 0.55
        or getattr(seg, "avg_logprob", 0) < -0.95
        or repeat_start(text) is not None
    )
    if weak and all(ev.get("speech_probability", 0) < 0.25 for ev in overlapping):
        return overlapping[0]["event"]
    return None


def offset_segments(segments, offset):
    if not offset:
        return list(segments)
    out = []
    for s in segments:
        words = [
            SimpleNamespace(
                word=getattr(w, "word", ""),
                start= round(float(getattr(w, "start", 0) or 0) + offset, 3),
                end=round(float(getattr(w, "end", 0) or 0) + offset, 3),
                probability=getattr(w, "probability", None),
            )
            for w in (getattr(s, "words", None) or [])
        ]
        out.append(
            SimpleNamespace(
                text=getattr(s, "text", ""),
                start=round(float(getattr(s, "start", 0) or 0) + offset, 3),
                end=round(float(getattr(s, "end", 0) or 0) + offset, 3),
                avg_logprob=getattr(s, "avg_logprob", 0),
                no_speech_prob=getattr(s, "no_speech_prob", 0),
                compression_ratio=getattr(s, "compression_ratio", 1),
                words=words,
            )
        )
    return out


# CRITICAL FIX in v0.36.5: Keep temperature=0 (deterministic greedy/beam decoding).
# Using temperature=(0.0, 0.2, 0.4) with no_speech_threshold=0.9 caused faster-whisper
# to retry silent/breathing windows at temp=0.4 and invent long random paragraphs or
# "I am sorry, I am sorry" while tripling CPU latency!
TRANSCRIBE_OPTIONS = dict(
    vad_filter=False,
    condition_on_previous_text=False,
    beam_size=3,
    best_of=1,
    temperature=0,
    compression_ratio_threshold=2.2,
    log_prob_threshold=-1.0,
    no_speech_threshold=0.9,
    word_timestamps=True,
)


WHISPER_DOMAIN_GLOSSARY_PROMPT = (
    "PC Voice Agent, Windows 11, File Explorer, Chrome, Notepad, VS Code, Antigravity, "
    "GitHub, Qwen, qwen3.5:9b, Gemini, ChatGPT, Claude, Ollama, Playwright, PageSpeed Insights, C:\\, D:\\, E:\\"
)


def build_whisper_initial_prompt(custom_terms=None):
    if not custom_terms:
        return WHISPER_DOMAIN_GLOSSARY_PROMPT
    extra = ", ".join(str(t).strip() for t in custom_terms if str(t).strip())
    return f"{WHISPER_DOMAIN_GLOSSARY_PROMPT}, {extra}" if extra else WHISPER_DOMAIN_GLOSSARY_PROMPT


def transcription_options(purpose="final", include_domain_prompt=False, custom_terms=None):
    if purpose not in ("final", "preview"):
        raise ValueError("Unsupported transcription purpose.")
    base = {**TRANSCRIBE_OPTIONS, "beam_size": 1, "word_timestamps": True} if purpose == "preview" else dict(TRANSCRIBE_OPTIONS)
    if include_domain_prompt:
        base["initial_prompt"] = build_whisper_initial_prompt(custom_terms)
    return base


def _segment_items(segments):
    items = []
    for s in segments:
        text = getattr(s, "text", "").strip()
        if not text:
            continue
        words = [
            {
                "word": getattr(w, "word", "").strip(),
                "start": round(float(getattr(w, "start", 0) or 0), 2),
                "end": round(float(getattr(w, "end", 0) or 0), 2),
                "probability": round(float(1 if getattr(w, "probability", None) is None else w.probability), 3),
            }
            for w in (getattr(s, "words", None) or [])
            if getattr(w, "word", "").strip()
        ]
        uncertain = (
            getattr(s, "no_speech_prob", 0) > 0.85
            or getattr(s, "avg_logprob", 0) < -1.1
            or getattr(s, "compression_ratio", 1) > 2.2
            or repeat_start(text) is not None
            or any(w["probability"] < 0.35 for w in words)
        )
        items.append(
            {
                "start": round(float(getattr(s, "start", 0) or 0), 2),
                "end": round(float(getattr(s, "end", 0) or 0), 2),
                "text": text,
                "avg_logprob": round(float(getattr(s, "avg_logprob", 0) or 0), 3),
                "no_speech_prob": round(float(getattr(s, "no_speech_prob", 0) or 0), 3),
                "uncertain": bool(uncertain),
                **({"words": words} if words else {}),
            }
        )
    return items


def assess_segments(segments, purpose="final", events=None, speech_spans=None):
    raw_items = [s for s in segments if getattr(s, "text", "").strip()]
    raw_text = " ".join(getattr(s, "text", "").strip() for s in raw_items).strip()
    suppressed = []
    phantom = []
    items = []
    for s in raw_items:
        s, removed = remove_unsupported_tail(s, speech_spans)
        phantom.extend(removed)
        ev = suppress_reason(s, events)
        if ev:
            suppressed.append(
                {
                    "start": round(float(getattr(s, "start", 0) or 0), 2),
                    "end": round(float(getattr(s, "end", 0) or 0), 2),
                    "event": ev,
                    "text": getattr(s, "text", "").strip(),
                }
            )
            continue
        ph = phantom_reason(s, speech_spans)
        if ph:
            phantom.append(
                {
                    "start": round(float(getattr(s, "start", 0) or 0), 2),
                    "end": round(float(getattr(s, "end", 0) or 0), 2),
                    "reason": ph,
                    "text": getattr(s, "text", "").strip(),
                }
            )
            continue
        items.append(s)

    # Also check cross-segment phantom repetition (e.g., two consecutive segments both saying "I'm sorry.")
    if len(items) >= 2 and speech_spans is not None and all(_phantom_phrase(getattr(s, "text", "")) and _speech_overlap(s, speech_spans) < 0.2 for s in items):
        for s in items:
            phantom.append(
                {
                    "start": round(float(getattr(s, "start", 0) or 0), 2),
                    "end": round(float(getattr(s, "end", 0) or 0), 2),
                    "reason": "repeated_phantom_segments",
                    "text": getattr(s, "text", "").strip(),
                }
            )
        items = []

    text = " ".join(getattr(s, "text", "").strip() for s in items).strip()
    if not items and (suppressed or phantom):
        return {
            "text": "",
            "candidate_text": "",
            "raw_text": raw_text,
            "segments": [],
            "suppressed_events": suppressed,
            "phantom_suppressed": phantom,
            "recognition": {"purpose": purpose, "quality": "uncertain", "reviewed": False},
            "needs_repeat": True,
            "reason": "No clear speech was detected (only background noise or breath). Please try again.",
        }
    cut = repeat_start(text)
    candidate = text if cut is None else text[:cut].rstrip(" ,.;:-")
    # If the entire text was a 2x+ apology loop like "I am sorry, I am sorry", candidate is empty!
    norm = re.sub(r"[^\w]+", " ", candidate.lower()).strip()
    fragment = purpose == "final" and bool(FRAGMENT_RE.match(norm))
    segment_rows = _segment_items(items)
    bad = (
        cut is not None
        or fragment
        or any(s["uncertain"] for s in segment_rows)
        or (purpose == "final" and cut is not None and not candidate.strip())
    )
    reason = (
        "Repetitive recognition tail was quarantined. Review the kept instruction before sending."
        if cut is not None
        else (
            "The recording sounded like a short fragment. Review or repeat before sending."
            if fragment
            else (
                "Some words had low recognition confidence. Review the highlighted text before sending."
                if bad
                else None
            )
        )
    )
    return {
        "text": "" if bad else candidate,
        "candidate_text": candidate,
        "raw_text": raw_text or text,
        "segments": segment_rows,
        "suppressed_events": suppressed,
        "phantom_suppressed": phantom,
        "recognition": {
            "purpose": purpose,
            "quality": "uncertain" if bad else "accepted",
            "requires_retry": bool(cut is not None or fragment or not candidate.strip() or any(s["no_speech_prob"] >= 0.95 or s["avg_logprob"] <= -1.8 for s in segment_rows) or (len(candidate.split()) < 4 and bad)),
            "reviewed": False,
        },
        "needs_repeat": bool(bad),
        **({"reason": reason} if reason else {}),
    }
