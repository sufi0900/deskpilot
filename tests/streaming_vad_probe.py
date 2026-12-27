"""Real bundled ONNX inference; silence/state isolation only, not speech accuracy."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.voice_activity import detect_stream,_sessions
for seq in range(5):
    r=detect_stream(bytes(16000),'native-vad-probe',seq)
    assert r['available'] and r['sample_count']==8000 and r['last_speech_sample']==0
assert len(_sessions['native-vad-probe']['tail'])<512
first=detect_stream(bytes(16000),'separate-session',0)
assert first['last_speech_sample']==0
for pcm,session,sequence in [(bytes(1),'native-vad-probe',0),(bytes(16000),'bad',0),(bytes(16000),'native-vad-probe',-1)]:
    try:detect_stream(pcm,session,sequence);raise AssertionError('accepted invalid frame')
    except ValueError:pass
print('Real ONNX silence inference, persistent frame remainder, session isolation and validation passed; no acoustic acceptance claimed.')
