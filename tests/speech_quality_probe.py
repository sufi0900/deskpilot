"""Execute shipped speech checks and isolated shipped /voice endpoint; no HTTP or real ASR."""
import ast,asyncio,tempfile,threading,time,types,sys
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.speech import assess_segments,transcription_options,offset_segments

def seg(text,**kw):return SimpleNamespace(text=text,avg_logprob=kw.get('avg_logprob',-.2),no_speech_prob=kw.get('no_speech_prob',.1))
assert assess_segments([seg('what')])['needs_repeat']
assert assess_segments([seg('Okay, and what?')])['needs_repeat']
assert not assess_segments([seg('what')],purpose='preview')['needs_repeat']
assert assess_segments([seg('Budget'),seg('3000',avg_logprob=-1.5)])['needs_repeat']
exact='Do not move D:\\Projects\\Willow Notes. Budget PKR 3000.'
assert assess_segments([seg(exact)])['text']==exact
assert transcription_options('final')['beam_size']==3
assert transcription_options('preview')['beam_size']==1
assert not transcription_options()['condition_on_previous_text']
try:transcription_options('invalid');raise AssertionError('invalid accepted')
except ValueError:pass

class HTTPException(Exception):
    def __init__(self,status,detail):self.status_code=status;super().__init__(detail)
class Request:
    def __init__(self,purpose):self.headers={'X-Speech-Purpose':purpose,'X-Speech-Language':'en'}
    async def stream(self):yield b'fake audio'
async def main():
    tree=ast.parse(Path('agent/server.py').read_text());node=next(n for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=='voice');node.decorator_list=[]
    outer=ast.parse('def make_voice():\n    whisper=None\n').body[0];outer.body+=[node,ast.Return(value=ast.Name(id='voice',ctx=ast.Load()))];module=ast.fix_missing_locations(ast.Module(body=[outer],type_ignores=[]))
    with tempfile.TemporaryDirectory() as temp:
        root=Path(temp);(root/'SpeechModel').mkdir();(root/'SpeechModel'/'model.bin').write_bytes(b'fixture')
        entered=threading.Event();release=threading.Event();seen=[]
        class Model:
            def __init__(self,*a,**kw):pass
            def transcribe(self,p,**options):seen.append(options);entered.set();assert release.wait(3);return [seg(exact)],SimpleNamespace(language='en')
        sys.modules['faster_whisper']=SimpleNamespace(WhisperModel=Model)
        lock=asyncio.Lock();env={'Request':Request,'HTTPException':HTTPException,'root':root,'speech_settings':SimpleNamespace(language='auto'),'voice_lock':lock,'tempfile':tempfile,'Path':Path,'time':time,'asyncio':asyncio,'transcription_options':transcription_options,'assess_segments':assess_segments,'offset_segments':offset_segments,'prepare_audio':lambda path,**kwargs:{'audio':path,'empty':False,'metrics':{}},'engine':SimpleNamespace(diagnostics=SimpleNamespace(add=lambda *a,**kw:None))}
        exec(compile(module,'shipped_voice_endpoint','exec'),env);voice=env['make_voice']()
        task=asyncio.create_task(voice(Request('preview')))
        for _ in range(100):
            if entered.is_set():break
            await asyncio.sleep(.005)
        assert entered.is_set() and lock.locked()
        busy=await voice(Request('preview'));assert busy['needs_repeat']
        task.cancel();await asyncio.sleep(.01);assert lock.locked(),'cancel must not release worker lock early'
        release.set()
        try:await task
        except asyncio.CancelledError:pass
        assert not lock.locked() and not list(root.glob('*.webm'))
        r=await voice(Request('final'));assert r['text']==exact and seen[-1]['beam_size']==3
        assert not list(root.glob('*.webm'))
asyncio.run(main())
print('Speech quality: exact names/paths/negation preserved, uncertain spans/fragments gated, preview/final decoding profiles, busy-preview skip, worker cancellation serialization and temporary-file cleanup passed. Isolated endpoint; no HTTP/model runtime.')
