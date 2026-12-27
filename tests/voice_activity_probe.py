"""Shipped VAD adapter/endpoint contract, with fake neural outputs; no ASR model."""
import ast,asyncio,sys,types,time,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import numpy as np
from agent.voice_activity import detect_activity
seen=[]
class Options:
    def __init__(self,**kw):self.values=kw
vad=types.ModuleType('faster_whisper.vad')
def timestamps(audio,options,sampling_rate):
    assert audio.dtype==np.float32 and len(audio)==16000 and sampling_rate==16000
    assert options.values['threshold']==.3 and options.values['speech_pad_ms']==0
    seen.append(float(audio[0]));return [{'start':0,'end':8000}]
vad.get_speech_timestamps=timestamps;vad.VadOptions=Options
pkg=types.ModuleType('faster_whisper');pkg.__path__=[]
sys.modules['faster_whisper']=pkg;sys.modules['faster_whisper.vad']=vad
pcm=np.full(16000,32,dtype='<i2').tobytes()
assert detect_activity(pcm)=={'available':True,'last_speech_sample':8000}
assert abs(seen[0]-32/32768)<1e-6
try:detect_activity(pcm[:-1]);raise AssertionError('short PCM accepted')
except ValueError:pass
class HTTPException(Exception):
    def __init__(self,status,detail):self.status_code=status;super().__init__(detail)
class Request:
    def __init__(self,audio,language='auto'):self.audio=audio;self.headers={'X-Speech-Purpose':'activity','X-Speech-Language':language}
    async def stream(self):
        yield self.audio[:16000];yield self.audio[16000:]
async def main():
    tree=ast.parse(Path('agent/server.py').read_text());node=next(n for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=='voice');node.decorator_list=[]
    outer=ast.parse('def make_voice():\n    whisper=None\n').body[0];outer.body += [node,ast.Return(value=ast.Name(id='voice',ctx=ast.Load()))]
    module=ast.fix_missing_locations(ast.Module(body=[outer],type_ignores=[]))
    with tempfile.TemporaryDirectory() as temp:
        # No SpeechModel path exists. VAD uses its bundled package asset, not ASR.
        env={'__package__':'agent','Request':Request,'HTTPException':HTTPException,'root':Path(temp),'speech_settings':types.SimpleNamespace(language='auto'),'time':time,'asyncio':asyncio}
        exec(compile(module,'shipped_vad_route','exec'),env);voice=env['make_voice']()
        assert (await voice(Request(pcm)))['last_speech_sample']==8000
        try:await voice(Request(pcm+b'x'));raise AssertionError('large PCM accepted')
        except HTTPException as e:assert e.status_code==413
        try:await voice(Request(pcm[:-1]));raise AssertionError('short request accepted')
        except ValueError:pass
        saved=vad.get_speech_timestamps
        def unavailable(*args,**kw):raise RuntimeError('missing neural runtime')
        vad.get_speech_timestamps=unavailable
        assert (await voice(Request(pcm)))['available'] is False
        vad.get_speech_timestamps=saved
asyncio.run(main())
print('Local VAD: exact one-second PCM decode, bounded positive thresholds, no ASR model requirement, oversized/short rejection and unavailable-runtime result passed. Fake neural outputs; no acoustic accuracy grade.')
