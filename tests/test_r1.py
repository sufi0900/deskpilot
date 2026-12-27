import copy
import pytest
from agent.core import Engine
from agent.live_tools import LiveTools
from agent.browser_workflow import BrowserWorkflow
from agent.execution_contract import execution_outcome

class Adapter:
 def __init__(self):self.session='profile-one';self.doc='doc-one';self.rows=[];self.clicks=0;self.fail_ack=False;self.fail_read=False
 async def close(self):pass
 def session_identity(self):return self.session
 async def inspect_forms(self,tab):
  if self.fail_read:raise ValueError('TIMEOUT: no inspection')
  return {'content':{'frames':[{'frame_id':0,'chrome_document_id':self.doc,'document_token':self.doc,'forms':copy.deepcopy(self.rows)}]}}
 async def dialog_action(self,tab,action,target,label=''):
  self.clicks+=1
  if action=='create':self.rows.append({'id':'form-'+str(self.clicks),'title':'New message','fields':[]})
  else:self.rows=[f for f in self.rows if f['id']!=target['form_id']]
  if self.fail_ack:raise ValueError('TIMEOUT: acknowledgement lost')
 async def read_route_form(self,tab,form_id,frame,doc):return copy.deepcopy(next(f for f in self.rows if f['id']==form_id))

@pytest.mark.asyncio
async def test_creation_lost_ack_reconciles_across_restart_without_duplicate(tmp_path):
 e=Engine(tmp_path);adapter=Adapter();adapter.fail_ack=True;e.tools.chrome=adapter;w=BrowserWorkflow(e)
 s={'id':'s','turn':1};r=await w.lifecycle(s,'personal_extension',1,'create','Compose');assert r['requested_satisfied'] and adapter.clicks==1
 # A new owner retry and even a rebuilt workflow retain the completed identity evidence.
 w=BrowserWorkflow(e);r=await w.lifecycle({'id':'s','turn':2},'personal_extension',1,'create','Compose');assert r['requested_satisfied'] and adapter.clicks==1
 r=await w.lifecycle({'id':'s','turn':3},'personal_extension',1,'create','Compose',new_operation=True);assert r['requested_satisfied'] and adapter.clicks==2
 await e.close()

@pytest.mark.asyncio
async def test_unknown_discovery_never_creates_and_session_change_never_replays(tmp_path):
 e=Engine(tmp_path);a=Adapter();e.tools.chrome=a;w=BrowserWorkflow(e);a.fail_read=True
 with pytest.raises(ValueError):await w.lifecycle({'id':'s','turn':1},'personal_extension',1,'create','Compose')
 assert a.clicks==0;a.fail_read=False;r=await w.lifecycle({'id':'s','turn':2},'personal_extension',1,'create','Compose')
 a.session='another-profile';r=await w.lifecycle({'id':'s','turn':3},'personal_extension',1,'reconcile',operation_id=r['operation_id']);assert not r['requested_satisfied'] and a.clicks==1
 await e.close()

@pytest.mark.asyncio
async def test_close_exact_dialog_and_preserve_other_identity(tmp_path):
 e=Engine(tmp_path);a=Adapter();a.rows=[{'id':'a','title':'New message','fields':[]},{'id':'b','title':'New message','fields':[]}];e.tools.chrome=a;w=BrowserWorkflow(e)
 with pytest.raises(ValueError):await w.lifecycle({'id':'s','turn':1},'personal_extension',1,'close',form_id='guessed')
 assert a.clicks==0
 r=await w.lifecycle({'id':'s','turn':2},'personal_extension',1,'close',form_id='a');assert r['requested_satisfied'] and [f['id'] for f in a.rows]==['b'];await e.close()

@pytest.mark.asyncio
async def test_uncertain_append_readback_is_not_replayed(tmp_path):
 e=Engine(tmp_path);a=Adapter();a.rows=[{'id':'f','title':'Note','fields':[{'id':'body-id','semantic':'body','value':'Original'}]}];e.tools.control=a;w=BrowserWorkflow(e)
 args={'tab_id':'t','form_id':'f','document_id':'doc-one','frame_id':0,'fields':[{'field':'body','text':' plus','mode':'append'}]};calls=0
 async def write(before):
  nonlocal calls
  calls+=1;a.rows[0]['fields'][0]['value']+=' plus';raise ValueError('TIMEOUT: lost acknowledgement')
 with pytest.raises(ValueError):await w.revision({'id':'s','turn':1},'playwright',args,{'target_context':'f'},write)
 r=await w.revision({'id':'s','turn':2},'playwright',args,{'target_context':'f'},write);assert r['requested_satisfied'] and calls==1
 assert a.rows[0]['fields'][0]['value']=='Original plus';await e.close()

@pytest.mark.asyncio
async def test_wrong_form_scope_prevents_dispatch(tmp_path):
 e=Engine(tmp_path);a=Adapter();a.rows=[{'id':'f','title':'Draft A','fields':[]}];e.tools.control=a;w=BrowserWorkflow(e);called=False
 async def write(before):
  nonlocal called
  called=True
 with pytest.raises(ValueError,match='INTENT_TARGET_CONFLICT'):await w.revision({'id':'s','turn':1},'playwright',{'tab_id':'t','form_id':'f','frame_id':0,'document_id':'doc-one','fields':[{'field':'subject','text':'New'}]},{'target_context':'Draft B'},write)
 assert not called;await e.close()

@pytest.mark.asyncio
async def test_new_route_discovery_and_session_binding(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);a=Adapter();e.tools.chrome=a;e.tools.browser_tabs=lambda:{'available':True,'control':True,'tabs':[{'id':1,'title':'Account work Gmail','url':'https://mail.google.com/mail/u/1','windowId':2,'active':True}]}
 sid=live.start(direct=True,structured=True)['id'];live.input(sid,'Open a compose in work')
 observed=await live.tool(sid,'read','inspect_browser_targets',{'route':'personal_extension','query':'work'});assert observed['candidate_count']==1 and observed['browser_session_id']=='profile-one'
 await live.tool(sid,'intent','record_task_intent',{'transition':'new','goal':'Open compose','operations':[{'target':'compose','operation':'create'}]})
 with pytest.raises(ValueError,match='profile/session'):await live.tool(sid,'wrong','manage_browser_dialog',{'route':'personal_extension','browser_session_id':'other','tab_id':'1','action':'create','label':'Compose'})
 r=await live.tool(sid,'create','manage_browser_dialog',{'route':'personal_extension','browser_session_id':'profile-one','tab_id':'1','action':'create','label':'Compose'});assert r['requested_satisfied'] and a.clicks==1
 await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_visual_interference_and_permission_revocation_prevent_input(tmp_path):
 from agent.browser_control import BrowserControl
 import time
 class Node:
  async def bounding_box(self):return {'x':0,'y':0,'width':10,'height':10}
  async def evaluate(self,script):return {'label':'Note','type':'text','private':False,'editable':True}
  async def is_visible(self):return True
  async def is_enabled(self):return True
 class Page:
  url='https://example.com/note'
  def is_closed(self):return False
  async def evaluate(self,script):return {'id':'document','epoch':2}
 control=BrowserControl(tmp_path);page=Page();node=Node();info=await node.evaluate('')
 def snapshot(epoch):return {'id':'snapshot','at':time.monotonic(),'page':page,'url':page.url,'state':{'id':'document','epoch':epoch},'nodes':{'control':{'node':node,'info':info,'box':{'x':0,'y':0,'width':10,'height':10}}}}
 control.visual=snapshot(1)
 with pytest.raises(ValueError,match='USER_INTERFERENCE'):await control.vision_act('snapshot','control','click')
 assert control.visual is None
 control.visual=snapshot(2)
 with pytest.raises(ValueError,match='PERMISSION_REQUIRED'):await control.vision_act('snapshot','control','fill','hello')

@pytest.mark.asyncio
async def test_chrome_profile_command_and_ambiguous_new_window(tmp_path,monkeypatch):
 from agent.chrome_control import ChromeControl
 import agent.tools
 async def public(url,**kw):return url
 monkeypatch.setattr(agent.tools,'public_url',public)
 state={'available':True,'control':True,'browser_session_id':'profile','tabs':[{'id':1,'windowId':2,'active':True},{'id':3,'windowId':4,'active':True}]}
 c=ChromeControl(tmp_path,lambda:state)
 with pytest.raises(ValueError,match='TAB_TARGET_AMBIGUOUS'):await c.run('open','https://example.com')
 assert not (tmp_path/'chrome-command.json').exists()


def test_profile_snapshot_validation():
 from agent.tab_host import snapshot
 assert snapshot({'tabs':[],'browser_session_id':'12345678-1234-1234-1234-123456789abc'})['browser_session_id']
 with pytest.raises(ValueError):snapshot({'tabs':[],'browser_session_id':'untrusted'})

@pytest.mark.asyncio
async def test_live_scoped_revision_uses_intent_and_persistent_gate(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);a=Adapter();a.rows=[{'id':'f','title':'Draft B','fields':[{'id':'subject-id','semantic':'subject','value':'Original'},{'id':'body-id','semantic':'body','value':'Preserve'}]}];e.tools.control=a;writes=0
 async def revise(tab,form,frame,doc,fields,expected_form=None):
  nonlocal writes
  writes+=1
  for op in fields:
   field=next(f for f in a.rows[0]['fields'] if f['semantic']==op['field']);field['value']=field['value']+op['text'] if op.get('mode')=='append' else op['text']
  return {**execution_outcome({'verified':True}),'content':{'form':copy.deepcopy(a.rows[0])}}
 a.revise_form=revise
 sid=live.start(direct=True,structured=True)['id'];live.input(sid,'In Draft B, set subject to Revised and leave body unchanged')
 await live.tool(sid,'intent','record_task_intent',{'transition':'new','goal':'Revise subject','target_context':'f','operations':[{'target':'subject','operation':'replace','value':'Revised'}]})
 args={'route':'playwright','browser_session_id':'profile-one','tab_id':'tab','form_id':'f','frame_id':0,'document_id':'doc-one','fields':[{'field':'subject','text':'Revised'}]}
 result=await live.tool(sid,'write','revise_browser_route_form',args);assert result['requested_satisfied'];assert live.foundation.current()['status']=='completed'
 result=await live.tool(sid,'retry','revise_browser_route_form',args);assert result['requested_satisfied'] and writes==1;assert a.rows[0]['fields'][1]['value']=='Preserve'
 await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_uncertain_write_cannot_switch_route_for_same_goal(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);a=Adapter();a.session='independent';e.tools.control=a
 sid=live.start(direct=True,structured=True)['id'];live.input(sid,'Continue the held browser edit')
 r=await live.tool(sid,'intent','record_task_intent',{'transition':'new','goal':'Edit note','operations':[{'target':'subject','operation':'replace','value':'New'}]})
 live.browser_workflow.save({'id':'uncertain','action':'revision','route':'personal_extension','browser_session_id':'personal','owner_goal_id':r['goal']['id'],'state':'uncertain'})
 with pytest.raises(ValueError,match='RECONCILIATION_REQUIRED'):await live.tool(sid,'switch','act_browser_vision',{'route':'playwright','browser_session_id':'independent','snapshot_id':'snapshot','control_ref':'control','action':'click'})
 await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_append_completion_uses_executor_verified_operations_only(tmp_path):
 e=Engine(tmp_path);f=LiveTools(e).foundation;f.capture('s',1,'Append plus')
 f.record('s',1,{'transition':'new','goal':'Append plus','target_context':'f','operations':[{'target':'body','operation':'append','value':' plus'}]})
 result={'requested_satisfied':True,'content':{'form':{'fields':[{'semantic':'body','value':'Original plus'}]}}}
 f.verify_fields(result,[{'field':'body'}],'f');assert f.current()['status']=='pending'
 f.verify_fields({**result,'verified_operations':[{'field':'body','mode':'append','text':' plus'}]},[{'field':'body'}],'f');assert f.current()['status']=='completed';await e.close()

@pytest.mark.asyncio
async def test_missing_creation_label_is_discovered_once_and_reconciled(tmp_path):
 e=Engine(tmp_path);a=Adapter();original=a.inspect_forms
 async def inspect(tab):
  packet=await original(tab);packet['content']['frames'][0]['creation_controls']=[{'label':'Compose'}];return packet
 a.inspect_forms=inspect;e.tools.chrome=a;w=BrowserWorkflow(e)
 r=await w.lifecycle({'id':'s','turn':1},'personal_extension',1,'create')
 assert r['requested_satisfied'] and a.clicks==1
 r=await w.lifecycle({'id':'s','turn':2},'personal_extension',1,'create')
 assert r['requested_satisfied'] and a.clicks==1
 await e.close()

@pytest.mark.asyncio
async def test_ambiguous_creation_label_never_dispatches(tmp_path):
 e=Engine(tmp_path);a=Adapter();original=a.inspect_forms
 async def inspect(tab):
  packet=await original(tab);packet['content']['frames'][0]['creation_controls']=[{'label':'Compose'},{'label':'Compose'}];return packet
 a.inspect_forms=inspect;e.tools.chrome=a;w=BrowserWorkflow(e)
 with pytest.raises(ValueError,match='unique observed'):await w.lifecycle({'id':'s','turn':1},'personal_extension',1,'create')
 assert a.clicks==0
 await e.close()
