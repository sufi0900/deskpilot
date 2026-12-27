"""Read-only task lookup and owner-requested interpretation restoration."""
import json,re
class TaskRecall:
 def __init__(self,foundation):self.foundation=foundation
 def find(self,query):
  if not isinstance(query,str) or len(query)>300:raise ValueError('INVALID_ARGUMENTS: Task lookup query must be at most 300 characters.')
  terms=set(re.findall(r'\w+',query.casefold()));items=[]
  for (data,) in self.foundation.db.execute('SELECT data FROM foundation_goals'):
   goal=json.loads(data)
   if goal.get('chat_id','0'*24)!=self.foundation.chat_id:continue
   text=json.dumps({k:goal.get(k) for k in ('goal','original_request','operations','target_context')},ensure_ascii=False).casefold()
   score=sum(t in text for t in terms)
   if score or not terms:items.append((score,goal.get('updated',goal.get('created',0)),goal))
  items.sort(key=lambda x:(x[0],x[1]),reverse=True)
  return {'matches':[{k:g.get(k) for k in ('id','goal','original_request','operations','constraints','status','target_context','updated')} for _,__,g in items[:6]],'note':'Stored interpretations, not fresh page evidence. Do not execute until current owner intent is established.'}
 def resume(self,session,turn,goal_id):
  row=self.foundation.db.execute('SELECT data FROM foundation_goals WHERE id=?',(goal_id,)).fetchone()
  if not row:raise ValueError('INVALID_TARGET: Stored task no longer exists.')
  old=json.loads(row[0])
  if old.get('chat_id','0'*24)!=self.foundation.chat_id:raise ValueError('INVALID_TARGET: Task belongs to a different conversation.')
  if old.get('status')=='cancelled':raise ValueError('INTENT_REQUIRED: Cancelled tasks need an explicit new owner request, not automatic resumption.')
  result=self.foundation.record(session,turn,{'transition':'new','goal':old['goal'],'operations':old.get('operations',[]),'constraints':old.get('constraints',[]),'target_context':old.get('target_context','')})
  # record(new) makes a new owner-sourced interpretation without old snapshots or permissions.
  goal=result['goal'];goal['resumed_from']=goal_id
  with self.foundation.db:self.foundation.db.execute('UPDATE foundation_goals SET data=? WHERE id=?',(json.dumps(goal),goal['id']))
  return {**result,'note':'Task parameters restored as a new interpretation of the current owner request. Rediscover the target before any action; no actions replayed.'}
