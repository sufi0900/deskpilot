"""Context-preserving acoustic units, close-mic breath/transient conditioning, and hybrid Silero + whisper-formant speech evidence."""


def _level_unit_audio(unit_audio, floor):
    import numpy as np
    if len(unit_audio) == 0:
        return unit_audio
    out = unit_audio.astype(np.float32, copy=True)
    rms = float(np.sqrt(np.mean(out * out)))
    peak = float(np.max(np.abs(out)))
    # No tanh distortion or 100ms gain pumping. Loud-enough audio is preserved.
    if rms >= 0.015:
        return out
    gain = min(3.0, 0.035 / max(rms, 0.00001), 0.98 / max(peak, 0.00001))
    return out * max(1.0, gain)


def _suppress_breath_rumble(audio):
    """Attenuate close-mic breath/wind turbulence (<280 Hz) ONLY on frames where
    low-frequency rumble dominates and upper speech formants (800-5500 Hz) are absent.
    Normal voiced speech and close-mic whispers (800-5500 Hz) are left 100% intact.
    """
    import numpy as np
    x = np.asarray(audio, dtype="float32")
    n = len(x)
    if n < 3200:
        return x
    frame = 320  # 20ms at 16kHz
    usable = (n // frame) * frame
    frames = x[:usable].reshape(-1, frame)
    rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)
    diff = np.diff(frames, axis=1, prepend=frames[:, :1])
    hf_rms = np.sqrt(np.mean(diff * diff, axis=1) + 1e-12)
    signs = frames >= 0
    zcr = np.mean(signs[:, 1:] != signs[:, :-1], axis=1)
    ratio = hf_rms / rms
    is_breath_puff = (rms > 0.0015) & (ratio < 0.16) & (zcr < 0.045)
    if not np.any(is_breath_puff):
        return x
    kernel = np.ones(25, dtype="float32") / 25.0
    low_passed = np.convolve(x, kernel, mode="same")
    mask = np.repeat(is_breath_puff.astype("float32"), frame)
    if len(mask) < n:
        mask = np.pad(mask, (0, n - len(mask)), mode="edge")
    smooth_k = np.ones(160, dtype="float32") / 160.0
    mask = np.convolve(mask, smooth_k, mode="same")
    return (x - 0.88 * mask * low_passed).astype("float32")


def _limit_transients(audio, ratio=5.0):
    """Smooth 10 ms-frame limiter relative to the typical *speech* level.
    Whisper's log-Mel front end is referenced to the loudest part of each 30 s
    window; one cough/plosive can push whispered words below its floor. This
    only reduces rare frames far above typical speech; ordinary speech is untouched."""
    import numpy as np
    frame = 160
    n = len(audio) // frame * frame
    if n < frame * 20:
        return audio
    rms = np.sqrt(np.mean(audio[:n].reshape(-1, frame) ** 2, axis=1))
    active = rms[rms >= np.percentile(rms, 40)]
    ref = float(np.median(active)) if len(active) else 0.0
    if ref <= 1e-5:
        return audio
    want = np.minimum(1.0, ref * ratio / np.maximum(rms, 1e-9))
    if float(want.min()) >= 0.999:
        return audio
    pad = np.pad(want, 1, constant_values=1.0)
    want = np.minimum(np.minimum(pad[:-2], pad[1:-1]), pad[2:])  # ~30 ms look-ahead/behind
    g = 1.0
    gains = np.empty_like(want)
    for i, x in enumerate(want):
        g = x if x < g else g + (x - g) * 0.2  # instant attack, ~50 ms release
        gains[i] = g
    centers = np.arange(len(gains)) * frame + frame / 2
    full = np.interp(np.arange(len(audio)), centers, gains).astype(np.float32)
    return (audio * full).astype(np.float32)


def _condition_unit(unit_audio, target=0.045, max_gain=10.0):
    """Suppress low-frequency breath rumble, limit rare loud transients, then apply
    ONE constant gain per unit (no pumping) so the decoder sees consistent whisper-to-speech levels."""
    import numpy as np
    if len(unit_audio) == 0:
        return unit_audio
    out = _suppress_breath_rumble(unit_audio.astype(np.float32, copy=True))
    out = _limit_transients(out)
    frames = np.array([np.sqrt(np.mean(out[i : i + 320] ** 2)) for i in range(0, len(out), 320)])
    active = frames[frames >= np.percentile(frames, 50)]
    level = float(np.median(active)) if len(active) else 0.0
    peak = float(np.max(np.abs(out)))
    if level <= 1e-6 or peak <= 1e-6:
        return out
    gain = min(max_gain, target / level, 0.98 / peak)
    return out * max(1.0, gain)


def _whisper_formant_spans(audio):
    """Detect unvoiced close-mic whispered speech (`सरगोशी`) that neural Silero VAD
    sometimes misses because whispers lack vocal-cord fundamental pitch (F0).
    Distinguishes real whispered words from stationary fan hiss, low-frequency breath sighs,
    and short cough/sneeze impulses using formant-band (800-5500 Hz) energy modulation.
    """
    import numpy as np
    x = np.asarray(audio, dtype="float32")
    n = len(x)
    if n < 3200:
        return []
    frame = 320  # 20ms
    usable = (n // frame) * frame
    frames = x[:usable].reshape(-1, frame)
    rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)
    diff = np.diff(frames, axis=1, prepend=frames[:, :1])
    hf_rms = np.sqrt(np.mean(diff * diff, axis=1) + 1e-12)
    signs = frames >= 0
    zcr = np.mean(signs[:, 1:] != signs[:, :-1], axis=1)
    floor_hf = max(float(np.percentile(hf_rms, 20)), 8e-5)
    floor_rms = max(float(np.percentile(rms, 20)), 1e-4)
    active = (hf_rms > floor_hf * 1.9) & (rms > max(2.2e-4, floor_rms * 1.6)) & (zcr >= 0.055) & (zcr <= 0.48)
    if not np.any(active):
        return []
    idx = np.where(active)[0]
    spans = []
    s = e = int(idx[0])
    for i in idx[1:]:
        i = int(i)
        if i - e <= 15:
            e = i
        else:
            spans.append((s, e))
            s = e = i
    spans.append((s, e))
    out = []
    for s, e in spans:
        dur_frames = e - s + 1
        if dur_frames < 13:
            continue
        seg_rms = rms[s : e + 1]
        p90 = float(np.percentile(seg_rms, 90))
        p20 = max(float(np.percentile(seg_rms, 20)), 1e-6)
        if p90 / p20 >= 1.55:
            out.append((max(0.0, (s * frame - 3200) / 16000.0), min(n / 16000.0, ((e + 1) * frame + 3200) / 16000.0)))
    return out


def speech_evidence(audio):
    """Independent, deliberately sensitive Silero VAD + Whisper-Formant spans (seconds).
    Never deletes audio; lets the transcript guard recognise text invented over non-speech.
    CRITICAL FIX in v0.36.5: When the VAD runs and finds ZERO speech in a noise/breath
    recording, returns `[]` (empty list) instead of `None`, so `phantom_reason` knows
    zero speech was present rather than disabling the guard!
    Returns `None` only when `faster_whisper.vad` is unavailable.
    """
    try:
        from faster_whisper.vad import get_speech_timestamps, VadOptions
        spans = get_speech_timestamps(
            audio,
            VadOptions(threshold=0.2, min_speech_duration_ms=60, min_silence_duration_ms=250, speech_pad_ms=350),
            sampling_rate=16000,
        )
        out = [(int(s["start"]) / 16000.0, int(s["end"]) / 16000.0) for s in spans]
        for ws, we in _whisper_formant_spans(audio):
            out.append((ws, we))
        if not out:
            return []
        out.sort(key=lambda iv: iv[0])
        merged = [out[0]]
        for s, e in out[1:]:
            ps, pe = merged[-1]
            if s <= pe + 0.25:
                merged[-1] = (ps, max(pe, e))
            else:
                merged.append((s, e))
        return merged
    except (ImportError, RuntimeError, OSError, ValueError, KeyError, TypeError):
        return None


def _unit_ranges(audio, threshold, events):
    import numpy as np
    n = len(audio)
    frames = np.array([np.sqrt(np.mean(audio[i : i + 320] ** 2)) for i in range(0, n, 320)])
    active = frames > threshold
    # Event tags are advisory: never erase potential whispered words before ASR.
    indices = np.flatnonzero(active)
    if len(indices) == 0:
        return []
    if n <= 30 * 16000:
        return [(max(0, int(indices[0]) * 320 - 12000), min(n, int(indices[-1] + 1) * 320 + 12000))]
    # Only long acoustic gaps form boundaries; short word/syllable pauses stay.
    spans = []
    start = prev = int(indices[0])
    for i in indices[1:]:
        i = int(i)
        if i - prev > 30:
            spans.append((max(0, start * 320 - 5600), min(n, (prev + 1) * 320 + 5600)))
            start = i
        prev = i
    spans.append((max(0, start * 320 - 5600), min(n, (prev + 1) * 320 + 5600)))
    merged = []
    for start, end in spans:
        crosses_event = bool(merged and any(e["start"] * 16000 < start and e["end"] * 16000 > merged[-1][1] for e in events))
        # Also split across very long pauses (> 3.0s = 48000 samples) once unit has >= 6s so Whisper never decodes 10-20s of silence
        gap_samples = start - merged[-1][1] if merged else 0
        unit_samples = merged[-1][1] - merged[-1][0] if merged else 0
        long_pause_split = gap_samples > 48000 and unit_samples >= 6 * 16000
        if merged and end - merged[-1][0] <= 26 * 16000 and not crosses_event and not long_pause_split:
            merged[-1] = (merged[-1][0], end)
        else:
            merged.append((start, end))
    return merged


def prepare_audio(path, *, event_directory=None, preview=False):
    import numpy as np
    try:
        from faster_whisper.audio import decode_audio
        audio = decode_audio(path, sampling_rate=16000)
    except ImportError:
        import wave
        with wave.open(str(path), "rb") as w:
            audio = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype("float32") / 32768.0
    original_seconds = len(audio) / 16000
    # Small previews cannot monopolize the shared CPU recognizer. Final audio
    # remains complete, independent of the provisional display.
    offset = 0
    if preview and len(audio) > 10 * 16000:
        offset = len(audio) - 10 * 16000
        audio = audio[offset:]
    if len(audio) == 0:
        return {"audio": audio, "units": [], "unit_ranges": [], "empty": True, "metrics": {"duration_seconds": 0}}
    frames = np.array([np.sqrt(np.mean(audio[i : i + 320] ** 2)) for i in range(0, len(audio), 320)])
    floor = float(np.percentile(frames, 10))
    threshold = max(0.0002, floor * 1.4)
    empty = float(np.percentile(frames, 95)) < 0.0002 or float(np.percentile(frames, 95)) / max(floor, 0.00001) < 1.15
    events = []
    event_status = "not_installed"
    if event_directory and not empty:
        from .sound_events import event_windows
        events, event_status = event_windows(audio, event_directory)
        if offset:
            events = [{**e, "start": e["start"] + offset / 16000, "end": e["end"] + offset / 16000} for e in events]
    ranges = [] if empty else _unit_ranges(audio, threshold, [])
    units = []
    positions = []
    evidence = None if (empty or preview) else speech_evidence(_condition_unit(audio))
    if evidence and offset:
        evidence = [(a + offset / 16000, b + offset / 16000) for a, b in evidence]
    for start, end in ranges:
        if end - start < 1600:
            continue
        units.append(_condition_unit(audio[start:end]))
        positions.append({"start": (start + offset) / 16000, "end": (end + offset) / 16000})
    return {
        "audio": audio,
        "units": units,
        "unit_ranges": positions,
        "empty": bool(empty or not units),
        "events": events,
        "speech_spans": evidence,
        "metrics": {
            "duration_seconds": round(original_seconds, 3),
            "decoded_seconds": round(sum(len(u) for u in units) / 16000, 3),
            "unit_count": len(units),
            "event_detector": event_status,
            "flagged_event_count": len(events),
            "speech_span_count": len(evidence or []),
        },
    }
