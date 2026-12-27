"""One bounded CPU speech job. Input is JSON on stdin, output is WAV, no network."""
import io,json,sys,wave,base64,contextlib
_cached_path=None
_cached_voice=None

def load_voice(model_path):
    global _cached_path,_cached_voice
    if _cached_path!=model_path:
        from piper import PiperVoice
        _cached_voice=PiperVoice.load(model_path,use_cuda=False)
        _cached_path=model_path
    return _cached_voice


def generate(request):
    from piper import PiperVoice, SynthesisConfig
    text=request['text'];speed=request.get('speed',1)
    if not isinstance(text,str) or not text.strip() or len(text)>2000 or not isinstance(speed,(int,float)) or not .5<=speed<=2:
        raise ValueError('Invalid speech input')
    voice=load_voice(request['model_path'])
    output=io.BytesIO()
    with wave.open(output,'wb') as wav:
        voice.synthesize_wav(text,wav,syn_config=SynthesisConfig(length_scale=1/speed))
    return output.getvalue()

def serve():
    while True:
        line=sys.stdin.buffer.readline(24001)
        if not line:
            return
        if len(line)>24000:
            raise ValueError('Input limit')
        request=json.loads(line.decode('utf-8'))
        try:
            with contextlib.redirect_stdout(sys.stderr):
                if request.get('kind')=='warm':
                    load_voice(request['model_path'])
                    result={'id':request['id'],'ready':True}
                else:
                    audio=generate(request)
                    if len(audio)>12*1024*1024:
                        raise ValueError('Audio limit')
                    result={'id':request['id'],'audio':base64.b64encode(audio).decode('ascii')}
        except Exception:
            result={'id':request.get('id'),'error':'PIPER_GENERATION'}
        sys.stdout.write(json.dumps(result)+'\n')
        sys.stdout.flush()

if __name__=='__main__':
    try:
        if '--serve' in sys.argv:
            serve()
        else:
            request=json.loads(sys.stdin.buffer.read(24000).decode('utf-8'))
            sys.stdout.buffer.write(generate(request))
    except Exception:
        print('Local speech worker failed',file=sys.stderr)
        sys.exit(1)
