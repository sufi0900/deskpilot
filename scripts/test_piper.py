"""Standalone Windows qualification: generate samples and record actual timings."""
import json,time,wave,io,os
from pathlib import Path
from piper_worker import generate
SAMPLES={'en_US-lessac-medium':'Hello! I am ready to help with your PC tasks.','ur_PK-fasih-medium':'میں آپ کے کمپیوٹر کے کاموں میں مدد کے لیے تیار ہوں۔','hi_IN-rohan-medium':'मैं आपके कंप्यूटर के कामों में मदद के लिए तैयार हूँ।'}
def main():
    root=Path(__file__).resolve().parents[1];data=Path(os.environ.get('VOICE_AGENT_DATA',root/'data'));models=Path(json.loads((data/'piper-settings.json').read_text())['modelRoot']);out=data/'piper-tests';out.mkdir(parents=True,exist_ok=True);results=[]
    for voice,text in SAMPLES.items():
        start=time.monotonic();audio=generate({'text':text,'model_path':str(models/(voice+'.onnx')),'speed':1});elapsed=time.monotonic()-start
        with wave.open(io.BytesIO(audio),'rb') as wav:duration=wav.getnframes()/wav.getframerate()
        file=out/(voice+'.wav');file.write_bytes(audio);print(f'{voice}: {elapsed:.2f}s generation for {duration:.2f}s audio. Playing sample...')
        import winsound
        winsound.PlaySound(str(file),winsound.SND_FILENAME)
        results.append({'voice':voice,'generation_seconds':elapsed,'audio_seconds':duration,'generation_to_audio_ratio':elapsed/duration,'audible_owner_acceptance':'pending'})
    (out/'timings.json').write_text(json.dumps(results,indent=2));print('Samples and timings saved to data/piper-tests. Confirm pronunciation and audible playback yourself.')
if __name__=='__main__':main()
