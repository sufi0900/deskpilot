"""Explicit, bounded owner file operations. No overwrites, links or permanent deletion."""
import asyncio,json,os,secrets,shutil,time,hashlib,re
from pathlib import Path

class FileOperations:
 def list_enabled_roots(self):
  roots_file = self.root / 'EnabledFolders.json'
  stored = []
  if roots_file.exists():
   try:stored = json.loads(roots_file.read_text(encoding='utf-8'))
   except Exception:stored = []
  current_paths = [str(r) for r in self.roots]
  for s in stored:
   if s.get('path') and s['path'] not in current_paths:
    current_paths.append(s['path'])
  results = []
  for p_str in current_paths:
   p = Path(p_str)
   results.append({'path': str(p), 'exists': p.is_dir(), 'enabled': p in self.roots})
  return {'roots': results, 'workspace': str(self.root / 'Workspace')}

 def add_enabled_root(self, path_str, enabled=True):
  p = Path(path_str).absolute()
  if not p.is_dir():raise ValueError('Choose an existing folder.')
  if any(x.casefold() in ('appdata','.ssh','.aws','.config','windows','program files','program files (x86)') for x in p.parts):
   raise ValueError('System and credential folders cannot be enabled.')
  if enabled and p not in self.roots:
   self.roots.append(p)
  elif not enabled and p in self.roots:
   self.roots = [r for r in self.roots if r != p]
  roots_file = self.root / 'EnabledFolders.json'
  stored = [{'path': str(r), 'enabled': True} for r in self.roots]
  roots_file.write_text(json.dumps(stored, indent=2), encoding='utf-8')
  return self.list_enabled_roots()


 def preview_organize_folder(self, folder):
  raw_folder = (folder or '').strip()
  if not raw_folder or raw_folder.lower() == 'workspace':
   candidate = self.root / 'Workspace'
   candidate.mkdir(parents=True, exist_ok=True)
   base = self.path(str(candidate))
  elif not Path(raw_folder).is_absolute():
   base = self.path(str((self.root / raw_folder).resolve()))
  else:
   base = self.path(raw_folder)
  if not base.is_dir():
   raise ValueError('FILE_PLAN_INVALID: Choose an existing enabled folder to preview organization.')
  groups = {'.pdf':'Documents','.txt':'Documents','.md':'Documents','.docx':'Documents','.xlsx':'Spreadsheets','.csv':'Spreadsheets','.png':'Images','.jpg':'Images','.jpeg':'Images','.webp':'Images','.gif':'Images','.mp4':'Videos','.mkv':'Videos','.mov':'Videos','.mp3':'Audio','.wav':'Audio','.zip':'Archives','.rar':'Archives','.7z':'Archives','.py':'Code','.js':'Code','.cjs':'Code','.jsx':'Code','.json':'Code'}
  moves = []
  collisions = []
  category_counts = {}
  for x in sorted(base.iterdir(), key=lambda p: p.name.casefold()):
   if not x.is_file() or x.is_symlink():
    continue
   cat = groups.get(x.suffix.casefold(), 'Other')
   category_counts[cat] = category_counts.get(cat, 0) + 1
   dest = base / cat / x.name
   if dest.exists():
    collisions.append({'source': str(x), 'destination': str(dest), 'reason': 'destination_already_exists'})
   else:
    moves.append({'source': str(x), 'destination': str(dest), 'category': cat, 'size_bytes': x.stat().st_size})
  return {
   'folder': str(base),
   'dry_run_only': True,
   'total_files_scanned': len(moves) + len(collisions),
   'category_counts': category_counts,
   'proposed_moves': moves[:200],
   'collisions': collisions,
   'ready_to_organize': len(collisions) == 0,
   'note': 'Dry-run preview only. No files were moved or modified. Existing archives remain intact.'
  }

 async def detect_all_duplicates(self, folder):
  raw_folder = (folder or '').strip()
  if not raw_folder or raw_folder.lower() == 'workspace':
   candidate = self.root / 'Workspace'
   candidate.mkdir(parents=True, exist_ok=True)
   base = self.path(str(candidate))
  elif not Path(raw_folder).is_absolute():
   base = self.path(str((self.root / raw_folder).resolve()))
  else:
   base = self.path(raw_folder)
  if not base.is_dir():raise ValueError('FILE_PLAN_INVALID: Choose an existing folder.')
  files = [p for p in base.iterdir() if p.is_file() and not p.is_symlink()]
  if len(files) > 1000:raise ValueError('Duplicate comparison supports at most 1000 files per folder.')
  by_size = {}
  for p in files:
   try:
    sz = p.stat().st_size
    by_size.setdefault(sz, []).append(p)
   except OSError:pass
  groups = []
  for sz, candidates in by_size.items():
   if len(candidates) < 2:continue
   hashes = {}
   for p in candidates:
    digest = hashlib.sha256()
    with p.open('rb') as f:
     while chunk := f.read(1024*1024):
      digest.update(chunk)
      await asyncio.sleep(0)
    h = digest.hexdigest()
    hashes.setdefault(h, []).append(p)
   for h, id_list in hashes.items():
    if len(id_list) < 2:continue
    id_list.sort(key=lambda x: (bool(re.search(r' \(\d+\)$|-copy$', x.stem, re.I)), len(x.name), x.name.casefold()))
    groups.append({
     'sha256': h,
     'size_bytes': sz,
     'keep': str(id_list[0]),
     'copies': [str(x) for x in id_list[1:]],
     'total_duplicate_files': len(id_list) - 1
    })
  return {
   'folder': str(base),
   'scanned_files': len(files),
   'duplicate_groups': groups,
   'total_redundant_copies': sum(g['total_duplicate_files'] for g in groups),
   'note': 'Read-only content hashing via SHA-256. No files were deleted or renamed.'
  }

 def __init__(self,root,roots):
  self.root=Path(root);self.roots=[Path(x).absolute() for x in roots];self.plans={};self.progress={}
 def path(self,value):
  p=Path(value)
  if '..' in p.parts:raise ValueError('Parent traversal is excluded.')
  if not p.is_absolute():raise ValueError('Use an exact absolute owner file path.')
  if not any(p==r or r in p.parents for r in self.roots):raise ValueError('Path is outside enabled owner folders.')
  for x in [p,*p.parents]:
   if x.is_symlink() or (hasattr(x,'is_junction') and x.is_junction()):raise ValueError('Links/junctions are excluded from general file actions.')
  if any(x.casefold() in ('appdata','.ssh','.aws','.config','windows','program files','program files (x86)') for x in p.parts):raise ValueError('System and credential folders are excluded from general file actions.')
  if any(x in str(p) for x in ('\x00','\n','\r')) or (os.name=='nt' and ':' in str(p)[2:]):raise ValueError('Invalid file path.')
  return p
 def inspect(self,path,offset=0,limit=100):
  p=self.path(path)
  if not p.is_dir():raise ValueError('Choose an existing enabled folder.')
  if not isinstance(offset,int) or isinstance(offset,bool) or offset<0 or not isinstance(limit,int) or isinstance(limit,bool) or not 1<=limit<=200:raise ValueError('FILE_PLAN_INVALID: offset must be nonnegative and limit 1 to 200.')
  entries=sorted(p.iterdir(),key=lambda x:x.name.casefold());rows=[]
  for x in entries[offset:offset+limit]:
   try:rows.append({'path':str(x),'directory':x.is_dir(),'size':x.stat().st_size,'link':x.is_symlink() or (hasattr(x,'is_junction') and x.is_junction())})
   except OSError:pass
  return {'files':rows,'roots':[str(x) for x in self.roots],'total':len(entries),'offset':offset,'next_offset':offset+limit if offset+limit<len(entries) else None,'limit':limit}
 def prepare(self,action,source,destination='',text=''):
  src=self.path(source);ops=[]
  if action=='organize':
   if not src.is_dir():raise ValueError('Choose a folder to organize.')
   groups={'.pdf':'Documents','.txt':'Documents','.md':'Documents','.docx':'Documents','.xlsx':'Spreadsheets','.csv':'Spreadsheets','.png':'Images','.jpg':'Images','.jpeg':'Images','.webp':'Images','.gif':'Images','.mp4':'Videos','.mkv':'Videos','.mov':'Videos','.mp3':'Audio','.wav':'Audio','.zip':'Archives','.rar':'Archives','.7z':'Archives','.exe':'Installers','.msi':'Installers'}
   for x in sorted(src.iterdir(),key=lambda x:x.name.casefold()):
    if not x.is_file():continue
    self.path(str(x));folder=src/groups.get(x.suffix.casefold(),'Other');dest=folder/x.name
    if dest.exists():raise ValueError('Destination conflict: '+str(dest)+'. Nothing changed.')
    ops.append({'action':'move','source':str(x),'destination':str(dest),'stamp':[x.stat().st_size,x.stat().st_mtime_ns]})
   if len(ops)>500:raise ValueError('Organize at most 500 top-level files per task. Choose a smaller folder.')
  elif action in ('copy','move','rename','recycle','edit_text','mkdir'):
   if action!='mkdir' and not src.exists():raise ValueError('Source does not exist.')
   if action in ('copy','move','edit_text') and not src.is_file():raise ValueError('This operation currently supports files; organize creates category folders automatically.')
   dest=self.path(destination) if destination else None
   if action in ('copy','move','rename') and (not dest or dest.exists()):raise ValueError('Choose a new destination; overwrites are refused.')
   if action=='mkdir' and src.exists():raise ValueError('Folder already exists.')
   if action=='edit_text' and (src.suffix.casefold() not in ('.txt','.md','.csv','.json') or src.stat().st_size>512000 or len(text)>120000):raise ValueError('Edit supported text documents under 512 KB only.')
   if action=='recycle' and src in self.roots:raise ValueError('Cannot recycle an enabled root folder.')
   ops=[{'action':action,'source':str(src),'destination':str(dest) if dest else '', 'text':text,'stamp':[src.stat().st_size,src.stat().st_mtime_ns] if src.exists() else None}]
  else:raise ValueError('Unsupported file action.')
  if any(Path(x['source']).is_file() and Path(x['source']).stat().st_size>2*1024**3 for x in ops):raise ValueError('Per-file limit is 2 GB.')
  token=secrets.token_hex(12);plan={'id':token,'action':action,'operations':ops,'critical':action in ('recycle','edit_text'),'at':time.time()};self.plans[token]=plan
  return {**plan,'operations':[{k:v for k,v in x.items() if k not in ('text','stamp')} for x in ops],'note':'Prepared only. No changes made. Recycle/edit existing text requires one fresh contextual confirmation.'}
 def prepare_batch(self,folder,items):
  base=self.path(folder)
  if not base.is_dir():raise ValueError('FILE_PLAN_INVALID: Choose an existing folder from inspection.')
  if not isinstance(items,list) or not 1<=len(items)<=500:raise ValueError('FILE_PLAN_INVALID: Provide 1 to 500 explicit source/destination mappings.')
  ops=[];sources=set();targets=set()
  for item in items:
   if not isinstance(item,dict) or set(item)!={'source','destination'}:raise ValueError('FILE_PLAN_INVALID: Each mapping requires only source and destination.')
   src=self.path(item['source']);dest=self.path(item['destination'])
   if src.parent!=base or not src.is_file():raise ValueError('FILE_PLAN_INVALID: Each source must be an existing file directly in the inspected folder.')
   if base not in dest.parents or dest.parent==base:raise ValueError('FILE_PLAN_INVALID: Destinations must be project subfolders within the inspected folder.')
   if dest.name!=src.name:raise ValueError('FILE_PLAN_INVALID: Batch grouping must preserve filenames.')
   sk=str(src).casefold();dk=str(dest).casefold()
   if sk in sources or dk in targets:raise ValueError('FILE_PLAN_INVALID: Repeated source or destination mapping. Nothing changed.')
   if dest.exists():raise ValueError('FILE_DESTINATION_CONFLICT: Target already exists. Nothing changed; never delete or rename it automatically.')
   for parent in dest.parents:
    if parent==base:break
    if parent.exists() and not parent.is_dir():raise ValueError('FILE_PLAN_INVALID: Destination parent is not a folder.')
   if src.stat().st_size>2*1024**3:raise ValueError('FILE_PLAN_INVALID: Per-file limit is 2 GB.')
   sources.add(sk);targets.add(dk);ops.append({'action':'move','source':str(src),'destination':str(dest),'stamp':[src.stat().st_size,src.stat().st_mtime_ns]})
  token=secrets.token_hex(12);plan={'id':token,'action':'batch_move','operations':ops,'critical':False,'at':time.time()};self.plans[token]=plan
  return {**plan,'operations':[{k:v for k,v in x.items() if k!='stamp'} for x in ops],'total':len(ops),'note':'Prepared one explicit batch. Execute once; no extra approval for requested grouping. Existing subfolders stay untouched. No extraction, deletion, duplicate creation or filename guessing.'}
 def store_batch(self,action,ops,critical=False):
  token=secrets.token_hex(12);plan={'id':token,'action':action,'operations':ops,'critical':critical,'at':time.time()};self.plans[token]=plan
  return {**plan,'operations':[{k:v for k,v in x.items() if k not in ('text','stamp')} for x in ops],'total':len(ops),'note':'Prepared only. Execute returned plan_id once. Recycling requires one fresh confirmation for the whole list; normal owner-requested naming/grouping does not.'}
 def prepare_recycle_batch(self,paths):
  if not isinstance(paths,list) or not 1<=len(paths)<=500:raise ValueError('FILE_PLAN_INVALID: Provide 1 to 500 exact file paths.')
  ops=[];seen=set()
  for value in paths:
   src=self.path(value);key=str(src).casefold()
   if key in seen or not src.is_file():raise ValueError('FILE_PLAN_INVALID: Each target must be a unique existing file. Folder recycling is excluded from this batch.')
   seen.add(key);ops.append({'action':'recycle','source':str(src),'destination':'','stamp':[src.stat().st_size,src.stat().st_mtime_ns]})
  return self.store_batch('batch_recycle',ops,True)
 def prepare_image_batch(self,folder,items):
  base=self.path(folder);ops=[];used=set()
  if not base.is_dir() or not isinstance(items,list) or not 1<=len(items)<=100:raise ValueError('FILE_PLAN_INVALID: Use an existing folder and 1 to 100 visually inspected image mappings.')
  sources=set()
  def safe_name(value):
   if not isinstance(value,str) or not value.strip() or len(value)>100 or value.rstrip(' .')!=value or any(c in value for c in '<>:"/\\|?*\x00\n\r') or value.split('.')[0].upper() in {'CON','PRN','AUX','NUL',*(f'COM{i}' for i in range(1,10)),*(f'LPT{i}' for i in range(1,10))}:raise ValueError('FILE_PLAN_INVALID: Use a safe descriptive name/category without separators, extension or reserved Windows names.')
   return value.strip()
  for item in items:
   if not isinstance(item,dict):raise ValueError('FILE_PLAN_INVALID: Invalid image mapping.')
   src=self.path(item.get('source',''));key=str(src).casefold()
   if src.parent!=base or not src.is_file() or src.suffix.casefold() not in ('.png','.jpg','.jpeg','.webp') or key in sources:raise ValueError('FILE_PLAN_INVALID: Use unique observed images directly in this folder.')
   if src.stat().st_size>8*1024**2:raise ValueError('FILE_PLAN_INVALID: Visual image size limit is 8 MiB.')
   name=safe_name(item.get('name',''));category=safe_name(item['category']) if item.get('category') else ''
   parent=base/category if category else base;self.path(str(parent))
   if parent.exists() and not parent.is_dir():raise ValueError('FILE_DESTINATION_CONFLICT: Category path is not a folder.')
   if parent==src.parent and name+src.suffix==src.name:continue
   dest=parent/(name+src.suffix);number=2
   while dest.exists() or str(dest).casefold() in used:
    dest=parent/(name+' ('+str(number)+')'+src.suffix);number+=1
   self.path(str(dest));used.add(str(dest).casefold());sources.add(key);ops.append({'action':'move','source':str(src),'destination':str(dest),'stamp':[src.stat().st_size,src.stat().st_mtime_ns]})
  return self.store_batch('image_naming_grouping',ops)
 async def inspect_numbered_duplicates(self,folder):
  base=self.path(folder)
  if not base.is_dir():raise ValueError('FILE_PLAN_INVALID: Choose an existing folder.')
  files=[p for p in base.iterdir() if p.is_file() and not p.is_symlink()];groups={}
  if len(files)>500:raise ValueError('FILE_PLAN_INVALID: Duplicate comparison supports at most 500 files per folder.')
  for p in files:
   self.path(str(p));stem=re.sub(r' \(\d+\)$','',p.stem);groups.setdefault((stem.casefold(),p.suffix.casefold(),p.stat().st_size),[]).append(p)
  result=[]
  for candidates in groups.values():
   if len(candidates)<2 or not any(re.search(r' \(\d+\)$',p.stem) for p in candidates):continue
   hashes={}
   for p in candidates:
    if p.stat().st_size>2*1024**3:raise ValueError('FILE_PLAN_INVALID: Duplicate comparison limit is 2 GB per file.')
    stamp=[p.stat().st_size,p.stat().st_mtime_ns];digest=hashlib.sha256()
    with p.open('rb') as inp:
     while chunk:=inp.read(1024*1024):digest.update(chunk);await asyncio.sleep(0)
    if [p.stat().st_size,p.stat().st_mtime_ns]!=stamp:raise ValueError('FILE_PLAN_INVALID: File changed during duplicate comparison.')
    hashes.setdefault(digest.hexdigest(),[]).append(p)
   for digest,identical in hashes.items():
    if len(identical)<2:continue
    identical.sort(key=lambda p:(bool(re.search(r' \(\d+\)$',p.stem)),p.name.casefold()))
    result.append({'keep':str(identical[0]),'copies':[str(p) for p in identical[1:]],'sha256':digest})
  return {'groups':result,'note':'Read-only comparison of trailing numbered-name candidates by SHA-256. Different contents and versions are preserved. Ask once before recycling the explicit copies. Not a global duplicate scan.'}
 def recycle_paths(self,paths):
  if os.name!='nt':raise ValueError('Recycle Bin requires Windows.')
  import ctypes
  from ctypes import wintypes
  class SHFILEOP(ctypes.Structure):
   _fields_=[('hwnd',wintypes.HWND),('wFunc',wintypes.UINT),('pFrom',wintypes.LPCWSTR),('pTo',wintypes.LPCWSTR),('fFlags',ctypes.c_ushort),('fAnyOperationsAborted',wintypes.BOOL),('hNameMappings',ctypes.c_void_p),('lpszProgressTitle',wintypes.LPCWSTR)]
  opwin=SHFILEOP();opwin.wFunc=3;opwin.pFrom='\0'.join(str(p) for p in paths)+'\0\0';opwin.fFlags=0x40|0x4000|0x400
  drive_type=ctypes.windll.kernel32.GetDriveTypeW;drive_type.argtypes=[wintypes.LPCWSTR];drive_type.restype=wintypes.UINT
  if any(drive_type(str(p.anchor))!=3 for p in paths):raise ValueError('Recycle requires a fixed local disk. Remote/removable disks are excluded.')
  if ctypes.windll.shell32.SHFileOperationW(ctypes.byref(opwin)) or opwin.fAnyOperationsAborted or any(p.exists() for p in paths):raise ValueError('Recycle operation failed or was cancelled.')
 async def execute(self,token):
  plan=self.plans.pop(token,None)
  if not plan or time.time()-plan['at']>900:raise ValueError('File plan expired. Prepare again.')
  for op in plan['operations']:
   src=self.path(op['source']);dest=self.path(op['destination']) if op['destination'] else None
   if op['stamp'] and (not src.exists() or [src.stat().st_size,src.stat().st_mtime_ns]!=op['stamp']):raise ValueError('Source changed. Prepare again before execution.')
   if dest and dest.exists():raise ValueError('Destination appeared. Nothing overwritten.')
  journal={'id':token,'status':'running','total':len(plan['operations']),'completed':[],'remaining':plan['operations'],'failed':[]};path=self.root/('file-operation-'+token+'.json')
  def save():
   from .chrome_control import atomic_write
   completed_sources={x['source'] for x in journal['completed']}
   journal['remaining']=[{k:v for k,v in op.items() if k not in ('text','stamp')} for op in plan['operations'] if op['source'] not in completed_sources]
   journal['completed_count']=len(journal['completed']);journal['remaining_count']=len(journal['remaining'])
   atomic_write(path,journal)
  save()
  try:
   total=len(plan['operations'])
   if plan['action']=='batch_recycle':
    self.progress={'stage':'File operation','current':0,'total':total,'action':'batch_recycle'}
    targets=[self.path(op['source']) for op in plan['operations']]
    try:await asyncio.to_thread(self.recycle_paths,targets)
    finally:
     journal['completed']=[{'action':'recycle','source':str(p),'destination':'','verified':True} for p in targets if not p.exists()];save()
    journal['status']='completed';save();return journal
   for i,op in enumerate(plan['operations']):
    self.progress={'stage':'File operation','current':i+1,'total':total,'action':op['action']}
    src=self.path(op['source']);dest=self.path(op['destination']) if op['destination'] else None;action=op['action']
    if op['stamp'] and [src.stat().st_size,src.stat().st_mtime_ns]!=op['stamp']:raise ValueError('Source changed during task.')
    if action=='mkdir':src.mkdir()
    elif action=='rename':
     if os.name!='nt':raise ValueError('No-overwrite rename requires Windows.')
     src.rename(dest)
    elif action in ('copy','move'):
     dest.parent.mkdir(parents=True,exist_ok=True);created=False
     try:
      with src.open('rb') as inp,dest.open('xb') as out:
       created=True;digest=hashlib.sha256()
       while chunk:=inp.read(1024*1024):out.write(chunk);digest.update(chunk);await asyncio.sleep(0)
      if [src.stat().st_size,src.stat().st_mtime_ns]!=op['stamp']:raise ValueError('Source changed during copy.')
      check=hashlib.sha256()
      with dest.open('rb') as inp:
       while chunk:=inp.read(1024*1024):check.update(chunk);await asyncio.sleep(0)
      if check.digest()!=digest.digest():raise ValueError('Copy verification failed.')
      shutil.copystat(src,dest)
      if action=='move':src.unlink()
     except BaseException:
      if created and dest.exists():dest.unlink()
      raise
    elif action=='edit_text':
     backup=src.with_name(src.name+'.backup-'+token)
     with backup.open('xb') as out:out.write(src.read_bytes())
     tmp=src.with_name(src.name+'.edit-'+token)
     with tmp.open('x',encoding='utf-8') as out:out.write(op['text'])
     if [src.stat().st_size,src.stat().st_mtime_ns]!=op['stamp']:
      tmp.unlink();raise ValueError('Source changed before replacement; backup retained.')
     tmp.replace(src)
     if src.read_text(encoding='utf-8')!=op['text']:raise ValueError('Text verification failed; backup preserved.')
    elif action=='recycle':
     self.recycle_paths([src])
    journal['completed'].append({'action':action,'source':str(src),'destination':str(dest) if dest else '', 'verified':True});save();await asyncio.sleep(0)
   journal['status']='completed';save();return journal
  except BaseException as exc:
   journal['status']='cancelled' if isinstance(exc,asyncio.CancelledError) else 'partial' if journal['completed'] else 'failed'
   journal['failed']=[{'error':str(exc),'next_index':len(journal['completed'])}];save()
   if isinstance(exc,asyncio.CancelledError):raise
   raise ValueError('FILE_PARTIAL: '+str(len(journal['completed']))+'/'+str(journal['total'])+' completed. Journal '+token+'. Inspect this journal and remaining files before retrying. '+str(exc)) from exc
  finally:self.progress={}

 def inspect_journal(self,token):
  if not isinstance(token,str) or not re.fullmatch('[a-f0-9]{24}',token):raise ValueError('INVALID_TARGET: Use the exact returned file plan ID.')
  path=self.root/('file-operation-'+token+'.json')
  if not path.is_file() or path.is_symlink():raise ValueError('INVALID_TARGET: File operation journal not found.')
  return json.loads(path.read_text(encoding='utf-8'))
