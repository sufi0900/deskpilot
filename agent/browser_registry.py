"""Per-connection inventories. No shared last-writer-wins profile selection."""
import json,re,time
from pathlib import Path
UUID=re.compile(r'[a-f0-9-]{36}')
def valid_id(value):return isinstance(value,str) and UUID.fullmatch(value) is not None
class BrowserRegistry:
 def __init__(self,root):self.root=Path(root)
 def connections(self):
  profiles={}
  for p in (self.root/'browser-connections').glob('*/snapshot.json'):
   try:
    row=json.loads(p.read_text());cid=row['connection_id'];profile=row['browser_session_id']
    if not valid_id(cid) or p.parent.name!=cid or not valid_id(profile):continue
    if profile not in profiles or row['connected_at']>profiles[profile]['connected_at']:profiles[profile]=row
   except (OSError,ValueError,KeyError,TypeError):continue
  out=[]
  for row in profiles.values():
   age=time.time()-row['updated'];out.append({**row,'available':0<=age<=75,'age_seconds':round(age,1),'browser_name':row.get('browser_name','Chrome'),'profile_label':row.get('profile_label') or 'Profile '+row['browser_session_id'][-6:]})
  return sorted(out,key=lambda r:(r['browser_name'],r['profile_label'],r['connection_id']))
 def choose(self,connection_id):
  row=next((r for r in self.connections() if r['connection_id']==connection_id and r['available']),None)
  if not row:raise ValueError('BROWSER_DISCONNECTED: The selected browser connection is unavailable.')
  from .chrome_control import atomic_write
  atomic_write(self.root/'selected-browser.json',{'connection_id':connection_id,'browser_session_id':row.get('browser_session_id')});return row
 def state(self):
  rows=self.connections()
  if not rows:return None
  try:
   sel_obj=json.loads((self.root/'selected-browser.json').read_text())
   selected=sel_obj['connection_id']
   selected_session=sel_obj.get('browser_session_id')
  except (OSError,ValueError,KeyError):selected=None;selected_session=None
  chosen=next((r for r in rows if r['connection_id']==selected),None)
  if not chosen and selected_session:
   chosen=next((r for r in rows if r.get('browser_session_id')==selected_session and r.get('available')),None)
  if not chosen and selected:return {'available':False,'tabs':[],'connections':self.summaries(rows),'note':'Selected browser disconnected. Discover and select a new connection.'}
  if not chosen and len(rows)==1:chosen=rows[0]
  if not chosen:return {'available':True,'control':False,'tabs':[],'connections':self.summaries(rows),'requires_browser_selection':True,'note':'Use navigate_browser to choose the browser/profile; inventories remain separate.'}
  return {**chosen,'connections':self.summaries(rows)}
 @staticmethod
 def summaries(rows):return [{k:r.get(k) for k in ('connection_id','browser_session_id','browser_name','profile_label','available','age_seconds','inventory_total','inventory_truncated','control')} for r in rows]
