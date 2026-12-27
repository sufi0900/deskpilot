import asyncio,tempfile,sys
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.chrome_relocation import ChromeRelocation
async def main():
 async def child(*args,**kwargs):
  assert args[0]=='powershell.exe' and 'chrome' in args[-1]
  async def wait():return 0
  return SimpleNamespace(wait=wait)
 for mode in ('mismatch','junction-failure','success'):
  with tempfile.TemporaryDirectory() as tmp:
   base=Path(tmp);src=base/'User Data';dst=base/'D-Copy';backup=base/'User Data BACKUP';src.mkdir();dst.mkdir();(src/'Local State').write_text('state');(dst/'Local State').write_text('state' if mode!='mismatch' else 'different')
   worker=ChromeRelocation();worker.paths=lambda:(src,dst,backup)
   def junction(args,**kwargs):
    assert args[:4]==['cmd.exe','/d','/c','mklink']
    if mode=='success':src.symlink_to(dst,target_is_directory=True);return SimpleNamespace(returncode=0)
    return SimpleNamespace(returncode=1)
   with patch.object(Path,'is_junction',lambda p:p.is_symlink()),patch('agent.chrome_relocation.asyncio.create_subprocess_exec',child),patch('agent.chrome_relocation.subprocess.run',junction):
    try:
     result=await worker.execute();assert mode=='success';assert result['verified'] and backup.exists() and src.resolve()==dst.resolve()
    except ValueError:
     assert mode!='success';assert src.is_dir() and not backup.exists()
    assert worker.progress=={}
 print('Chrome relocation: mismatch refusal, failed-junction rollback, successful target verification and progress cleanup passed (mock Windows commands).')
asyncio.run(main())
