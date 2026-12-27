"""Saved screen images are addressed by an ID, never by guessed filenames."""
import asyncio, base64, hashlib, json, os, secrets, sqlite3, struct, subprocess, zlib
from datetime import datetime, timezone
from pathlib import Path

def png_metadata(data):
    if len(data) < 33 or data[:8] != b'\x89PNG\r\n\x1a\n' or data[12:16] != b'IHDR':
        raise ValueError('ARTIFACT_INVALID: Capture did not return a PNG.')
    width,height=struct.unpack('>II',data[16:24])
    if not 0 < width <= 20000 or not 0 < height <= 20000 or len(data) > 50*1024*1024:
        raise ValueError('ARTIFACT_INVALID: Invalid image dimensions or size.')
    offset=8;has_data=False;ended=False
    while offset+12<=len(data):
        length=struct.unpack('>I',data[offset:offset+4])[0];end=offset+12+length
        if end>len(data):raise ValueError('ARTIFACT_INVALID: PNG is truncated.')
        chunk=data[offset+4:offset+8+length];crc=struct.unpack('>I',data[offset+8+length:end])[0]
        if zlib.crc32(chunk)&0xffffffff!=crc:raise ValueError('ARTIFACT_INVALID: PNG checksum failed.')
        if chunk[:4]==b'IDAT':has_data=True
        if chunk[:4]==b'IEND':ended=True;offset=end;break
        offset=end
    if not has_data or not ended or offset!=len(data):raise ValueError('ARTIFACT_INVALID: PNG image chunks are incomplete.')
    return {'format':'PNG','width':width,'height':height,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}

class Artifacts:
    def __init__(self, root, capture=None, launch=None):
        self.root=Path(root).resolve(); self.folder=self.root/'Artifacts'
        self.capture_impl=capture or self.capture_windows; self.launch=launch or self.launch_windows
        self.root.mkdir(parents=True,exist_ok=True)
        with sqlite3.connect(self.root/'tasks.sqlite3') as db:
            db.execute('CREATE TABLE IF NOT EXISTS artifacts(id TEXT PRIMARY KEY,data TEXT NOT NULL)')

    @staticmethod
    def capture_windows(bounds=None):
        if os.name!='nt':raise ValueError('CAPTURE_UNAVAILABLE: Screen capture requires an unlocked Windows desktop.')
        # Fixed local capture operation. No model-supplied commands or path interpolation.
        rect='[System.Windows.Forms.Screen]::PrimaryScreen.Bounds' if bounds is None else '[System.Drawing.Rectangle]::new('+','.join(str(int(x)) for x in bounds)+')'
        script="""$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing;
$r=RECT; $bmp=[System.Drawing.Bitmap]::new($r.Width,$r.Height); $g=[System.Drawing.Graphics]::FromImage($bmp);
try { $g.CopyFromScreen($r.Left,$r.Top,0,0,$r.Size); $m=[System.IO.MemoryStream]::new();
try { $bmp.Save($m,[System.Drawing.Imaging.ImageFormat]::Png); [Console]::Write([Convert]::ToBase64String($m.ToArray())) } finally { $m.Dispose() }
} finally { $g.Dispose(); $bmp.Dispose() }
""".replace('RECT',rect)
        try:r=subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-Command',script],capture_output=True,timeout=20,creationflags=0x08000000)
        except (OSError,subprocess.TimeoutExpired) as exc:
            raise ValueError('CAPTURE_UNAVAILABLE: Windows capture could not run; no file was saved.') from exc
        if r.returncode:raise ValueError('CAPTURE_UNAVAILABLE: Windows capture failed; no file was saved.')
        try:return base64.b64decode(r.stdout.strip(),validate=True)
        except ValueError as exc:raise ValueError('ARTIFACT_INVALID: Capture output was invalid.') from exc

    @staticmethod
    def launch_windows(path, reveal=False):
        if os.name!='nt':raise ValueError('ARTIFACT_OPEN_UNAVAILABLE: Opening a local viewer requires Windows.')
        if reveal: subprocess.Popen(['explorer.exe','/select,'+str(path)])
        else: os.startfile(str(path))

    def safe_folder(self):
        if any(p.is_symlink() or getattr(p,'is_junction',lambda:False)() for p in [self.folder,*self.folder.parents]):
            raise ValueError('ARTIFACT_INVALID: Artifact directory must not be a link.')
        self.folder.mkdir(exist_ok=True)

    async def capture(self, bounds=None, target='primary-screen'):
        data=await asyncio.to_thread(self.capture_impl,bounds)
        return self.save_png(data,target)

    def save_png(self,data,target):
        self.safe_folder();metadata=png_metadata(data)
        id=secrets.token_hex(12); path=self.folder/('capture-'+id+'.png')
        with path.open('xb') as f:f.write(data);f.flush();os.fsync(f.fileno())
        actual=png_metadata(path.read_bytes())
        if actual!=metadata:
            raise ValueError('ARTIFACT_INVALID: Saved image did not match capture bytes.')
        record={'artifact_id':id,'path':str(path),'captured_at':datetime.now(timezone.utc).isoformat(),
                'source':target,'saved':True,**actual}
        with sqlite3.connect(self.root/'tasks.sqlite3') as db:
            db.execute('INSERT INTO artifacts VALUES(?,?)',(id,json.dumps(record)))
        return {'status':'completed','verified':True,'artifact':record,'note':'Saved bytes and dimensions verified. Visual interpretation is separate.'}

    def inspect(self,id):
        if not isinstance(id,str) or len(id)!=24 or any(c not in '0123456789abcdef' for c in id):
            raise ValueError('ARTIFACT_NOT_FOUND: Use the exact returned artifact_id.')
        with sqlite3.connect(self.root/'tasks.sqlite3') as db: row=db.execute('SELECT data FROM artifacts WHERE id=?',(id,)).fetchone()
        if not row:raise ValueError('ARTIFACT_NOT_FOUND: No artifact has this ID.')
        record=json.loads(row[0]); path=Path(record['path']); self.safe_folder()
        if path.parent!=self.folder or path.is_symlink() or getattr(path,'is_junction',lambda:False)():
            raise ValueError('ARTIFACT_INVALID: Registered artifact path changed.')
        if not path.is_file():raise ValueError('ARTIFACT_NOT_FOUND: The saved artifact file is missing.')
        if path.stat().st_size>50*1024*1024:raise ValueError('ARTIFACT_INVALID: Saved artifact exceeds its size limit.')
        actual=png_metadata(path.read_bytes())
        if any(record.get(k)!=v for k,v in actual.items()):
            raise ValueError('ARTIFACT_CHANGED: Saved image changed; opening was blocked.')
        return {'status':'completed','verified':True,'artifact':record,'note':'Exact file integrity verified; image content is not inferred.'}

    async def open(self,id,reveal=False):
        result=self.inspect(id)
        try:await asyncio.to_thread(self.launch,Path(result['artifact']['path']),reveal)
        except OSError as exc:raise ValueError('ARTIFACT_OPEN_UNAVAILABLE: The default viewer could not be launched.') from exc
        return {**result,'status':'dispatched','launch_dispatched':True,'note':'Exact artifact launch dispatched. Viewer visibility requires observation or owner confirmation.'}
