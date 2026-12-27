import json,time
import pytest,httpx
from agent.chatgpt_provider import ChatGPTProvider,protect
class Tools:
 def start(self,**kw):return {'id':'a'*24}
 def input(self,*a):pass
 def observations(self):return {}
 async def tool(self,*a):return {'task':{'status':'completed'}}
 async def end(self,*a):return {'ended':True}

def test_status_never_exposes_tokens(tmp_path):
 p=ChatGPTProvider(tmp_path,Tools());p.record={'tokens':{'access_token':'secret','refresh_token':'secret2'},'account':'owner'}
 assert 'secret' not in json.dumps(p.status())

@pytest.mark.asyncio
async def test_incomplete_stream_never_executes_tools(tmp_path,monkeypatch):
 p=ChatGPTProvider(tmp_path,Tools());p.record={'tokens':{'access_token':'secret'},'expires':time.time()+3600};p.session={'id':'a'*24,'model':'m','messages':[],'busy':False}
 def handler(request):
  body=json.loads(request.content);assert body['store'] is False and body['stream'] is True
  return httpx.Response(200,text='data: '+json.dumps({'type':'response.incomplete'})+'\n\n')
 original=httpx.AsyncClient
 monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),**kw))
 with pytest.raises(ValueError,match='failed'):await p.turn('a'*24,'Create folder')
 assert not p.session['busy']

@pytest.mark.asyncio
async def test_completed_reply(tmp_path,monkeypatch):
 p=ChatGPTProvider(tmp_path,Tools());p.record={'tokens':{'access_token':'secret'},'expires':time.time()+3600};p.session={'id':'a'*24,'model':'m','messages':[],'busy':False}
 event={'type':'response.completed','response':{'status':'completed','output':[{'type':'message','role':'assistant','content':[{'type':'output_text','text':'Hello'}]}]}}
 original=httpx.AsyncClient
 monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(lambda r:httpx.Response(200,text='data: '+json.dumps(event)+'\n\n')),**kw))
 assert (await p.turn('a'*24,'hi'))['reply']=='Hello'

@pytest.mark.asyncio
async def test_function_result_goes_back_to_model(tmp_path,monkeypatch):
 tools=Tools();seen=[]
 async def tool(*args):seen.append(args);return {'task':{'status':'completed','id':'t'}}
 tools.tool=tool
 p=ChatGPTProvider(tmp_path,tools);p.record={'tokens':{'access_token':'secret'},'expires':time.time()+3600};p.session={'id':'a'*24,'model':'m','messages':[],'busy':False}
 def handler(r):
  body=json.loads(r.content)
  if not seen:output=[{'type':'function_call','call_id':'c1','name':'propose_plan','arguments':json.dumps({'summary':'Create','steps':[{'tool':'folder.create','target':'Unique'}]})}]
  else:
   assert any(x.get('type')=='function_call_output' and 'completed' in x['output'] for x in body['input'])
   output=[{'type':'message','role':'assistant','content':[{'type':'output_text','text':'Verified.'}]}]
  return httpx.Response(200,text='data: '+json.dumps({'type':'response.completed','response':{'status':'completed','output':output}})+'\n\n')
 original=httpx.AsyncClient
 monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),**kw))
 r=await p.turn('a'*24,'Create Unique')
 assert r['task']['status']=='completed' and r['reply']=='Verified.' and len(seen)==1

@pytest.mark.asyncio
async def test_refresh_persists_rotated_token(tmp_path,monkeypatch):
 p=ChatGPTProvider(tmp_path,Tools());p.record={'client':'issued','tokens':{'access_token':'old','refresh_token':'r1'},'expires':0};saved=[];p.save=lambda:saved.append(p.record.copy())
 def handler(r):
  assert b'client_id=issued' in r.content and b'grant_type=refresh_token' in r.content
  return httpx.Response(200,json={'access_token':'new','refresh_token':'r2','expires_in':3600})
 original=httpx.AsyncClient
 monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),**kw))
 assert await p.access()=='new'
 assert saved and p.record['tokens']['refresh_token']=='r2'

@pytest.mark.asyncio
async def test_end_cancels_inference_before_tool_action(tmp_path):
 import asyncio
 p=ChatGPTProvider(tmp_path,Tools());started=asyncio.Event()
 async def pending():started.set();await asyncio.Event().wait()
 worker=asyncio.create_task(pending());await started.wait()
 p.session={'id':'a'*24,'worker':worker}
 assert (await p.end('a'*24))['ended']
 assert worker.cancelled() and p.session is None

@pytest.mark.asyncio
async def test_text_stream_survives_empty_completed_output(tmp_path,monkeypatch):
 p=ChatGPTProvider(tmp_path,Tools());p.record={'tokens':{'access_token':'secret'},'expires':time.time()+3600};p.session={'id':'a'*24,'model':'m','messages':[],'busy':False}
 events=[{'type':'response.output_text.delta','delta':'Hello there.'},{'type':'response.completed','response':{'status':'completed','output':[]}}]
 original=httpx.AsyncClient
 monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(lambda r:httpx.Response(200,text=''.join('data: '+json.dumps(e)+'\n\n' for e in events))),**kw))
 assert (await p.turn('a'*24,'hi'))['reply']=='Hello there.'

@pytest.mark.asyncio
@pytest.mark.parametrize('research',[True,False])
async def test_search_routing_citations_and_actual_model(tmp_path,monkeypatch,research):
 p=ChatGPTProvider(tmp_path,Tools());p.record={'tokens':{'access_token':'secret'},'expires':time.time()+3600};p.session={'id':'a'*24,'model':'requested','messages':[],'busy':False,'research':research}
 def handler(r):
  body=json.loads(r.content)
  assert any(t['type']=='web_search' for t in body['tools']) is research
  output=[{'type':'message','role':'assistant','content':[{'type':'output_text','text':'Current fact [1]','annotations':[{'type':'url_citation','url':'https://example.org','title':'Source','start_index':13,'end_index':16}]}]}]
  if research:output.insert(0,{'type':'web_search_call','status':'completed'})
  return httpx.Response(200,text='data: '+json.dumps({'type':'response.completed','response':{'model':'actual-server-model','status':'completed','output':output}})+'\n\n')
 original=httpx.AsyncClient
 monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),**kw))
 result=await p.turn('a'*24,'Check current facts')
 assert result['requested_model']=='requested' and result['response_model']=='actual-server-model'
 assert result['web_search_calls']==int(research) and result['citations'][0]['url']=='https://example.org'
 assert result['elapsed_seconds']>=0
