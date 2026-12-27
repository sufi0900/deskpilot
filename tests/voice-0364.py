"""Synthetic regression for 0.36.4 whisper-robustness changes (no private audio)."""
import sys
from pathlib import Path
from types import SimpleNamespace as S
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import numpy as np
from agent.audio_turn import _limit_transients,_condition_unit
from agent.speech import assess_segments,repeat_start,phantom_reason

rng=np.random.default_rng(364)
whisper=rng.normal(0,.004,16000*6).astype('float32')
cough=whisper.copy();cough[16000*3:16000*3+4000]=rng.normal(0,.35,4000)   # ~100x louder burst
lim=_limit_transients(cough)
assert np.max(np.abs(lim[48000:52000]))<np.max(np.abs(cough[48000:52000]))*.2,'cough must be tamed'
assert np.allclose(lim[:16000],cough[:16000],atol=1e-6),'ordinary whisper untouched away from the burst'
assert np.array_equal(_limit_transients(whisper),whisper),'no change when there is no transient'
c=_condition_unit(cough);assert np.max(np.abs(c))<=.9801 and np.sqrt(np.mean(c[:16000]**2))>np.sqrt(np.mean(cough[:16000]**2))*5,'whisper brought up with ONE constant gain'

def seg(t,**k):return S(text=t,start=k.pop('start',0),end=k.pop('end',1.5),avg_logprob=k.pop('avg_logprob',-.9),no_speech_prob=k.pop('no_speech_prob',.4),**k)
spans=[(5.0,9.0)]
assert phantom_reason(seg("I'm sorry."),spans),'stock phrase over non-speech with weak ASR is phantom'
assert not phantom_reason(seg("I'm sorry.",start=6,end=7),spans),'same phrase INSIDE speech is kept'
assert phantom_reason(seg("I'm sorry."),None) is None and phantom_reason(seg("I'm sorry."),[]) is None,'no evidence => guard off'
assert not phantom_reason(seg('Please move the file to the new folder',avg_logprob=-.9,no_speech_prob=.4),spans),'real sentences are never stock phrases'
r=assess_segments([seg('Build a car.',start=5.2,end=6.5,avg_logprob=-.3,no_speech_prob=.05),seg("I'm sorry.",start=11,end=12)],speech_spans=spans)
assert r['text']=='Build a car.' and len(r['phantom_suppressed'])==1 and not r['needs_repeat']
r=assess_segments([seg("Thank you.")],speech_spans=spans)
assert r['needs_repeat'] and r['text']=='' and 'No clear speech' in r['reason'],'noise-only recording must not become an instruction'
assert repeat_start("I am sorry I am sorry I am sorry") is not None and repeat_start("no no no") is None and repeat_start("It is what it is")is None
assert assess_segments([seg("I'm sorry.",start=5.5,end=6.5,avg_logprob=-.2,no_speech_prob=.05)],speech_spans=spans)['text']=="I'm sorry."
print('0.36.4: transient limiter, constant gain, phantom guard (needs evidence), noise-only rejection, 3x loop detection passed. Synthetic only.')
