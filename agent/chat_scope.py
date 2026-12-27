"""Conversation scope for task pointers and bounded context; never resumes execution."""
import json,re
LEGACY='0'*24
class ChatScope:
 def __init__(self,live):
  self.live=live;self.db=live.engine.db
  self.db.execute('CREATE TABLE IF NOT EXISTS chat_scopes(id TEXT PRIMARY KEY,data TEXT NOT NULL)')
  self.db.execute('CREATE TABLE IF NOT EXISTS chat_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');self.db.commit()
  row=self.db.execute("SELECT value FROM chat_settings WHERE key='active'").fetchone()
  self.id=row[0] if row else LEGACY
  self._configure()
 def _configure(self):
  self.live.foundation.chat_id=self.id;self.live.task_brief.chat_id=self.id
 def switch(self,id):
  if not isinstance(id,str) or not re.fullmatch('[a-f0-9]{24}',id):raise ValueError('INVALID_ARGUMENTS: Invalid conversation identity.')
  e=self.live.engine
  if self.live.active or e.planning or e.runner and not e.runner.done():raise ValueError('CHAT_BUSY: End the active session and task before changing conversation.')
  if id==self.id:return {'chat_id':id,'changed':False}
  keys=('active_task','foundation_goal','conversation_goal')
  scope={k:v for k,v in self.db.execute('SELECT key,value FROM task_scope') if k in keys}
  old={'scope':scope,'context':self.live.context}
  row=self.db.execute('SELECT data FROM chat_scopes WHERE id=?',(id,)).fetchone();new=json.loads(row[0]) if row else {}
  with self.db:
   self.db.execute('INSERT OR REPLACE INTO chat_scopes VALUES(?,?)',(self.id,json.dumps(old)))
   self.db.execute('DELETE FROM task_scope')
   for k,v in new.get('scope',{}).items():
    if k in keys:self.db.execute('INSERT INTO task_scope VALUES(?,?)',(k,v))
   self.db.execute("INSERT OR REPLACE INTO chat_settings VALUES('active',?)",(id,))
  self.id=id;self.live.context=new.get('context',{'requests':[],'tools':[]});self._configure()
  return {'chat_id':id,'changed':True,'note':'Historical context restored. No session, permission or action was resumed.'}
 def persist(self):
  with self.db:
   row=self.db.execute('SELECT data FROM chat_scopes WHERE id=?',(self.id,)).fetchone();value=json.loads(row[0]) if row else {}
   value['context']=self.live.context
   self.db.execute('INSERT OR REPLACE INTO chat_scopes VALUES(?,?)',(self.id,json.dumps(value)))
