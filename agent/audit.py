"""Bounded correlated audit metadata; no transcript, arguments or page text."""
import hashlib,hmac,json,re,secrets,time
SAFE=re.compile(r'^[A-Za-z0-9_./:-]{1,160}$')
class Audit:
 def __init__(self,db):
  self.db=db;self.key=secrets.token_bytes(32);self.available=True
  try:db.execute('CREATE TABLE IF NOT EXISTS audit_events(id INTEGER PRIMARY KEY, data TEXT)');db.commit()
  except Exception:self.available=False
 def fingerprint(self,value):return hmac.new(self.key,json.dumps(value,sort_keys=True,default=str).encode(),hashlib.sha256).hexdigest()
 def add(self,stage,**fields):
  try:
   names={'chat_id','session_id','turn_id','call_id','task_id','goal_id','action_id','operation_id','request_id','provider','model','status','error_code','context_chars','context_fingerprint','context_sections','slot_names','slot_values_present','argument_keys','tool','evidence_keys','reply_chars','receipt_source'}
   row={'at':time.time(),'stage':stage}
   def token(x):return isinstance(x,str) and SAFE.fullmatch(x) and '://' not in x and not re.search(r'gsk_|sk-proj-|AIza',x)
   for k,v in fields.items():
    if k not in names:continue
    if isinstance(v,(bool,int,float)):row[k]=v
    elif token(v):row[k]=v
    elif isinstance(v,list):row[k]=[x for x in v[:300] if token(x)]
   with self.db:
    self.db.execute('INSERT INTO audit_events(data) VALUES(?)',(json.dumps(row),));self.db.execute('DELETE FROM audit_events WHERE id NOT IN (SELECT id FROM audit_events ORDER BY id DESC LIMIT 2000)')
  except Exception:self.available=False # Diagnostic persistence never turns a completed action into failure.
 def export(self):
  try:events=[json.loads(r[0]) for r in self.db.execute('SELECT data FROM audit_events ORDER BY id')]
  except Exception:events=[];self.available=False
  return {'schema':1,'available':self.available,'contains_content':False,'events':events}
 def clear(self):
  with self.db:self.db.execute('DELETE FROM audit_events')
