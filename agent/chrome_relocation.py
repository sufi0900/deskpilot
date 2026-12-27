"""Dedicated Windows Chrome relocation; no arbitrary shell execution or backup deletion."""
import asyncio,os,subprocess
from pathlib import Path
class ChromeRelocation:
 def __init__(self):self.progress={}
 def paths(self):
  if os.name!='nt':raise ValueError('Chrome relocation requires Windows.')
  src=Path(os.environ['LOCALAPPDATA'])/'Google/Chrome/User Data';dst=Path('D:/Chrome/User Data');backup=src.with_name('User Data BACKUP')
  return src,dst,backup
 def inspect(self):
  src,dst,backup=self.paths()
  return {'source':str(src),'destination':str(dst),'backup':str(backup),'source_exists':src.exists(),'destination_exists':dst.exists(),'backup_exists':backup.exists(),'junction':src.is_junction(),'note':'Fixed Chrome-profile relocation only. Closing Chrome may lose unsaved work. Backup is never deleted by this tool.'}
 async def execute(self):
  try:return await self._execute()
  finally:self.progress={}
 async def _execute(self):
  src,dst,backup=self.paths()
  if src.is_junction():
   if src.resolve()!=dst.resolve():raise ValueError('Chrome junction targets a different destination.')
   return {'verified':True,'already_relocated':True,'backup_preserved':backup.exists(),'target':str(dst)}
  if not src.is_dir() or not dst.is_dir() or backup.exists():raise ValueError('Original and copied profile must exist and backup must not already exist. Inspect state; no guessing or backup overwrites.')
  if dst.is_symlink() or dst.is_junction() or not (dst/'Local State').is_file():raise ValueError('Destination is not a plain copied Chrome profile.')
  # Controlled fixed process command. No user-supplied PowerShell is accepted.
  self.progress={'stage':'Closing Chrome after owner confirmation'}
  proc=await asyncio.create_subprocess_exec('powershell.exe','-NoProfile','-NonInteractive','-Command','Stop-Process -Name chrome -Force -ErrorAction SilentlyContinue',stdout=asyncio.subprocess.DEVNULL,stderr=asyncio.subprocess.DEVNULL)
  await asyncio.wait_for(proc.wait(),20)
  check=await asyncio.create_subprocess_exec('powershell.exe','-NoProfile','-NonInteractive','-Command','if (Get-Process chrome -ErrorAction SilentlyContinue) { exit 1 }',stdout=asyncio.subprocess.DEVNULL,stderr=asyncio.subprocess.DEVNULL)
  if await asyncio.wait_for(check.wait(),20):raise ValueError('Chrome still running. Nothing relocated.')
  self.progress={'stage':'Checking copied Chrome profile file sizes and paths'}
  # No junction traversal; compare every copied relative file before switching.
  counts=[]
  for folder in (src,dst):
   rows={}
   for base,dirs,files in os.walk(folder,followlinks=False):
    base=Path(base)
    for d in dirs:
     p=base/d
     if p.is_symlink() or p.is_junction():raise ValueError('Linked profile directory is unsupported.')
    for name in files:
     p=base/name
     if p.is_symlink():raise ValueError('Linked profile file is unsupported.')
     rows[str(p.relative_to(folder))]=p.stat().st_size
    await asyncio.sleep(0)
   counts.append(rows)
  if counts[0]!=counts[1]:raise ValueError('Copied profile differs from original. No junction created; refresh the copy after closing Chrome.')
  if any(c in str(src)+str(dst) for c in '&|<>^%!\r\n'):raise ValueError('Unsupported characters in junction paths.')
  self.progress={'stage':'Preserving original profile and creating junction'}
  src.rename(backup)
  try:
   # Keep this short filesystem transition synchronous so cancellation cannot interrupt rollback.
   result=subprocess.run(['cmd.exe','/d','/c','mklink','/J',str(src),str(dst)],capture_output=True,timeout=15)
   if result.returncode or not src.is_junction() or src.resolve()!=dst.resolve():raise ValueError('Junction creation/verification failed.')
  except BaseException:
   if src.is_junction():src.rmdir()
   if not src.exists() and backup.exists():backup.rename(src)
   raise
  finally:self.progress={}
  return {'verified':True,'source':str(src),'target':str(dst),'backup':str(backup),'files_checked':len(counts[0]),'comparison':'Relative file paths and sizes only, not byte checksums','note':'Backup preserved. Open Chrome and check profiles, tabs, extensions and sign-in manually. No backup deleted.'}
