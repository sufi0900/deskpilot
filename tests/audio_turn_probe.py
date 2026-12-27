import sys,tempfile,wave
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.audio_turn import prepare_audio
from agent.speech import assess_segments,transcription_options
from types import SimpleNamespace
with tempfile.TemporaryDirectory() as d:
 def write(name,x):
  p=str(Path(d)/name)
  with wave.open(p,'wb') as w:w.setparams((1,2,16000,0,'NONE','not compressed'));w.writeframes((x*32767).astype('<i2').tobytes())
  return p
 zero=np.zeros(16000);tone=.03*np.sin(2*np.pi*300*np.arange(16000)/16000)
 assert prepare_audio(write('silence.wav',zero))['empty']
 # Outer quiet may be trimmed; a six-second interior pause stays in the audio.
 mixed=np.concatenate([zero*2,tone,np.zeros(96000),tone,zero*2]);r=prepare_audio(write('interior.wav',mixed));assert not r['empty'];assert len(r['audio'])>7*16000
 assert transcription_options()['vad_filter'] is False
 for text in ['The complete instruction. '+ '5-'*25,'The complete instruction. '+ 'same phrase '*12]:
  s=SimpleNamespace(text=text,avg_logprob=-.1,no_speech_prob=.1,compression_ratio=1)
  assert assess_segments([s])['needs_repeat']
print('Real WAV preparation: digital silence rejected; six-second interior pause preserved; repeated tokens/phrases gated; no interior neural VAD filter.')
