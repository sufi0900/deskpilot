"""Install revision- and checksum-pinned optional event weights (26 MB)."""
from pathlib import Path
import hashlib,json,shutil,tempfile
from huggingface_hub import hf_hub_download
REPO='k2-fsa/sherpa-onnx-zipformer-small-audio-tagging-2024-04-15'
REVISION='c24f9d0fdf7d0b8c0c4f9733aa0cac51fda10c95'
FILES={'model.int8.onnx':'69304b8a1b96bbe6b7d16c24079f0732c65faf3568a14cb82a8238c709afe76c','class_labels_indices.csv':'cdd1049833c4b86127c2773ac0d14a2754b6a6d0d1798002ed5c66e699708429'}
def main():
    root=Path(__file__).resolve().parents[1]/'data'/'SoundEvents';root.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root) as temp:
        for name,digest in FILES.items():
            file=Path(hf_hub_download(REPO,name,revision=REVISION,local_dir=temp))
            if hashlib.sha256(file.read_bytes()).hexdigest()!=digest:raise RuntimeError('Sound-event model checksum mismatch: '+name)
        for name in FILES:shutil.copy2(Path(temp)/name,root/(name+'.tmp'));(root/(name+'.tmp')).replace(root/name)
    (root/'download-manifest.json').write_text(json.dumps({'repo':REPO,'revision':REVISION,'sha256':FILES},indent=2))
    print('Optional sound-event model installed. Restart the app. Microphone acceptance is still required.')
if __name__=='__main__':main()
