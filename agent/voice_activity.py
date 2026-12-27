"""One bounded local VAD window, using the model bundled with faster-whisper.
No transcription, network request, model download, file write or inference prompt.
"""
def detect_activity(pcm):
    if not isinstance(pcm,bytes) or len(pcm)!=32000:
        raise ValueError('Speech activity requires one second of 16 kHz mono PCM.')
    import numpy as np
    from faster_whisper.vad import get_speech_timestamps, VadOptions
    audio=np.frombuffer(pcm,dtype='<i2').astype(np.float32)/32768.0
    spans=get_speech_timestamps(audio,VadOptions(threshold=.3,min_speech_duration_ms=120,min_silence_duration_ms=100,speech_pad_ms=0),sampling_rate=16000)
    last=max((int(s['end']) for s in spans),default=0)
    return {'available':True,'last_speech_sample':max(0,min(len(audio),last))}

# Stateful streaming inference for the pinned faster-whisper 1.2.1 ONNX model.
# Hidden state is private per recording. Expired sessions are bounded and evicted.
import threading
import time
_sessions = {}
_stream_lock = threading.Lock()

def detect_stream(pcm, session_id, sequence):
    import re
    import numpy as np
    from faster_whisper.vad import get_vad_model
    if not re.fullmatch(r'[a-zA-Z0-9-]{8,80}',session_id) or not isinstance(sequence,int) or sequence<0:
        raise ValueError('Invalid VAD stream identity.')
    if not isinstance(pcm,bytes) or not len(pcm) or len(pcm)>32000 or len(pcm)%3200:
        raise ValueError('Invalid VAD stream audio.')
    with _stream_lock:
        now=time.monotonic()
        for key in list(_sessions):
            if now-_sessions[key]['at']>60:_sessions.pop(key)
        state=_sessions.get(session_id)
        if state is None or state['sequence']+1!=sequence:
            if len(_sessions)>=8:_sessions.pop(min(_sessions,key=lambda k:_sessions[k]['at']))
            state={'h':np.zeros((1,1,128),np.float32),'c':np.zeros((1,1,128),np.float32),'context':np.zeros(64,np.float32),'tail':np.zeros(0,np.float32),'at':now,'sequence':sequence,'positive':0,'speaking':False}
            _sessions[session_id]=state
        audio=np.frombuffer(pcm,dtype='<i2').astype(np.float32)/32768
        tail_size=len(state['tail']);samples=np.concatenate([state['tail'],audio]);last=0;probability=0.0
        model=get_vad_model()
        for start in range(0,len(samples)-511,512):
            frame=samples[start:start+512]
            output,h,c=model.session.run(None,{'input':np.concatenate([state['context'],frame])[None,:],'h':state['h'],'c':state['c']})
            state.update(h=h,c=c,context=frame[-64:])
            probability=max(probability,float(np.asarray(output).reshape(-1)[0]))
            value=float(np.asarray(output).reshape(-1)[0])
            state['positive']=state['positive']+1 if value>=.3 else 0
            if state['positive']>=3:state['speaking']=True
            if value<.18:state['speaking']=False
            if state['speaking']:last=max(0,start+512-tail_size)
        state.update(tail=samples[len(samples)//512*512:],sequence=sequence,at=now)
        return {'available':True,'last_speech_sample':min(len(audio),last),'sample_count':len(audio),'probability':probability}
