"""Replay an owner-supplied file. No audio or model download is bundled.
Usage: python tests/whisper_audio_probe.py AUDIO [--model-path LOCAL_MODEL]
"""
import argparse,json,sys,time
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from faster_whisper.audio import decode_audio
from faster_whisper.vad import get_speech_timestamps,VadOptions
from agent.speech import transcription_options
p=argparse.ArgumentParser();p.add_argument('audio');p.add_argument('--model-path');a=p.parse_args()
x=decode_audio(a.audio,sampling_rate=16000)
opts=transcription_options('final');assert opts['vad_filter'] is False and opts['no_speech_threshold']==.9
spans=get_speech_timestamps(x,VadOptions(threshold=.35,min_silence_duration_ms=400,speech_pad_ms=250))
report={'duration_seconds':round(len(x)/16000,3),'old_retained_seconds':round(sum(s['end']-s['start'] for s in spans)/16000,3),'new_audio_preserved_seconds':round(len(x)/16000,3)}
if a.model_path:
 from faster_whisper import WhisperModel
 model=WhisperModel(a.model_path,device='cpu',compute_type='int8',cpu_threads=4)
 results=[]
 for old in [True,False]:
  settings={**opts,'vad_filter':True,'no_speech_threshold':.7} if old else opts
  at=time.monotonic();segments,_=model.transcribe(x,language='en',**settings)
  results.append({'old_filter':old,'text':' '.join(s.text.strip() for s in segments),'seconds':round(time.monotonic()-at,3)})
 report['recognition']=results
print(json.dumps(report,indent=2))
