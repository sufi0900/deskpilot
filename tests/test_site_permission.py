import pytest
from agent.core import Engine
from agent.live_tools import LiveTools

@pytest.mark.asyncio
async def test_site_consent_new_owner_turn_exact_origin_and_no_task_completion(tmp_path,monkeypatch):
 e=Engine(tmp_path);live=LiveTools(e);id=live.start(intent_gate=True)['id'];state={'available':True,'control':True,'connection_id':'c','browser_session_id':'s','profile_label':'Work','tabs':[{'id':11,'windowId':2,'url':'https://example.com/path','capabilities':{'reading':True,'interaction':False,'permission_protocol':1}}]}
 monkeypatch.setattr(e.tools,'browser_tabs',lambda:state);calls=[]
 async def run(kind,target,text):
  import json
  spec=json.loads(text);calls.append((kind,target,spec));return {'verified':True,'content':{'origin':spec['origin'],'interaction':True}}
 monkeypatch.setattr(e.tools.chrome,'run',run)
 try:
  live.input(id,'Write hi on this website');await live.tool(id,'decision','classify_owner_turn',{'kind':'action','source_excerpt':'Write hi'})
  r=await live.tool(id,'request','request_site_interaction',{'tab_id':11});request_id=r['permission_request_id'];assert r['status']=='waiting' and not calls
  blocked=await live.tool(id,'no-extra','open_owner_folder',{'location':'documents'});assert blocked['conversation_gate'] and not calls
  with pytest.raises(ValueError,match='separate immediate'):await live.tool(id,'self-approve','confirm_site_interaction',{'request_id':request_id})
  live.input(id,'yes');await live.tool(id,'approve-decision','classify_owner_turn',{'kind':'action','source_excerpt':'yes'})
  r=await live.tool(id,'confirm','confirm_site_interaction',{'request_id':request_id});assert r['permission_only'] and 'requested_satisfied' not in r and len(calls)==1
  assert calls[0][0]=='interaction_permission' and calls[0][2]['origin']=='https://example.com'
  assert not e.db.execute('SELECT id FROM tasks').fetchall()
 finally:await live.end(id);await e.close()

@pytest.mark.asyncio
async def test_consent_rejects_target_change_and_withheld_host(tmp_path,monkeypatch):
 from agent import site_permission
 e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id'];state={'available':True,'control':True,'connection_id':'c','browser_session_id':'s','tabs':[{'id':11,'windowId':2,'url':'https://example.com/path','capabilities':{'reading':False}}]};monkeypatch.setattr(e.tools,'browser_tabs',lambda:state)
 try:
  live.input(id,'Write hi');assert site_permission.request(live,live.active,11)['errorCode']=='HOST_PERMISSION_REQUIRED'
  state['tabs'][0]['capabilities'].update(reading=True,permission_protocol=1);r=site_permission.request(live,live.active,11)
  live.input(id,'yes');state['tabs'][0]['url']='https://other.example/'
  with pytest.raises(ValueError,match='target|changed'):await site_permission.confirm(live,live.active,r['permission_request_id'])
 finally:await live.end(id);await e.close()


def test_permission_and_turn_codes_keep_their_original_cause():
 from agent.error_codes import error_code
 for code in ('BROWSER_CONTROL_REQUIRED','HOST_PERMISSION_REQUIRED','PERMISSION_REQUIRED','BROWSER_DISCONNECTED','TURN_INTENT_REQUIRED','TURN_NOT_ACTION','TURN_DECISION_CONFLICT'):
  assert error_code(code+': bounded message')==code

@pytest.mark.asyncio
async def test_semantic_site_consent_binds_current_response_and_supports_clarification(tmp_path,monkeypatch):
 from agent import site_permission
 e=Engine(tmp_path);live=LiveTools(e);sid=live.start()['id'];state={'available':True,'control':True,'connection_id':'c','browser_session_id':'s','tabs':[{'id':11,'windowId':2,'url':'https://example.com/','capabilities':{'reading':True,'permission_protocol':1}}]};monkeypatch.setattr(e.tools,'browser_tabs',lambda:state);calls=[]
 async def run(*args):calls.append(args);return {'verified':True,'content':{'origin':'https://example.com','interaction':True}}
 monkeypatch.setattr(e.tools.chrome,'run',run)
 try:
  live.input(sid,'Fill the search field');r=site_permission.request(live,live.active,11);rid=r['permission_request_id'];assert 'yes or no' not in r['question']
  live.input(sid,'What does that allow?');context=site_permission.approval_context(live,sid)
  site_permission.record_decision(live,sid,{'request_id':rid,'revision':context['revision'],'intent':'unclear'})
  r=await site_permission.confirm(live,live.active,rid);assert r['status']=='waiting' and not calls
  live.input(sid,'Please enable that access so we can carry on');context=site_permission.approval_context(live,sid)
  with pytest.raises(ValueError):site_permission.record_decision(live,sid,{'request_id':rid,'revision':context['revision']-1,'intent':'approve'})
  site_permission.record_decision(live,sid,{'request_id':rid,'revision':context['revision'],'intent':'approve'})
  r=await site_permission.confirm(live,live.active,rid);assert r['permission_only'] and len(calls)==1
 finally:await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_permission_protocol_preflight_prevents_false_question_and_wrong_page_reload(tmp_path,monkeypatch):
 from agent import site_permission
 e=Engine(tmp_path);live=LiveTools(e);sid=live.start(intent_gate=True)['id'];cap={'reading':True,'adapter_version':'0.33.3'};state={'available':True,'control':True,'connection_id':'c','browser_session_id':'s','tabs':[{'id':11,'windowId':2,'url':'https://example.com/','capabilities':cap}]};monkeypatch.setattr(e.tools,'browser_tabs',lambda:state)
 try:
  live.input(sid,'Type the search');await live.tool(sid,'a','classify_owner_turn',{'kind':'action','source_excerpt':'Type the search'})
  r=await live.tool(sid,'b','request_site_interaction',{'tab_id':11});assert r['errorCode']=='ADAPTER_UPDATE_REQUIRED' and not r.get('question') and not live.active.get('site_consent')
  r=await live.tool(sid,'c','reload_browser_tab',{'tab_id':11});assert r['errorCode']=='ADAPTER_UPDATE_REQUIRED' and 'Reloading the website' in r['message']
  assert site_permission.compatibility_blocker(live,live.active,'reload_browser_tab',{'tab_id':12}) is None
  cap['permission_protocol']=1;assert site_permission.compatibility_blocker(live,live.active,'reload_browser_tab',{'tab_id':11}) is None
 finally:await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_offline_consent_common_agreement_and_negative_qualification(tmp_path,monkeypatch):
 from agent import site_permission
 e=Engine(tmp_path);live=LiveTools(e);sid=live.start()['id'];state={'available':True,'control':True,'connection_id':'c','browser_session_id':'s','tabs':[{'id':11,'windowId':2,'url':'https://example.com/','capabilities':{'reading':True,'permission_protocol':1}}]};monkeypatch.setattr(e.tools,'browser_tabs',lambda:state);calls=[]
 async def run(*args):calls.append(args);return {'verified':True,'content':{'origin':'https://example.com','interaction':True}}
 monkeypatch.setattr(e.tools.chrome,'run',run)
 try:
  live.input(sid,'Type the search');r=site_permission.request(live,live.active,11);rid=r['permission_request_id']
  live.input(sid,'yes but not for this website');r=await site_permission.confirm(live,live.active,rid);assert r['status']=='waiting' and not calls
  live.input(sid,'haan ji kar do');r=await site_permission.confirm(live,live.active,rid);assert len(calls)==1 and r['permission_only']
 finally:await live.end(sid);await e.close()
