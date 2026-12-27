import asyncio
import pytest
from agent.browser_wait import wait_for_observation,normalize_url_value
@pytest.mark.asyncio
async def test_wait_observes_loading_and_delayed_result_without_write():
 calls=[]
 async def read():
  calls.append('read');return {'content':{'text':'Results Volume 1200' if len(calls)>2 else 'Loading','ready_state':'complete','loading':len(calls)==1}}
 result=await wait_for_observation(read,expected_text='Volume',timeout_seconds=1,interval=.001)
 assert result['condition_met'];assert calls==['read']*3
@pytest.mark.asyncio
async def test_wait_deadline_cancellation_permission_and_no_false_success():
 async def loading():return {'content':{'text':'Search form','loading':True}}
 result=await wait_for_observation(loading,expected_text='Results',timeout_seconds=1,interval=.1)
 assert not result['condition_met'];assert result['errorCode']=='RESULT_WAIT_TIMEOUT'
 async def denied():raise ValueError('PERMISSION_REQUIRED: missing')
 with pytest.raises(ValueError,match='PERMISSION_REQUIRED'):await wait_for_observation(denied,timeout_seconds=1)
 task=asyncio.create_task(wait_for_observation(loading,timeout_seconds=10));await asyncio.sleep(.01);task.cancel()
 with pytest.raises(asyncio.CancelledError):await task

def test_url_is_literal_not_markdown_and_no_host_guess():
 assert normalize_url_value('[https://doitwithai.tools/](https://doitwithai.tools/)')=='https://doitwithai.tools/'
 assert normalize_url_value('doitwithai.tools/path?q=a')=='https://doitwithai.tools/path?q=a'
 for x in ['enter this website please','https://user:password@example.com','javascript:alert(1)']:
  with pytest.raises(ValueError):normalize_url_value(x)
@pytest.mark.asyncio
async def test_public_field_tool_requires_intent_and_normalizes_url(tmp_path):
 from agent.core import Engine
 from agent.live_tools import LiveTools
 e=Engine(tmp_path);live=LiveTools(e);sid=live.start(structured=True)['id'];live.input(sid,'Enter https://doitwithai.tools/ into Website')
 args={'tab_id':1,'label':'Website','text':'[site](https://doitwithai.tools/)','value_kind':'url'}
 blocked=await live.tool(sid,'one','fill_browser_field',args);assert blocked['errorCode']=='INTENT_REQUIRED'
 await live.tool(sid,'intent','record_task_intent',{'transition':'new','goal':'Enter the provided website address','operations':[{'target':'Website','operation':'replace','value':'https://doitwithai.tools/'}]})
 writes=[]
 class Adapter:
  async def read_editor(self,tab,label):return {'editor_snapshot':'fresh'}
  async def edit_editor(self,tab,snapshot,text,validate_url=False):
   assert validate_url
   writes.append((tab,snapshot,text));return {'verified':True,'content':{'text':text}}
 e.tools.chrome=Adapter()
 result=await live.tool(sid,'two','fill_browser_field',args);assert result['requested_satisfied'];assert writes==[(1,'fresh','https://doitwithai.tools/')]
 await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_visible_challenge_stops_polling_but_actual_result_can_be_observed():
 calls=[]
 async def read():
  calls.append('read');return {'content':{'text':'Verify you are human','human_verification':{'present':True}}}
 result=await wait_for_observation(read,expected_text='Volume',timeout_seconds=10)
 assert result['errorCode']=='HUMAN_VERIFICATION_REQUIRED' and result['status']=='waiting' and len(calls)==1
 async def result_visible():return {'content':{'text':'Volume 100','human_verification':{'present':True}}}
 assert (await wait_for_observation(result_visible,expected_text='Volume',timeout_seconds=1))['condition_met']

@pytest.mark.asyncio
async def test_challenge_handoff_prevents_more_tools_until_next_owner_turn(tmp_path):
 from agent.core import Engine
 from agent.live_tools import LiveTools
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];l.input(sid,'Check traffic')
 calls=[]
 async def read(*args):calls.append(args);return {'content':{'text':'Verify you are human','human_verification':{'present':True}}}
 e.tools.chrome.run=read
 r=await l.tool(sid,'wait','wait_browser_result',{'tab_id':1,'expected_text':'Traffic','timeout_seconds':10})
 assert r['errorCode']=='HUMAN_VERIFICATION_REQUIRED'
 r=await l.tool(sid,'extra','report_browser_result',{'tab_id':1,'excerpts':['Traffic 100']})
 assert r['errorCode']=='HUMAN_VERIFICATION_REQUIRED' and len(calls)==1
 l.input(sid,'I completed it, continue')
 async def result(*args):return {'content':{'text':'Traffic 100'}}
 e.tools.chrome.run=result
 r=await l.tool(sid,'report','report_browser_result',{'tab_id':1,'excerpts':['Traffic 100']})
 assert r['result_observed']
 await l.end(sid);await e.close()
