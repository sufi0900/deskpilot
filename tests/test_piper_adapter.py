import importlib.util,sys,types,wave,io,json,hashlib
from pathlib import Path
import pytest
ROOT=Path(__file__).resolve().parents[1]
def load(name):
 s=importlib.util.spec_from_file_location(name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def test_cpu_worker_speed_and_audio(monkeypatch):
 calls={}
 class Voice:
  @staticmethod
  def load(path,use_cuda):calls.update(path=path,cuda=use_cuda);return Voice()
  def synthesize_wav(self,text,wav,syn_config):
   calls.update(text=text,scale=syn_config.length_scale);wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(22050);wav.writeframes(b'\0\0'*100)
 monkeypatch.setitem(sys.modules,'piper',types.SimpleNamespace(PiperVoice=Voice,SynthesisConfig=lambda **kw:types.SimpleNamespace(**kw)))
 audio=load('piper_worker').generate({'text':'test','model_path':'fixture.onnx','speed':1.25})
 assert calls=={'path':'fixture.onnx','cuda':False,'text':'test','scale':.8}
 with wave.open(io.BytesIO(audio)) as w:assert w.getnframes()==100
 with pytest.raises(ValueError):load('piper_worker').generate({'text':'test','model_path':'fixture','speed':0})

def test_download_manifest_checked_and_existing_files_reused(tmp_path,monkeypatch):
 setup=load('setup_piper');manifest={};blobs={}
 for voice in setup.VOICES:
  files={}
  for name in [voice+'.onnx',voice+'.onnx.json','MODEL_CARD']:
   rel=voice+'/'+name;blob=b'fixture-'+name.encode();blobs[rel]=blob;files[rel]={'size_bytes':len(blob),'md5_digest':hashlib.md5(blob).hexdigest()}
  manifest[voice]={'files':files}
 requests=[]
 def fetch(url):
  requests.append(url)
  if '/api/models/' in url:return json.dumps({'sha':'a'*40}).encode()
  if url.endswith('voices.json'):return json.dumps(manifest).encode()
  return blobs[url.split('/resolve/'+'a'*40+'/')[1]]
 monkeypatch.setattr(setup,'fetch',fetch);setup.install(tmp_path)
 assert len(list(tmp_path.glob('*.onnx')))==3
 assert json.loads((tmp_path/'download-manifest.json').read_text())['revision']=='a'*40
 requests.clear();setup.install(tmp_path);assert len(requests)==2
 (tmp_path/(setup.VOICES[0]+'.onnx')).write_bytes(b'corrupt');setup.install(tmp_path)
 assert (tmp_path/(setup.VOICES[0]+'.onnx')).read_bytes().startswith(b'fixture')
