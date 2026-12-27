import asyncio,copy,json,time
import pytest
from agent.core import Engine
from agent.browser_navigation import BrowserNavigation
from agent.browser_registry import BrowserRegistry
from agent.chrome_control import atomic_write,ChromeControl
P1='11111111-1111-1111-1111-111111111111';P2='22222222-2222-2222-2222-222222222222';C1='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';C2='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
def row(root,cid=C1,profile=P1,label='Work',count=1):
 r={'connection_id':cid,'browser_session_id':profile,'browser_name':'Chrome','profile_label':label,'updated':time.time(),'connected_at':time.time(),'control':True,'tabs':[],'inventory_total':count,'inventory_truncated':False}
 atomic_write(root/'browser-connections'/cid/'snapshot.json',r);return r
def tab(id=1,url='https://mail.google.com/mail/u/0/',key='a'*64):return {'id':id,'windowId':2,'title':'Gmail','url':url,'url_key':key,'index':id-1,'window_tab_count':1300,'active':False}
class Nav(BrowserNavigation):
 def __init__(self,e,candidates):super().__init__(e);self.candidates=candidates;self.events=[];self.focused=True;self.fail_once=False
 def adapter(self,row,tabs=None):
  parent=self
  class Adapter:
   async def run(self,kind,target,text=''):
    spec=json.loads(text or '{}');parent.events.append((row['connection_id'],kind,target))
    if kind=='discover':
     data=copy.deepcopy(parent.candidates[row['connection_id']]);data=[t for t in data if spec.get('tab_id',t['id'])==t['id']]
     if spec.get('query'):data=[t for t in data if spec['query'].lower() in (t['title']+' '+t['url']).lower()]
     if spec.get('position'):data=[t for t in data if t['index']==(t['window_tab_count']-1 if spec['position']=='last' else int(spec['position'])-1)]
     return {'content':{'tabs':data[:12],'match_count':len(data)}}
    if kind=='select':
     if parent.fail_once:parent.fail_once=False;raise ValueError('VERIFICATION_FAILED: transient')
     return {'verified':True,'tab_id':int(target),'window_id':2,'content':{'tab_selected':True,'window_focused':parent.focused}}
    if kind=='open':return {'verified':True,'tab_id':3000,'window_id':2,'content':{'tab_created':True,'tab_selected':True,'window_focused':parent.focused}}
  return Adapter()
@pytest.mark.asyncio
async def test_accounts_choice_b_retained_and_exact_duplicate_selection(tmp_path):
 e=Engine(tmp_path);row(tmp_path,label='A Work');row(tmp_path,C2,P2,'B Personal');n=Nav(e,{C1:[tab()],C2:[tab(1,key='b'*64),tab(2,key='b'*64)]});s={'id':'s','turn':1}
 r=await n.run(s,{'query':'Gmail'});assert r['status']=='waiting' and not any(x[1]=='select' for x in n.events)
 s['turn']=2;r=await n.run(s,{'choice':'B'});assert r['requested_satisfied'] and r['connection_id']==C2
 assert BrowserRegistry(tmp_path).state()['connection_id']==C2
 assert n.events[-1]==(C2,'select','1') # Same numeric ID in another profile must not collide.
 s['turn']=3;r=await n.run(s,{'query':'Gmail'});assert r['requested_satisfied'] and 'identical' in r['message'];assert s['navigation_connection']==C2
 await e.close()
@pytest.mark.asyncio
async def test_non_equivalent_tabs_ask_and_changed_choice_reconfirms(tmp_path):
 e=Engine(tmp_path);row(tmp_path);n=Nav(e,{C1:[tab(),tab(2,key='b'*64)]});s={'id':'s','turn':1}
 r=await n.run(s,{'query':'Gmail'});assert r['status']=='waiting'
 n.candidates[C1][1]['url_key']='c'*64;s['turn']=2;r=await n.run(s,{'choice':'B'});assert r['status']=='waiting';assert not any(x[1]=='select' for x in n.events)
 s['turn']=3;r=await n.run(s,{'choice':'B'});assert r['requested_satisfied']
 await e.close()
@pytest.mark.asyncio
async def test_focus_partial_and_one_safe_retry(tmp_path):
 e=Engine(tmp_path);row(tmp_path);n=Nav(e,{C1:[tab()]});n.focused=False;s={'id':'s','turn':1}
 r=await n.run(s,{'query':'Gmail'});assert r['status']=='partial' and not r['verified'];assert len([x for x in n.events if x[1]=='select'])==2
 n.events=[];n.focused=True;n.fail_once=True;s['turn']=2;r=await n.run(s,{'query':'Gmail'});assert r['requested_satisfied'] and len([x for x in n.events if x[1]=='select'])==2
 await e.close()
@pytest.mark.asyncio
async def test_new_creation_once_and_no_implicit_creation(tmp_path):
 e=Engine(tmp_path);row(tmp_path);n=Nav(e,{C1:[]});s={'id':'s','turn':1}
 assert (await n.run(s,{'query':'missing'}))['status']=='blocked';assert not any(x[1]=='open' for x in n.events)
 r=await n.run(s,{'action':'open_new','url':'https://mail.google.com/'});assert r['requested_satisfied'];assert len([x for x in n.events if x[1]=='open'])==1
 await e.close()
def test_registry_separate_profiles_and_latest_connection_no_stale_fallback(tmp_path):
 first=row(tmp_path);row(tmp_path,C2,P2,'Personal');registry=BrowserRegistry(tmp_path);assert registry.state()['requires_browser_selection'];registry.choose(C1);assert registry.state()['browser_session_id']==P1
 latest=row(tmp_path,'cccccccc-cccc-cccc-cccc-cccccccccccc',P1);latest['updated']=time.time()-90;atomic_write(tmp_path/'browser-connections'/latest['connection_id']/'snapshot.json',latest)
 assert not registry.state()['available'];assert len(registry.connections())==2
@pytest.mark.asyncio
async def test_per_connection_command_and_result_files(tmp_path):
 row(tmp_path);registry=BrowserRegistry(tmp_path);state=registry.choose(C1);state['available']=True
 chrome=ChromeControl(tmp_path,lambda:state)
 async def extension():
  file=tmp_path/'browser-connections'/C1/'chrome-command.json'
  for _ in range(100):
   if file.exists():break
   await asyncio.sleep(.01)
  command=json.loads(file.read_text());assert command['connection_id']==C1
  atomic_write(file.parent/'chrome-result.json',{'id':command['id'],'ok':True,'content':{'tabs':[]}})
 task=asyncio.create_task(extension());r=await chrome.run('discover','',json.dumps({'query':'Gmail'}));await task;assert r['content']['tabs']==[];assert not (tmp_path/'chrome-command.json').exists()

@pytest.mark.asyncio
async def test_uncertain_creation_survives_restart_and_reconciles_without_replay(tmp_path):
 e=Engine(tmp_path);row(tmp_path);candidates={C1:[]};n=Nav(e,candidates);original=n.adapter
 def adapter(row,tabs=None):
  value=original(row,tabs);run=value.run
  async def lost(kind,target,text=''):
   if kind=='open':
    n.events.append((C1,'open',target));candidates[C1].append(tab(10,url='https://mail.google.com/'));raise ValueError('TIMEOUT: acknowledgement lost')
   return await run(kind,target,text)
  value.run=lost;return value
 n.adapter=adapter;s={'id':'s','turn':1};r=await n.run(s,{'action':'open_new','url':'https://mail.google.com/'})
 assert r['status']=='uncertain';operation=r['operation_id'];n2=Nav(e,candidates);s['turn']=2
 r=await n2.run(s,{'action':'open_new','url':'https://mail.google.com/'});assert r['reconciliation']=='not_required' and not any(x[1]=='open' for x in n2.events)
 r=await n2.run(s,{'action':'reconcile_open','operation_id':operation});assert r['reconciliation']=='not_required' and not any(x[1]=='open' for x in n2.events)
 await e.close()

@pytest.mark.asyncio
async def test_public_navigation_tool_captures_intent_and_retrieves_pack(tmp_path,monkeypatch):
 from agent.live_tools import LiveTools
 import agent.browser_navigation as module
 e=Engine(tmp_path);row(tmp_path);live=LiveTools(e);sid=live.start(direct=True,structured=True)['id'];live.input(sid,'Select Gmail')
 n=Nav(e,{C1:[tab()]});monkeypatch.setattr(module,'BrowserNavigation',lambda engine:n)
 result=await live.tool(sid,'nav','navigate_browser',{'query':'Gmail'})
 assert result['requested_satisfied'];assert live.foundation.current()['status']=='completed'
 assert any(r['id']=='procedure-navigation' for r in result['navigation_guidance']['records'])
 await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_window_clarification_and_expired_choice_are_retained(tmp_path):
 e=Engine(tmp_path);row(tmp_path);n=Nav(e,{C1:[tab()]});base=n.adapter
 def adapter(row,tabs=None):
  a=base(row,tabs);original=a.run
  async def run(kind,target,text=''):
   spec=json.loads(text or '{}')
   if kind=='discover' and spec.get('position') and 'window_id' not in spec:return {'content':{'needs_window':True,'windows':[{'window_id':2,'title':'Work'},{'window_id':3,'title':'Other'}],'window_count':2}}
   return await original(kind,target,text)
  a.run=run;return a
 n.adapter=adapter;s={'id':'s','turn':1};r=await n.run(s,{'position':'1'});assert 'windows' in r['question'] and 'Which one' in r['question'];assert 'window 2' not in r['question']
 s['turn']=2;r=await n.run(s,{'choice':'A'});assert r['requested_satisfied']
 n.candidates[C1]=[tab(key='c'*64),tab(2,key='b'*64)];s['turn']=3;await n.run(s,{'query':'Gmail'});s['navigation_choices']['expires']=0;s['turn']=4
 r=await n.run(s,{'choice':'B'});assert r['status']=='waiting'
 await e.close()

@pytest.mark.asyncio
async def test_disabled_profile_is_not_silently_skipped(tmp_path):
 e=Engine(tmp_path);r=row(tmp_path);r['control']=False;atomic_write(tmp_path/'browser-connections'/C1/'snapshot.json',r);row(tmp_path,C2,P2,'Personal');n=Nav(e,{C1:[tab()],C2:[tab()]});s={'id':'s','turn':1}
 r=await n.run(s,{'query':'Gmail','profile':'Work'});assert r['status']=='blocked' and 'disabled' in r['message'];assert not any(x[1]=='select' for x in n.events)
 await e.close()

@pytest.mark.asyncio
async def test_primary_tab_survives_new_controller_but_not_changed_destination(tmp_path):
 e=Engine(tmp_path);row(tmp_path);data={C1:[tab(),tab(2,key='b'*64)]};n=Nav(e,data);s={'id':'s','turn':1}
 assert (await n.run(s,{'query':'Gmail'}))['status']=='waiting'
 s['turn']=2;assert (await n.run(s,{'choice':'B'}))['requested_satisfied']
 n=Nav(e,data);s={'id':'new','turn':1}
 assert (await n.run(s,{'query':'Gmail'}))['requested_satisfied'];assert n.events[-1][-1]=='2'
 data[C1][1]['url_key']='c'*64
 assert (await n.run(s,{'query':'Gmail'}))['status']=='waiting'
 await e.close()

@pytest.mark.asyncio
async def test_recent_selection_reused_across_query_wording(tmp_path):
 e=Engine(tmp_path);row(tmp_path);n=Nav(e,{C1:[tab(),tab(2,key='b'*64)]});s={'id':'s','turn':1}
 assert (await n.run(s,{'query':'Gmail'}))['status']=='waiting'
 s['turn']=2;assert (await n.run(s,{'choice':'B'}))['requested_satisfied']
 s['turn']=3;assert (await n.run(s,{'query':'mail'}))['requested_satisfied'];assert n.events[-1][-1]=='2'
 n.candidates[C1][1]['url_key']='changed';assert (await n.run(s,{'query':'mail'}))['status']=='waiting'
 await e.close()

@pytest.mark.asyncio
async def test_verified_creation_is_not_demoted_when_loading_inspection_fails(tmp_path):
 e=Engine(tmp_path);row(tmp_path);n=Nav(e,{C1:[]});base=n.adapter
 def adapter(row,tabs=None):
  v=base(row,tabs);run=v.run
  async def loading(kind,target,text=''):
   if kind=='open':return {'verified':True,'tab_id':3000,'window_id':2,'content':{'tab_created':True,'tab_selected':True,'window_focused':True,'page_loading':True}}
   if json.loads(text or '{}').get('tab_id')==3000:raise ValueError('BROWSER_DISCONNECTED: connection was interrupted during readiness')
   return await run(kind,target,text)
  v.run=loading;return v
 n.adapter=adapter
 r=await n.run({'id':'s','turn':1},{'action':'open_new','url':'https://example.com/'})
 assert r['requested_satisfied'] and r['ready_for_next_stage'] is False and r['reconciliation']=='not_required'
 assert 'new tab opened' in r['message'] and 'acknowledgement' not in r['message']
 await e.close()
