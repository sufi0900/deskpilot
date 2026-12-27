import asyncio,copy,hashlib,json,time
from email.message import EmailMessage
from urllib.parse import parse_qs,urlsplit,urlencode
import httpx
import pytest
from agent.core import Engine
from agent.gmail_connector import GmailConnector,SCOPE
from agent import gmail_mime as mime
from agent.service_routes import ServiceRoutes
ACCOUNT='owner@example.invalid';SUB='google-test-user';AID=hashlib.sha256(SUB.encode()).hexdigest()[:24]
CONFIG={'installed':{'client_id':'fixture.apps.googleusercontent.com','client_secret':'fixture-client-secret'}}
TOKENS={'access_token':'fixture-access','refresh_token':'fixture-refresh','expires_in':3600,'scope':SCOPE}
class Store:
 available=True
 def __init__(self):self.saved=None
 def load(self):return copy.deepcopy(self.saved)
 def save(self,data):self.saved=copy.deepcopy(data)
 def clear(self):self.saved=None
class Google:
 def __init__(self):self.drafts={};self.calls=[];self.writes=0;self.lost_ack=False;self.reject=False;self.mismatch=False;self.next=1
 def handle(self,request):
  path=request.url.path;self.calls.append((request.method,path));params=dict(request.url.params)
  if path=='/token':return httpx.Response(200,json=TOKENS)
  if path=='/v1/userinfo':return httpx.Response(200,json={'sub':'wrong-user' if self.mismatch else SUB,'email':ACCOUNT,'email_verified':True})
  assert path.startswith('/gmail/v1/users/me/drafts');assert not path.endswith('/send');assert request.method!='DELETE'
  suffix=path.removeprefix('/gmail/v1/users/me/drafts')
  if request.method=='GET':
   if not suffix:
    found=[]
    for id,d in self.drafts.items():
     msg,_=mime.decode(d['message']['raw'])
     if params.get('q','').startswith('rfc822msgid:') and params['q'].split(':',1)[1]!=str(msg['Message-ID']):continue
     found.append({'id':id,'message':{'id':d['message']['id'],'threadId':d['message']['threadId']}})
    return httpx.Response(200,json={'drafts':found})
   row=self.drafts.get(suffix[1:]);return httpx.Response(200,json=copy.deepcopy(row)) if row else httpx.Response(404,json={})
  self.writes+=1
  if self.reject:return httpx.Response(403,json={'error':{'message':'sensitive provider detail'}})
  body=json.loads(request.content);id=suffix[1:] if suffix else 'draft'+str(self.next);self.next+=1
  self.drafts[id]={'id':id,'message':{'id':'message'+str(self.next),'threadId':body['message'].get('threadId','newthread'),'raw':body['message']['raw']}}
  if self.lost_ack:raise httpx.ReadTimeout('fixture lost acknowledgement')
  return httpx.Response(200,json=copy.deepcopy(self.drafts[id]))
async def connector(tmp_path):
 e=Engine(tmp_path);g=Google();client=httpx.AsyncClient(transport=httpx.MockTransport(g.handle));c=GmailConnector(e,client=client,store=Store());c.configure(CONFIG,True);await c.accept_tokens(TOKENS);return e,g,c,client
async def close(e,c,client):await c.close();await client.aclose();await e.close()
def message():
 msg=EmailMessage();msg['From']=ACCOUNT;msg['To']='first@example.invalid';msg['Subject']='Original';msg['Message-ID']='<original@fixture.invalid>';msg['In-Reply-To']='<thread@fixture.invalid>';msg['References']='<thread@fixture.invalid>';msg.set_content('Preserve original body');msg.add_alternative('<p>Preserve original body</p>',subtype='html');msg.add_attachment(b'unchanged attachment bytes',maintype='application',subtype='octet-stream',filename='proof.bin');return msg
@pytest.mark.asyncio
async def test_mime_update_preserves_attachments_headers_and_thread(tmp_path):
 e,g,c,client=await connector(tmp_path);g.drafts['stable']={'id':'stable','message':{'id':'old-message','threadId':'thread1','raw':mime.encode(message())}}
 before=await c.read(AID,'stable');result=await c.write_draft(AID,[{'field':'recipient','operation':'clear'},{'field':'subject','operation':'replace','value':'Proposal'}],'one','goal',draft_id='stable',snapshot_id=before['draft_snapshot'])
 assert result['requested_satisfied'] and result['remote_saved'] and not result['sent'];assert result['draft_id']=='stable' and result['thread_id']=='thread1';assert result['content']['fields']['recipient']=='' and result['content']['fields']['body']=='Preserve original body';assert result['content']['attachments']==before['attachments'];assert result['content']['thread_headers']['In-Reply-To']==['<thread@fixture.invalid>'];assert g.writes==1
 # Repeated stable request reconciles without rewriting or re-appending.
 assert (await c.write_draft(AID,[{'field':'recipient','operation':'clear'},{'field':'subject','operation':'replace','value':'Proposal'}],'one','goal',draft_id='stable',snapshot_id=before['draft_snapshot']))['requested_satisfied'];assert g.writes==1
 await close(e,c,client)
@pytest.mark.asyncio
async def test_create_lost_ack_finds_message_id_without_duplicate(tmp_path):
 e,g,c,client=await connector(tmp_path);g.lost_ack=True
 changes=[{'field':'recipient','operation':'replace','value':'test@example.invalid'},{'field':'subject','operation':'replace','value':'Offline communication'},{'field':'body','operation':'replace','value':'A local communication app.'}]
 result=await c.write_draft(AID,changes,'create-one','goal');assert result['requested_satisfied'] and len(g.drafts)==g.writes==1
 result=await c.write_draft(AID,changes,'create-one','goal');assert result['requested_satisfied'] and g.writes==1
 await close(e,c,client)
@pytest.mark.asyncio
async def test_stale_snapshot_account_mismatch_and_header_injection_block_write(tmp_path):
 e,g,c,client=await connector(tmp_path);g.drafts['stable']={'id':'stable','message':{'id':'old','threadId':'thread1','raw':mime.encode(message())}};read=await c.read(AID,'stable')
 m=message();m.replace_header('Subject','Owner changed');g.drafts['stable']['message']['raw']=mime.encode(m)
 with pytest.raises(ValueError,match='CONNECTOR_CONFLICT'):await c.write_draft(AID,[{'field':'subject','operation':'clear'}],'stale','goal','stable',read['draft_snapshot'])
 with pytest.raises(ValueError,match='Header line injection'):await c.write_draft(AID,[{'field':'subject','operation':'replace','value':'test\r\nBcc: hidden@example.invalid'}],'inject','goal')
 g.mismatch=True
 with pytest.raises(ValueError,match='ACCOUNT_MISMATCH'):await c.probe(AID)
 assert g.writes==0;await close(e,c,client)
@pytest.mark.asyncio
async def test_unconfigured_or_disabled_api_does_not_block_extension(tmp_path):
 e=Engine(tmp_path);g=GmailConnector(e,store=Store());routes=ServiceRoutes(g);state={'available':True,'control':True,'tabs':[{'id':1,'capabilities':{'interaction':True,'reading':True,'actions':['patch_form','read','inspect_forms'],'adapter_version':'test'}}]}
 r=await routes.select('gmail','edit',browser_state=state,tab_id=1);assert r['route']=='personal_extension' and not r['api']['required']
 r=await routes.select('some-future-service','edit',browser_state=state,tab_id=1);assert r['route']=='personal_extension' and not r['api']['implemented']
 r=await routes.select('gmail','edit',browser_state=state,tab_id=1,uncertain=True);assert not r['available'] and r['reconciliation']=='required'
 await g.close();await e.close()
@pytest.mark.asyncio
async def test_review_detects_intervening_change_and_send_is_disabled(tmp_path):
 e,g,c,client=await connector(tmp_path);g.drafts['stable']={'id':'stable','message':{'id':'old','threadId':'thread1','raw':mime.encode(message())}};review=await c.review(AID,'stable');assert (await c.check_review(review['id']))['unchanged'];assert not review['sending_enabled']
 m=message();m.replace_header('Subject','Changed after review');g.drafts['stable']['message']['raw']=mime.encode(m)
 with pytest.raises(ValueError,match='CONNECTOR_CONFLICT'):await c.check_review(review['id'])
 with pytest.raises(ValueError,match='SEND_DISABLED'):await c._api(AID,'POST','drafts/send')
 assert g.writes==0;await close(e,c,client)
@pytest.mark.asyncio
async def test_refresh_and_disabled_account_routes(tmp_path):
 e,g,c,client=await connector(tmp_path);c.data['accounts'][AID]['expires_at']=0;assert (await c.probe(AID))['healthy'];assert ('POST','/token') in g.calls
 c.set_enabled(AID,False)
 with pytest.raises(ValueError,match='AUTH_REQUIRED'):await c.probe(AID)
 assert c.status()['accounts'][0]['enabled'] is False;c.disconnect(AID);assert not c.status()['accounts'];await close(e,c,client)
@pytest.mark.asyncio
async def test_oauth_pkce_state_and_loopback_account_binding(tmp_path):
 e=Engine(tmp_path);g=Google();client=httpx.AsyncClient(transport=httpx.MockTransport(g.handle));future=asyncio.get_running_loop().create_future();loop=asyncio.get_running_loop()
 def open_browser(url):loop.call_soon_threadsafe(future.set_result,url);return True
 c=GmailConnector(e,client=client,store=Store(),open_browser=open_browser);c.configure(CONFIG)
 task=asyncio.create_task(c.connect());url=await asyncio.wait_for(future,2);params=parse_qs(urlsplit(url).query);assert params['code_challenge_method']==['S256'];assert 'gmail.compose' in params['scope'][0];assert urlsplit(params['redirect_uri'][0]).hostname=='127.0.0.1'
 async with httpx.AsyncClient(trust_env=False) as callback:
  invalid=await callback.get(params['redirect_uri'][0],params={'state':'wrong','code':'fake'});assert invalid.status_code==400 and not task.done()
  valid=await callback.get(params['redirect_uri'][0],params={'state':params['state'][0],'code':'fixture-code'});assert valid.status_code==200
 status=await task;assert status['accounts'][0]['email']==ACCOUNT;assert 'access_token' not in json.dumps(status);assert c.auth_task is None;await close(e,c,client)

@pytest.mark.asyncio
async def test_body_replace_updates_alternatives_and_preserves_attachment_bytes(tmp_path):
 e,g,c,client=await connector(tmp_path);g.drafts['stable']={'id':'stable','message':{'id':'old','threadId':'thread1','raw':mime.encode(message())}};before=await c.read(AID,'stable')
 r=await c.write_draft(AID,[{'field':'body','operation':'replace','value':'Updated <text>\nSecond line'}],'body-update','goal','stable',before['draft_snapshot'])
 assert r['requested_satisfied'];assert r['content']['fields']['subject']=='Original';assert r['content']['attachments']==before['attachments']
 parsed,_=mime.decode(g.drafts['stable']['message']['raw']);html_part=next(p for p in mime.text_parts(parsed) if p.get_content_type()=='text/html');assert '&lt;text&gt;' in html_part.get_content()
 read=await c.read(AID,'stable');r=await c.write_draft(AID,[{'field':'body','operation':'clear'}],'clear-body','new-goal','stable',read['draft_snapshot']);assert r['requested_satisfied'] and r['content']['fields']['body']=='';await close(e,c,client)

@pytest.mark.asyncio
async def test_api_route_is_probed_and_never_guesses_browser_account_mapping(tmp_path):
 e,g,c,client=await connector(tmp_path);routes=ServiceRoutes(c)
 r=await routes.select('gmail','create',account_id=AID);assert r['route']=='gmail_api' and r['health']=='probed'
 state={'available':True,'control':True,'tabs':[{'id':1,'capabilities':{'interaction':True,'actions':['patch_form'],'adapter_version':'test'}}]}
 c.set_enabled(AID,False);r=await routes.select('gmail','edit',account_id=AID,draft_id='stable',browser_state=state,tab_id=1);assert not r['available'] and r['account_mapping_required']
 r=await routes.select('gmail','edit',browser_state=state,tab_id=1);assert r['route']=='personal_extension';await close(e,c,client)

@pytest.mark.asyncio
async def test_failed_write_does_not_replay_or_expose_provider_details(tmp_path):
 e,g,c,client=await connector(tmp_path);g.reject=True
 r=await c.write_draft(AID,[{'field':'subject','operation':'replace','value':'Test'}],'denied','goal');assert not r['requested_satisfied'] and g.writes==1
 assert 'sensitive provider detail' not in json.dumps(r)
 r=await c.write_draft(AID,[{'field':'subject','operation':'replace','value':'Test'}],'denied','goal');assert not r['requested_satisfied'] and g.writes==1
 with pytest.raises(ValueError,match='RECONCILIATION_REQUIRED'):await c.write_draft(AID,[{'field':'subject','operation':'replace','value':'Different'}],'another','goal')
 await close(e,c,client)

@pytest.mark.asyncio
async def test_public_tool_matches_held_intent_and_exact_account_context(tmp_path):
 from agent.live_tools import LiveTools
 e,g,c,client=await connector(tmp_path);live=LiveTools(e);await live.gmail.close();live.gmail=c;live.service_routes=ServiceRoutes(c)
 sid=live.start(direct=True,structured=True)['id'];live.input(sid,'Create a draft with subject API test')
 connections=await live.tool(sid,'connections','inspect_service_connections',{});assert connections['accounts'][0]['create_target_context']=='gmail:'+AID+':new'
 await live.tool(sid,'intent','record_task_intent',{'transition':'new','goal':'Create API draft','target_context':'gmail:'+AID+':new','operations':[{'target':'subject','operation':'replace','value':'API test'}]})
 with pytest.raises(ValueError,match='INTENT_OPERATION_CONFLICT'):await live.tool(sid,'wrong','revise_gmail_draft',{'account_id':AID,'changes':[{'field':'subject','operation':'replace','value':'Wrong'}]})
 r=await live.tool(sid,'write','revise_gmail_draft',{'account_id':AID,'changes':[{'field':'subject','operation':'replace','value':'API test'}]});assert r['requested_satisfied'] and live.foundation.current()['status']=='completed';assert g.writes==1
 await live.end(sid);await close(e,c,client)

def test_mime_append_preserves_existing_line_breaks_and_rejects_complex_payloads():
 msg=EmailMessage();msg.set_content('Original\n\n');before=msg.get_content();mime.update(msg,[{'field':'body','operation':'append','value':'More'}]);assert msg.get_content().startswith(before+'More')
 signed=EmailMessage();signed.set_type('multipart/signed')
 with pytest.raises(ValueError,match='MIME_UNSUPPORTED'):mime.decode(mime.encode(signed))
 with pytest.raises(ValueError,match='MIME_INVALID'):mime.decode('not valid base64 %')

@pytest.mark.asyncio
async def test_configuration_rejects_wrong_client_and_unavailable_persistence(tmp_path):
 e=Engine(tmp_path);store=Store();store.available=False;c=GmailConnector(e,store=store)
 with pytest.raises(ValueError,match='Desktop app'):c.configure({'web':CONFIG['installed']})
 with pytest.raises(ValueError,match='CREDENTIAL_STORAGE_UNAVAILABLE'):c.configure(CONFIG,True)
 assert not c.status()['configured'];c.configure(CONFIG,False);assert c.status()['configured'] and store.saved is None;await c.close();await e.close()

@pytest.mark.asyncio
async def test_connector_http_routes_require_app_token_and_hide_credentials(tmp_path):
 from fastapi.testclient import TestClient
 from agent.server import create_app
 with TestClient(create_app(root=tmp_path,token='fixture-token')) as app:
  assert app.get('/connectors/gmail').status_code==401
  h={'X-Agent-Token':'fixture-token'}
  assert app.post('/connectors/gmail/configure',headers=h,json={'document':CONFIG,'remember':False}).status_code==200
  text=app.get('/connectors/gmail',headers=h).text;assert 'fixture-client-secret' not in text and 'client_secret' not in text
  assert app.post('/connectors/gmail/account',headers=h,json={'action':'probe','account_id':'0'*24}).status_code==400

@pytest.mark.asyncio
async def test_lost_ack_and_unavailable_readback_still_returns_reconciliation_id(tmp_path):
 e,g,c,client=await connector(tmp_path);g.lost_ack=True;original=g.handle
 def offline_after_write(request):
  if g.writes and request.url.path=='/v1/userinfo':return httpx.Response(503,json={})
  return original(request)
 client._transport=httpx.MockTransport(offline_after_write)
 r=await c.write_draft(AID,[{'field':'subject','operation':'replace','value':'Retain operation identity'}],'offline','goal');assert not r['requested_satisfied'] and r['operation_id'] and g.writes==1
 client._transport=httpx.MockTransport(original)
 result=await c.reconcile(r['operation_id']);assert result['requested_satisfied'] and g.writes==1;await close(e,c,client)
