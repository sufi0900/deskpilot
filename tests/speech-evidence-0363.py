import sys
from pathlib import Path
from types import SimpleNamespace as S
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.speech import assess_segments,offset_segments

def seg(text,**kw):return S(text=text,start=kw.pop('start',0),end=kw.pop('end',1),avg_logprob=kw.pop('avg_logprob',-.1),no_speech_prob=kw.pop('no_speech_prob',.1),**kw)
s=assess_segments([seg('Build a car. '+"I'm sorry, "*20)])
assert s['needs_repeat'] and s['candidate_text']=='Build a car' and len(s['raw_text'])>100
assert not assess_segments([seg("I'm sorry.")])['needs_repeat'],'A real apology is not a forbidden phrase'
assert assess_segments([seg('Call Anna. Thank you.')])['text']=='Call Anna. Thank you.'
assert assess_segments([seg('Budget 3000',avg_logprob=-1.5)])['needs_repeat'],'word count is not confidence'
assert assess_segments([seg('A long normal instruction with several words and one uncertain part',avg_logprob=-1.5)])['needs_repeat']
text='Preserve name 東京 and path D:/Projects/notes.txt.'
assert assess_segments([seg(text)])['text']==text,'scripts and paths cannot be blindly stripped'
events=[{'start':1,'end':2,'event':'Cough','probability':.99,'speech_probability':.01}]
s=assess_segments([seg('Keep the car.',end=1),seg("I'm sorry",start=1,end=2,no_speech_prob=.75,avg_logprob=-1.1),seg('Do not move it.',start=2,end=3)],events=events)
assert s['text']=='Keep the car. Do not move it.' and len(s['suppressed_events'])==1
assert assess_segments([seg("I'm sorry.",start=1,end=2)],events=events)['text']=="I'm sorry.",'confident speech overrides event label'
assert offset_segments([seg('last word',start=2,end=3)],25)[0].start==27
print('Repetition quarantine, real apologies/thanks/scripts retained, no word-count waiver, evidence-based cough suppression, speech override and original timestamps passed.')
