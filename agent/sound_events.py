"""Optional independent AudioSet event classifier; no downloads during inference."""
from pathlib import Path
from functools import lru_cache
import threading
_lock=threading.Lock()
NON_SPEECH={'Breathing','Cough','Throat clearing','Sneeze','Sniff','Wheeze','Snoring','Gasp'}
VOICE={'Speech','Whispering','Conversation','Narration, monologue','Speech synthesizer','Singing','Child speech, kid speaking','Female speech, woman speaking','Male speech, man speaking'}
@lru_cache(maxsize=2)
def _load(directory):
    import sherpa_onnx as s
    return s.AudioTagging(s.AudioTaggingConfig(model=s.AudioTaggingModelConfig(zipformer=s.OfflineZipformerAudioTaggingModelConfig(model=str(Path(directory)/'model.int8.onnx')),num_threads=1),labels=str(Path(directory)/'class_labels_indices.csv'),top_k=527))
def event_windows(audio,directory):
    if not (Path(directory)/'model.int8.onnx').exists():return [],'not_installed'
    try:
        import numpy as np
        with _lock:
            model=_load(str(directory));out=[]
            for start in range(0,len(audio),16000):
                part=audio[start:start+16000]
                if len(part)<4000:continue
                stream=model.create_stream();stream.accept_waveform(16000,part)
                scores={x.name:float(x.prob) for x in model.compute(stream)}
                event,prob=max(((n,scores.get(n,0.0)) for n in NON_SPEECH),key=lambda x:x[1])
                speech=max((scores.get(n,0.0) for n in VOICE),default=0)
                # Strong event evidence AND weak speech evidence. Whispering is
                # explicitly a speech class, never equated to breath noise.
                if prob>=.8 and speech<.12:out.append({'start':start/16000,'end':min(len(audio),start+16000)/16000,'event':event,'probability':prob,'speech_probability':speech})
            return out,'ready'
    except (ImportError,RuntimeError,OSError,ValueError):return [],'unavailable'
