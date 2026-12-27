"""Synthetic regression for v0.36.5 close-mic whisper (`सरगोशी`), breath/cough/sneeze suppression,
2x apology loop blocking, and zero-speech noise hallucination quarantine."""
import sys
from pathlib import Path
from types import SimpleNamespace as S
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from agent.audio_turn import (
    _suppress_breath_rumble,
    _limit_transients,
    _condition_unit,
    _whisper_formant_spans,
    speech_evidence,
    _unit_ranges,
)
from agent.speech import assess_segments, repeat_start, phantom_reason, transcription_options

rng = np.random.default_rng(365)

# 1. Close-mic low-frequency breath rumble (<250 Hz) is attenuated while whispered formant band (1.5-4 kHz) is preserved
t = np.arange(16000 * 3, dtype="float32") / 16000.0
breath_puff = (0.04 * np.sin(2 * np.pi * 120 * t)).astype("float32")
whisper_syllables = (
    0.008
    * (0.5 + 0.5 * np.sin(2 * np.pi * 4.0 * t))
    * (np.sin(2 * np.pi * 1800 * t) + 0.7 * np.sin(2 * np.pi * 3200 * t))
).astype("float32")

filtered_breath = _suppress_breath_rumble(breath_puff)
assert np.sqrt(np.mean(filtered_breath ** 2)) < np.sqrt(np.mean(breath_puff ** 2)) * 0.4, (
    "Low-frequency close-mic breath rumble must be strongly attenuated"
)
filtered_whisper = _suppress_breath_rumble(whisper_syllables)
assert np.allclose(filtered_whisper, whisper_syllables, atol=1e-5), (
    "Close-mic whispered speech formants (1.8-3.2 kHz) must remain 100% untouched"
)

# 2. Whisper formant detector detects unvoiced modulated whispers but rejects stationary fan hiss
fan_hiss = rng.normal(0, 0.0005, 16000 * 4).astype("float32")
assert _whisper_formant_spans(fan_hiss) == [], "Stationary fan hiss must not produce whisper spans"
whisper_track = np.concatenate([fan_hiss[:16000], whisper_syllables, fan_hiss[:16000]]).astype("float32")
w_spans = _whisper_formant_spans(whisper_track)
assert len(w_spans) >= 1 and w_spans[0][0] <= 1.2 and w_spans[-1][1] >= 3.8, (
    f"Whisper formant detector must locate unvoiced whisper span: got {w_spans}"
)

# 3. Deterministic decoding: temperature=0 (prevents temp=0.2/0.4 creative paragraph hallucinations on silence)
opts = transcription_options("final")
assert opts["temperature"] == 0 and opts["beam_size"] == 3, "Final decoding must use deterministic temperature=0"


def seg(t, **k):
    return S(
        text=t,
        start=k.pop("start", 0.0),
        end=k.pop("end", 2.0),
        avg_logprob=k.pop("avg_logprob", -0.85),
        no_speech_prob=k.pop("no_speech_prob", 0.52),
        **k,
    )


# 4. Bug #1 fix: When speech_spans == [] (zero real speech in a breath/cough/noise recording):
#    - Single "I am sorry, I am sorry" segment is caught as phantom
#    - Two consecutive "I'm sorry." segments are caught as repeated phantom segments
#    - Long random paragraph hallucinated over noise (overlap=0, no_speech_prob=0.62) is caught as phantom
r_double_apology = assess_segments([seg("I am sorry, I am sorry.", no_speech_prob=0.35, avg_logprob=-0.6)], speech_spans=[])
assert r_double_apology["needs_repeat"] and r_double_apology["text"] == "", (
    "Double 'I am sorry, I am sorry' over noise must never be accepted"
)

r_two_segs = assess_segments(
    [
        seg("I'm sorry.", start=0, end=1.5, no_speech_prob=0.3, avg_logprob=-0.5),
        seg("I'm sorry.", start=2.0, end=3.5, no_speech_prob=0.3, avg_logprob=-0.5),
    ],
    speech_spans=[(0.0, 4.0)],
)
assert r_two_segs["needs_repeat"] and r_two_segs["text"] == "", (
    "Cross-segment 'I'm sorry. I'm sorry.' loop must be suppressed"
)

random_paragraph = (
    "The history of maritime navigation in the nineteenth century relied heavily on chronometers "
    "and celestial charts to determine longitude across the Atlantic Ocean."
)
r_random_para = assess_segments(
    [seg(random_paragraph, start=0.0, end=8.0, no_speech_prob=0.62, avg_logprob=-0.75)],
    speech_spans=[],
)
assert r_random_para["needs_repeat"] and r_random_para["text"] == "" and len(r_random_para["phantom_suppressed"]) == 1, (
    "Long random paragraph invented over pure breath/noise (speech_spans=[]) must be suppressed"
)

# 5. Mixed turn: user whispers a real instruction, then pauses for 10s (breathing/coughing where Whisper hallucinates "I am sorry, I am sorry"), then whispers a second sentence
mixed_turn = assess_segments(
    [
        seg("Please create a new project folder for the remote control car.", start=1.0, end=4.5, no_speech_prob=0.08, avg_logprob=-0.22),
        seg("I am sorry, I am sorry.", start=6.0, end=12.0, no_speech_prob=0.55, avg_logprob=-0.88),
        seg("Do not change the budget of PKR 3000.", start=14.0, end=17.5, no_speech_prob=0.06, avg_logprob=-0.18),
    ],
    speech_spans=[(0.8, 4.7), (13.8, 17.8)],
)
assert not mixed_turn["needs_repeat"], f"Expected clean mixed turn, got {mixed_turn}"
assert mixed_turn["text"] == "Please create a new project folder for the remote control car. Do not change the budget of PKR 3000."
assert len(mixed_turn["phantom_suppressed"]) == 1

print(
    "0.36.5 verification passed: close-mic breath rumble suppression, unvoiced whisper-formant detection, "
    "deterministic temperature=0 decoding, 2x apology loop suppression, and zero-speech paragraph hallucination quarantine verified."
)
