"""A/B your own whispered recording across Whisper models, using the app's real pipeline.

  .\\.venv\\Scripts\\python.exe tools\\voice_ab_test.py my_whisper.wav --models data\\SpeechModel_base data\\SpeechModel_turbo --language en

Prints, per model: load time, decode time, real-time factor, transcript, and what the
phantom-text guard removed. Put the text you actually said in --reference to get a word error rate.
"""
import argparse,sys,time,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.audio_turn import prepare_audio
from agent.speech import assess_segments,transcription_options,offset_segments

def wer(ref,hyp):
    r=re.findall(r"[\w']+",ref.casefold());h=re.findall(r"[\w']+",hyp.casefold())
    d=list(range(len(h)+1))
    for i,a in enumerate(r,1):
        prev,d[0]=d[0],i
        for j,b in enumerate(h,1):prev,d[j]=d[j],min(d[j]+1,d[j-1]+1,prev+(a!=b))
    return d[-1]/max(1,len(r))

ap=argparse.ArgumentParser();ap.add_argument('audio');ap.add_argument('--models',nargs='+',required=True)
ap.add_argument('--language',default='en',help="'en', 'ur' or 'auto'");ap.add_argument('--reference');ap.add_argument('--reference-file',help='UTF-8 transcript file; avoids shell quoting and command-length problems');ap.add_argument('--threads',type=int,default=6)
a=ap.parse_args()
if a.reference_file:a.reference=Path(a.reference_file).read_text(encoding='utf-8')
from faster_whisper import WhisperModel
t=time.perf_counter();prep=prepare_audio(a.audio);secs=prep['metrics']['duration_seconds']
print(f"audio {secs:.1f}s, prepared in {time.perf_counter()-t:.2f}s, units={len(prep['units'])}, speech_spans={len(prep.get('speech_spans') or [])}, empty={prep['empty']}")
if prep['empty']:sys.exit('Nothing but room noise was found in this file.')
for m in a.models:
    t=time.perf_counter();model=WhisperModel(m,device='cpu',compute_type='int8',cpu_threads=a.threads);load=time.perf_counter()-t
    lang=None if a.language=='auto' else a.language;segs=[];t=time.perf_counter()
    for u,r in zip(prep['units'],prep['unit_ranges']):
        s,info=model.transcribe(u,language=lang,**transcription_options('final'));lang=lang or info.language
        segs+=offset_segments(s,r['start'])
    dec=time.perf_counter()-t;res=assess_segments(segs,speech_spans=prep.get('speech_spans'))
    print(f"\n=== {m}\nload {load:.1f}s | decode {dec:.1f}s | {dec/secs:.2f}x audio length | language {lang}")
    print('TEXT   :',res['candidate_text']);print('RAW    :',res['raw_text'])
    if res['phantom_suppressed']:print('GUARD  : removed',[(p['text'],p['reason']) for p in res['phantom_suppressed']])
    if res['needs_repeat']:print('REVIEW :',res['reason'])
    if a.reference:print(f"WER    : {wer(a.reference,res['candidate_text'])*100:.1f}%")
