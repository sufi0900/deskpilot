"""Owner-reviewed Supabase SQL execution. Credentials never enter agent tools."""
import asyncio,hashlib,json,re,secrets,time
from pathlib import Path
import httpx
from .chatgpt_provider import protect
from .chrome_control import atomic_write

class SQLReview:
 def __init__(self,root,path):
  self.root=Path(root);self.path=path;self.secret='';self.project='';self.pending=None;self.lock=asyncio.Lock();self.journal=self.root/'SQLJournal.json'
  try:
   data=json.loads(protect((self.root/'SupabaseCredential.bin').read_bytes(),True));self.secret=data['token'];self.project=data['project']
  except (OSError,ValueError,KeyError):pass
 def status(self):return {'configured':bool(self.secret),'project':self.project,'pending':self.pending}
 def configure(self,project,token,remember=False):
  if not re.fullmatch('[a-z0-9]{20}',project):raise ValueError('Enter the 20-character Supabase project reference.')
  if not isinstance(token,str) or not 20<=len(token)<=1000 or any(c.isspace() for c in token):raise ValueError('Enter a valid management access token locally.')
  if self.lock.locked():raise ValueError('Wait for SQL execution to finish.')
  data={'project':project,'token':token};encoded=protect(json.dumps(data).encode()) if remember else None
  self.project=project;self.secret=token;self.pending=None
  f=self.root/'SupabaseCredential.bin'
  if encoded:f.write_bytes(encoded)
  else:f.unlink(missing_ok=True)
  return self.status()
 def clear(self):
  if self.lock.locked():raise ValueError('Wait for SQL execution to finish.')
  self.secret='';self.project='';self.pending=None;(self.root/'SupabaseCredential.bin').unlink(missing_ok=True);return self.status()
 def prepare(self,target):
  if not self.secret:raise ValueError('Configure Supabase in the SQL review panel first.')
  p=self.path(target)
  if p.suffix.lower()!='.sql' or not p.is_file() or p.stat().st_size>200000:raise ValueError('Choose a workspace .sql file up to 200 KB.')
  sql=p.read_text(encoding='utf-8-sig')
  if not sql.strip():raise ValueError('SQL file is empty.')
  digest=hashlib.sha256(sql.encode()).hexdigest();key=self.project+':'+digest
  records=json.loads(self.journal.read_text()) if self.journal.exists() else {}
  if key in records:raise ValueError('This exact script was already attempted for this project. Inspect the database before any further migration; automatic replay is blocked.')
  self.pending={'id':secrets.token_hex(12),'project':self.project,'file':target,'sql':sql,'sha256':digest,'created':time.time(),'status':'review'}
  return {k:v for k,v in self.pending.items() if k!='sql'}|{'note':'Review the complete SQL and exact project in the SQL review panel. Execution requires its owner button; no model can approve it.'}
 async def execute(self,id,sha256,project):
  async with self.lock:
   p=self.pending
   if not p or p['id']!=id or p['status']!='review' or p['sha256']!=sha256 or p['project']!=project or project!=self.project:raise ValueError('SQL review changed or was already executed. Review again.')
   if time.time()-p['created']>900:raise ValueError('SQL review expired. Prepare it again.')
   actual=self.path(p['file']).read_text(encoding='utf-8-sig')
   if hashlib.sha256(actual.encode()).hexdigest()!=sha256:raise ValueError('SQL file changed since review. Prepare it again.')
   records=json.loads(self.journal.read_text()) if self.journal.exists() else {};key=project+':'+sha256
   if key in records:raise ValueError('Duplicate SQL attempt blocked.')
   p['status']='running';records[key]={'status':'uncertain','file':p['file'],'at':time.time()};atomic_write(self.journal,records)
   try:
    async with httpx.AsyncClient(timeout=60,follow_redirects=False) as client:
     response=await client.post(f'https://api.supabase.com/v1/projects/{project}/database/query',headers={'Authorization':'Bearer '+self.secret},json={'query':p['sql'],'read_only':False})
    if response.status_code not in (200,201):raise ValueError('Supabase returned HTTP '+str(response.status_code)+'. Inspect the project before retrying; no automatic replay.')
    p['status']='completed';records[key]['status']='completed';atomic_write(self.journal,records)
    return {'status':'completed','project':project,'sha256':sha256,'note':'Supabase accepted the SQL request. Verify the expected schema/data separately. No CLI migration-history entry was created by this app.'}
   except (httpx.HTTPError,ValueError):
    p['status']='uncertain';raise ValueError('SQL outcome is uncertain or rejected. Inspect Supabase before any new attempt. No automatic replay.')
