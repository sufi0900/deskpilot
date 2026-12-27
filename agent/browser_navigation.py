"""One navigation skill: discover -> clarify -> activate -> independently verify.
Only existing HTTP(S) tab selection and explicitly requested new tabs. No page edits.
"""
import time,asyncio
from .browser_registry import BrowserRegistry
from .chrome_control import ChromeControl
class BrowserNavigation:
 def __init__(self,engine):
  self.engine=engine;self.registry=BrowserRegistry(engine.root if hasattr(engine,'root') else engine.tools.root)
  engine.db.execute('CREATE TABLE IF NOT EXISTS navigation_creations(id TEXT PRIMARY KEY,data TEXT NOT NULL)');engine.db.execute('CREATE TABLE IF NOT EXISTS navigation_primary(key TEXT PRIMARY KEY,data TEXT NOT NULL)');engine.db.execute('CREATE TABLE IF NOT EXISTS navigation_recent(key TEXT PRIMARY KEY,data TEXT NOT NULL)');engine.db.commit()
 def save_creation(self,record):
  import json
  with self.engine.db:self.engine.db.execute('INSERT OR REPLACE INTO navigation_creations VALUES(?,?)',(record['id'],json.dumps(record)))
 async def creation(self,session,row,args):
  import json,hashlib
  from urllib.parse import urlsplit,urlunsplit
  action=args.get('action');records=[json.loads(r[0]) for r in self.engine.db.execute('SELECT data FROM navigation_creations')]
  if action=='reconcile_open':
   record=next((r for r in records if r['id']==args.get('operation_id')),None)
   if not record or record['connection_id']!=row['connection_id']:raise ValueError('INVALID_TARGET: Reconcile the creation in its original connection.')
   packet=await self.adapter(row).run('discover','',json.dumps({'tab_id':record['tab_id']} if record.get('tab_id') else {'query':record['query']}));content=packet.get('content',{});tabs=content.get('tabs',[])
   candidates=tabs if record.get('tab_id') else [t for t in tabs if t['id'] not in record['before_ids']] if record['before_complete'] and content.get('match_count')==len(tabs) else []
   if len(candidates)==1:
    record.update(state='completed',tab_id=candidates[0]['id']);self.save_creation(record)
    return {'status':'observed','verified':False,'operation_id':record['id'],'message':'The previously created tab is present. I haven’t created another one.','reconciliation':'not_required'}
   return {'status':'uncertain','requested_satisfied':False,'operation_id':record['id'],'message':'I still can’t reconcile that creation. I haven’t opened another tab.','reconciliation':'required'}
  url=args['url'];key=hashlib.sha256(json.dumps([session['id'],session['turn'],row['connection_id'],url,args.get('window_id')]).encode()).hexdigest()[:24]
  previous=next((r for r in records if r['id']==key or r['connection_id']==row['connection_id'] and r['url_hash']==hashlib.sha256(url.encode()).hexdigest() and r['state']=='uncertain'),None)
  if previous and previous['state']=='completed':return {'status':'observed','verified':False,'operation_id':previous['id'],'message':'That new tab was already created; I haven’t opened another one.','reconciliation':'not_required'}
  if previous:return await self.creation(session,row,{'action':'reconcile_open','operation_id':previous['id']})
  u=urlsplit(url);query=urlunsplit((u.scheme,u.netloc,u.path or '/','',''))
  packet=await self.adapter(row).run('discover','',json.dumps({'query':query}));content=packet.get('content',{});before=content.get('tabs',[])
  record={'id':key,'connection_id':row['connection_id'],'url_hash':hashlib.sha256(url.encode()).hexdigest(),'query':query,'before_ids':[t['id'] for t in before],'before_complete':len(before)==content.get('match_count'),'state':'uncertain','at':time.time()};self.save_creation(record)
  try:
   result=await self.adapter(row).run('open',url,json.dumps({'window_id':args['window_id']} if 'window_id' in args else {}))
   record['tab_id']=result.get('tab_id');self.save_creation(record)
   # A verified creation survives a later page-load/read failure. Never call it an unacknowledged creation.
   acknowledged=self.report(result,row,created=True)
   if acknowledged.get('requested_satisfied'):
    record['state']='completed';self.save_creation(record)
   if result.get('content',{}).get('page_loading') is True:
    deadline=time.monotonic()+30
    while time.monotonic()<deadline:
     packet=await asyncio.wait_for(self.adapter(row).run('discover','',json.dumps({'tab_id':result['tab_id']})),max(.1,deadline-time.monotonic()))
     visible=packet.get('content',{}).get('tabs',[])
     if len(visible)!=1 or visible[0]['windowId']!=result['window_id']:raise ValueError('INVALID_TARGET: New tab disappeared or changed window.')
     if visible[0].get('loading') is False:
      result['content']['page_loading']=False;break
     await asyncio.sleep(.5)
   report=self.report(result,row,created=True)
   if result.get('content',{}).get('page_loading'):
    report.update(message='The new tab is open, but its page is still loading. I have not opened another tab.',ready_for_next_stage=False)
   record.update(tab_id=result.get('tab_id'),state='completed' if report['requested_satisfied'] else 'uncertain');self.save_creation(record)
   return {**report,'operation_id':key}
  except (ValueError,asyncio.TimeoutError) as error:
   from .error_codes import error_code
   cause=str(error) or 'The page readiness check timed out.'
   if record.get('state')=='completed':return {**acknowledged,'operation_id':key,'ready_for_next_stage':False,'message':'The new tab opened, but I could not confirm its page finished loading. '+cause,'readiness_error':error_code(cause),'reconciliation':'not_required'}
   return {'status':'uncertain','requested_satisfied':False,'operation_id':key,'errorCode':error_code(cause),'message':'I could not confirm whether the new tab opened. '+cause,'reconciliation':'required','next_step':'Inspect the original connection using reconcile_open with this operation_id. Do not create another tab or ask the owner to reconcile internal state.'}

 def rows(self):return self.registry.connections()
 def adapter(self,row,tabs=None):
  def state():
   fresh=next((r for r in self.rows() if r['connection_id']==row['connection_id'] and r['available']),None)
   if not fresh:raise ValueError('BROWSER_DISCONNECTED: The browser connection changed. Discover again.')
   return {**fresh,'tabs':tabs if tabs is not None else fresh['tabs']}
  return ChromeControl(self.engine.tools.root,state)
 def ask(self,session,rows,kind,query,args,total=None):
  choices=[]
  for i,row in enumerate(rows[:6]):
   label=chr(65+i);tab=row.get('tab');description=row['browser']['profile_label']+' in '+row['browser']['browser_name']
   if row.get('window_id') is not None:description+=' — '+(row.get('window_title') or 'window '+str(i+1))
   if tab:description+=' — '+tab.get('title','Untitled')[:100]
   choices.append({'choice':label,'description':description,'row':row})
  session['navigation_choices']={'choices':choices,'kind':kind,'query':query,'args':args,'turn':session['turn'],'expires':time.time()+180}
  session['waiting_turn']=session['turn']
  question=('I found more than one browser. Which would you like me to use? ' if kind=='browser' else 'I found a few windows. Which one do you mean? ' if kind=='window' else 'I found a few matching tabs. Which one do you mean? ')+ ' '.join(c['choice']+': '+c['description']+'.' for c in choices)+' You can say the name or the letter.'
  if total and total>len(choices):question+='; '+str(total)+' matches in total. Give a more specific title/account or choose one of these.'
  return {'status':'waiting','interaction_state':'waiting_for_owner','question':question,'choices':[{'choice':c['choice'],'description':c['description']} for c in choices],'requested_satisfied':False}
 async def run(self,session,args):
  try:return await self._run(session,args)
  except ValueError as error:
   if not str(error).startswith(('DISCOVERY_CHANGED:','CHOICE_EXPIRED:','INVALID_TARGET: That navigation choice changed.')):raise
   pending=session.pop('navigation_choices',None)
   if not pending and str(error).startswith('CHOICE_EXPIRED:'):raise
   retry=dict(pending['args'] if pending else args);retry.pop('choice',None)
   session['navigation_reconfirm']=bool(args.get('choice'))
   try:return await self._run(session,retry)
   finally:session.pop('navigation_reconfirm',None)
 async def _run(self,session,args):
  action=args.get('action','select');query=args.get('query','').strip();rows=[r for r in self.rows() if r['available']]
  if not any(args.get(k) for k in ('connection_id','browser','profile','choice','all_browsers')) and action!='list' and session.get('navigation_connection'):
   rows=[r for r in rows if r['connection_id']==session['navigation_connection']]
  if args.get('connection_id'):rows=[r for r in rows if r['connection_id']==args['connection_id']]
  if args.get('browser'):rows=[r for r in rows if r['browser_name'].casefold()==args['browser'].casefold()]
  if args.get('profile'):rows=[r for r in rows if args['profile'].casefold() in r['profile_label'].casefold()]
  if len(rows)>16:return self.ask(session,[{'browser':r} for r in rows],'browser',query,args,len(rows))
  if not rows:raise ValueError('BROWSER_DISCONNECTED: No matching connected browser/profile. Enable sharing and navigation in that extension; no other browser was substituted.')
  if args.get('choice'):
   pending=session.get('navigation_choices');choice=args['choice'].strip().upper()
   if not pending or pending['expires']<time.time() or session['turn']<=pending['turn']:raise ValueError('CHOICE_EXPIRED: Discover fresh navigation choices; no selection occurred.')
   selected=next((c['row'] for c in pending['choices'] if c['choice']==choice),None)
   if not selected:raise ValueError('INVALID_TARGET: Choose a label from the current navigation question.')
   row=next((r for r in rows if r['connection_id']==selected['browser']['connection_id']),None)
   if not row:raise ValueError('BROWSER_DISCONNECTED: That choice disconnected. Discover again.')
   if pending['kind']=='tab':
    return await self.activate(session,row,selected['tab'],pending['query'],pending['args'],selected.get('duplicate_count',0))
   self.registry.choose(row['connection_id']);session['navigation_connection']=row['connection_id']
   rows=[row];query=pending['query'];args={**pending['args'],'connection_id':row['connection_id']}
   if pending['kind']=='window':args['window_id']=selected['window_id']
   action=args.get('action','select')
   session.pop('navigation_choices',None)
  if action=='list':
   if len(rows)>1:return self.ask(session,[{'browser':r} for r in rows],'browser',query,args)
   self.registry.choose(rows[0]['connection_id']);session['navigation_connection']=rows[0]['connection_id']
   return {'status':'observed','verified':False,'connections':self.registry.summaries(rows),'message':'Connected browser: '+rows[0]['browser_name']+' / '+rows[0]['profile_label']+'. Tell me which tab to select.'}
  if action in ('open_new','reconcile_open'):
   if len(rows)>1:return self.ask(session,[{'browser':r} for r in rows],'browser',query,args)
   if action=='open_new' and not args.get('url'):raise ValueError('INVALID_ARGUMENTS: A new tab requires an explicit destination URL.')
   row=rows[0];self.registry.choose(row['connection_id']);session['navigation_connection']=row['connection_id']
   return await self.creation(session,row,args)
  if not query and args.get('position') is None and len(rows)>1:return self.ask(session,[{'browser':r} for r in rows],'browser',query,args)
  candidates=[];total=0
  if args.get('position') is not None and len(rows)>1:return self.ask(session,[{'browser':r} for r in rows],'browser',query,args)
  for row in rows:
   if not row.get('control'):return {'status':'blocked','requested_satisfied':False,'message':'Navigation is disabled in '+row['profile_label']+'. Enable it there or specify another browser/profile; I haven’t substituted one.'}
   spec={'query':query,'offset':args.get('offset',0),'active_only':not query and args.get('position') is None}
   for key in ('window_id','position'):
    if key in args:spec[key]=args[key]
   try:packet=await self.adapter(row).run('discover','',__import__('json').dumps(spec))
   except ValueError as error:
    # Never infer a unique target from a subset of failed browser discoveries.
    return {'status':'blocked','requested_satisfied':False,'errorCode':str(error).split(':')[0],'message':'I couldn’t finish searching the connected browsers. Please specify the browser/profile or window; no tab was changed.'}
   content=packet.get('content',{})
   if content.get('needs_window'):return self.ask(session,[{'browser':row,'window_id':w['window_id'],'window_title':w.get('title','')} for w in content.get('windows',[])],'window',query,args,content.get('window_count'))
   total+=content.get('match_count',0)
   candidates.extend({'browser':row,'tab':t} for t in content.get('tabs',[]))
  if not candidates:return {'status':'blocked','requested_satisfied':False,'message':'I couldn’t find that tab in the connected browsers. I haven’t opened a replacement. Give me its title or ask for a new tab.'}
  if session.get('navigation_reconfirm'):return self.ask(session,candidates,'tab',query,args,total)
  if len(candidates)==1 and total==1:return await self.activate(session,candidates[0]['browser'],candidates[0]['tab'],query,args,0)
  if query and args.get('position') is None and total==len(candidates) and len({c['browser']['connection_id'] for c in candidates})==1:
   import json
   profile=candidates[0]['browser']['browser_session_id']
   recent=[json.loads(r[0]) for r in self.engine.db.execute('SELECT data FROM navigation_recent')]
   recent.sort(key=lambda r:r.get('selected_at',0),reverse=True)
   for old in recent:
    matches=[c for c in candidates if old.get('browser_session_id')==profile and c['tab']['id']==old['tab_id'] and c['tab']['windowId']==old['window_id'] and c['tab'].get('url_key')==old['url_key']]
    if len(matches)==1:return await self.activate(session,matches[0]['browser'],matches[0]['tab'],query,args,total if len({c['tab'].get('url_key') for c in candidates})==1 else 0)
  # Prefer the exact previously-used destination for this query, in one account scope.
  if query and args.get('position') is None and total==len(candidates) and len({c['browser']['connection_id'] for c in candidates})==1:
   import json
   key=candidates[0]['browser']['browser_session_id']+'|'+ ' '.join(query.casefold().split())
   saved=self.engine.db.execute('SELECT data FROM navigation_primary WHERE key=?',(key,)).fetchone()
   if saved:
    old=json.loads(saved[0]);matches=[c for c in candidates if c['tab']['id']==old['tab_id'] and c['tab']['windowId']==old['window_id'] and c['tab'].get('url_key')==old['url_key']]
    if len(matches)==1:return await self.activate(session,matches[0]['browser'],matches[0]['tab'],query,args,total if len({c['tab'].get('url_key') for c in candidates})==1 else 0)
  # Only genuinely identical destinations in one profile are interchangeable.
  keys={(c['browser']['connection_id'],c['tab'].get('url_key')) for c in candidates}
  if total==len(candidates) and len(keys)==1 and next(iter(keys))[1]:
   candidates.sort(key=lambda c:(not c['tab'].get('active'),c['tab']['windowId'],c['tab'].get('index',0)))
   chosen=candidates[0];return await self.activate(session,chosen['browser'],chosen['tab'],query,args,total)
  if total==len(candidates):
   groups={}
   for candidate in candidates:
    key=(candidate['browser']['connection_id'],candidate['tab'].get('url_key') or 'tab:'+str(candidate['tab']['id']))
    groups.setdefault(key,[]).append(candidate)
   grouped=[]
   for group in groups.values():
    group.sort(key=lambda c:(not c['tab'].get('active'),c['tab']['windowId'],c['tab'].get('index',0)))
    grouped.append({**group[0],'duplicate_count':len(group) if len(group)>1 else 0})
   return self.ask(session,grouped,'tab',query,args,len(grouped))
  return self.ask(session,candidates,'tab',query,args,total)
 async def activate(self,session,row,tab,query,args,duplicates):
  import json
  spec={'query':'','tab_id':tab['id']}
  packet=await self.adapter(row).run('discover','',json.dumps(spec));current=packet.get('content',{}).get('tabs',[])
  if len(current)!=1 or current[0].get('url_key')!=tab.get('url_key') or current[0]['windowId']!=tab['windowId']:
   raise ValueError('INVALID_TARGET: That navigation choice changed. Search again; no selection occurred.')
  tab=current[0]
  if args.get('position') is not None:
   pos=args['position'];expected=tab['window_tab_count']-1 if pos=='last' else int(pos)-1
   if tab['index']!=expected:raise ValueError('DISCOVERY_CHANGED: Tab positions changed. Search again before selecting.')
  self.registry.choose(row['connection_id']);session['navigation_connection']=row['connection_id']
  positional={'expected_index':tab['index'],'expected_window_count':tab['window_tab_count']} if args.get('position') is not None else {}
  result=None
  for attempt in range(2):
   try:
    result=await self.adapter(row,[tab]).run('select',str(tab['id']),json.dumps(positional))
    if result.get('content',{}).get('window_focused') is not True and attempt==0:
     await asyncio.sleep(.15);continue
    break
   except ValueError as error:
    if attempt or not str(error).startswith('VERIFICATION_FAILED:'):raise
    # Activation is idempotent, unlike creation. Retry only the same identity.
    await asyncio.sleep(.15)
  self.engine.diagnostics.add('navigation.selection',connection_id=row['connection_id'],tab_id=tab['id'],window_id=tab['windowId'],duplicate_count=duplicates,tab_active=result.get('content',{}).get('tab_selected'),window_focused=result.get('content',{}).get('window_focused'))
  session.pop('navigation_choices',None)
  report=self.report(result,row,duplicates=duplicates);report['selected_tab']=tab
  if report['requested_satisfied']:
   remember_navigation(self.engine.db,row['browser_session_id'],tab)
  if report['requested_satisfied'] and query and tab.get('url_key'):
   import json
   key=row['browser_session_id']+'|'+' '.join(query.casefold().split())
   with self.engine.db:self.engine.db.execute('INSERT OR REPLACE INTO navigation_primary VALUES(?,?)',(key,json.dumps({'tab_id':tab['id'],'window_id':tab['windowId'],'url_key':tab['url_key']})))
  return report
 @staticmethod
 def report(result,row,duplicates=0,created=False):
  content=result.get('content',{});active=result.get('verified') is True and content.get('tab_selected') is True;focused=content.get('window_focused') is True
  satisfied=active and focused
  message=('I opened a new tab.' if created else 'I selected the requested tab.') if satisfied else 'The tab was selected, but I couldn’t confirm its window came to the front.' if active else 'I couldn’t verify the requested tab selection.'
  if satisfied and duplicates:message='There were '+str(duplicates)+' identical matching tabs; I selected one in '+row['profile_label']+'.'
  return {**result,'status':'completed' if satisfied else 'partial','verified':satisfied,'requested_satisfied':satisfied,'message':message,'connection_id':row['connection_id'],'browser_session_id':row['browser_session_id'],'evidence':{'verified_at':time.time(),'tab_id':result.get('tab_id'),'window_id':result.get('window_id'),'tab_active':active,'window_focused':focused},'reconciliation':'not_required' if not created else 'not_required' if satisfied else 'required'}


def remember_navigation(db,profile,tab):
 import json
 if not profile or not tab.get('url_key'):return
 db.execute('CREATE TABLE IF NOT EXISTS navigation_recent(key TEXT PRIMARY KEY,data TEXT NOT NULL)')
 with db:
  db.execute('INSERT OR REPLACE INTO navigation_recent VALUES(?,?)',(profile+'|'+str(tab['id']),json.dumps({'browser_session_id':profile,'tab_id':tab['id'],'window_id':tab['windowId'],'url_key':tab['url_key'],'selected_at':time.time()})))
  # A bounded preference index, not a copy of page contents.
  rows=list(db.execute('SELECT key FROM navigation_recent ORDER BY rowid DESC LIMIT -1 OFFSET 200'))
  db.executemany('DELETE FROM navigation_recent WHERE key=?',rows)
