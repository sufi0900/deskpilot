"""Download three selected upstream voices with a revision-pinned manifest and checksums."""
import argparse,hashlib,json,os,tempfile,urllib.request
from pathlib import Path
VOICES=['en_US-lessac-medium','ur_PK-fasih-medium','hi_IN-rohan-medium']
BASE='https://huggingface.co/rhasspy/piper-voices'
def fetch(url):
    with urllib.request.urlopen(url,timeout=60) as response:return response.read()
def install(root):
    root=Path(root).resolve();root.mkdir(parents=True,exist_ok=True)
    revision=json.loads(fetch('https://huggingface.co/api/models/rhasspy/piper-voices'))['sha']
    if not isinstance(revision,str) or len(revision)!=40 or any(c not in '0123456789abcdef' for c in revision):raise ValueError('Invalid upstream revision')
    manifest=json.loads(fetch(f'{BASE}/resolve/{revision}/voices.json'));records={}
    for voice in VOICES:
        row=manifest[voice];files={}
        for rel,meta in row['files'].items():
            name=Path(rel).name
            if name not in (voice+'.onnx',voice+'.onnx.json','MODEL_CARD'):continue
            dest=root/(voice+'-MODEL_CARD.md' if name=='MODEL_CARD' else name)
            if not dest.exists() or dest.stat().st_size!=meta['size_bytes'] or hashlib.md5(dest.read_bytes()).hexdigest()!=meta['md5_digest']:
                blob=fetch(f'{BASE}/resolve/{revision}/{rel}')
                if len(blob)!=meta['size_bytes'] or hashlib.md5(blob).hexdigest()!=meta['md5_digest']:raise ValueError('Voice checksum mismatch: '+voice)
                fd,tmp=tempfile.mkstemp(dir=root,suffix='.download')
                try:
                    with os.fdopen(fd,'wb') as out:out.write(blob)
                    os.replace(tmp,dest)
                finally:
                    if os.path.exists(tmp):os.unlink(tmp)
            files[dest.name]={'sha256':hashlib.sha256(dest.read_bytes()).hexdigest(),'source':rel}
        if not all((root/(voice+ext)).exists() for ext in ('.onnx','.onnx.json')):raise ValueError('Missing voice files: '+voice)
        records[voice]=files
    (root/'download-manifest.json').write_text(json.dumps({'revision':revision,'voices':records},indent=2))
    return root
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--models',required=True);p.add_argument('--settings',required=True);a=p.parse_args()
    root=install(a.models);settings=Path(a.settings);settings.parent.mkdir(parents=True,exist_ok=True)
    tmp=settings.with_suffix('.tmp');tmp.write_text(json.dumps({'modelRoot':str(root)}));tmp.replace(settings)
    print('Downloaded and checked English, Pakistani Urdu and Hindi voices at '+str(root))
