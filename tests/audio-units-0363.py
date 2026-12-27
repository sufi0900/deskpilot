"""Synthetic waveform regression: no private microphone recordings are bundled."""
import sys,types,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import numpy as np
from agent.audio_turn import prepare_audio,_level_unit_audio
from agent.sound_events import event_windows
rng=np.random.default_rng(363)
soft=rng.normal(0,.003,16000).astype('float32');boosted=_level_unit_audio(soft,.0001)
assert np.allclose(boosted,soft*3), 'gain must remain constant through words and pauses'
loud=soft*10;assert np.array_equal(_level_unit_audio(loud,.0001),loud)
source=np.concatenate([np.zeros(16000),soft,np.zeros(32000),soft,np.zeros(16000)]).astype('float32')
fake=types.ModuleType('faster_whisper.audio');fake.decode_audio=lambda *a,**k:source.copy()
sys.modules['faster_whisper.audio']=fake
r=prepare_audio('fixture')
assert not r['empty'] and len(r['units'])==1,'short pauses preserve shared sentence context'
assert r['unit_ranges'][0]['start']<=1 and r['unit_ranges'][0]['end']>=5
assert np.max(np.abs(r['units'][0]))>0
# Long input: group complete acoustic spans instead of restarting on each sentence.
source=np.concatenate([soft,np.zeros(12000)]*36).astype('float32')
r=prepare_audio('fixture');ranges=r['unit_ranges']
assert len(ranges)>1 and all(b['start']>a['start'] for a,b in zip(ranges,ranges[1:]))
for second in (0.5,10.5,20,30,40,50,60):
 assert any(x['start']<=second<=x['end'] for x in ranges),second
preview=prepare_audio('fixture',preview=True)
assert preview['metrics']['decoded_seconds']<=12 and preview['unit_ranges'][0]['start']>=len(source)/16000-12
source=np.full(16000,.001,dtype='float32');assert prepare_audio('fixture')['empty'],'stationary room energy is not a spoken instruction'
with tempfile.TemporaryDirectory() as d:assert event_windows(soft,Path(d))==([],'not_installed')
print('Constant gain, context across short pauses, long-unit coverage and timestamps, bounded preview, stationary rejection and absent optional model passed. Synthetic waveforms.')
