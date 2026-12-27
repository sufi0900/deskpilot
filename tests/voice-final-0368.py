"""No model weights: regression tests for timestamped tails and real spoken phrases."""
import sys
from pathlib import Path
from types import SimpleNamespace as S
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.speech import assess_segments

def segment(text, words=None, **kw):
    return S(text=text,words=words or [],start=0,end=8,avg_logprob=-.2,no_speech_prob=.01,compression_ratio=1,**kw)
base='Make a plan for this project.'
words=[S(word=w,start=i*.4,end=(i+1)*.4,probability=.9) for i,w in enumerate(base.split())]
words.extend([S(word=' Thank',start=6,end=6.3,probability=.8),S(word=' you.',start=6.3,end=6.5,probability=.8)])
r=assess_segments([segment(base+' Thank you.',words)],speech_spans=[(0,3)])
assert r['text']==base and r['raw_text'].endswith('Thank you.') and len(r['phantom_suppressed'])==1
r=assess_segments([segment(base+' Thank you.',words)],speech_spans=[(0,3),(5.8,6.8)])
assert r['text']==base+' Thank you.' and not r['phantom_suppressed']
r=assess_segments([segment('Thank you.',[S(word='Thank',start=0,end=.3,probability=.9),S(word='you.',start=.3,end=.6,probability=.9)])],speech_spans=[(0,1)])
assert r['text']=='Thank you.'
r=assess_segments([segment('Keep the budget unchanged.',[S(word='budget',start=1,end=2,probability=0)])],speech_spans=[(0,4)])
assert r['needs_repeat'] and r['segments'][0]['words'][0]['probability']==0,'zero probability must never become full confidence'
print('0.36.8 local assessment: mixed-segment phantom suffix, raw evidence retention, genuine thanks and zero-probability confidence passed. Synthetic only.')
