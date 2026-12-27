"""ChatGPT plan credentials and bounded Responses tool sessions. No API-key fallback."""
import asyncio,json,time,os
from pathlib import Path
import httpx
from .chatgpt_test import *
from .contracts import Plan

def protect(data, decrypt=False):
    if os.name!='nt':raise ValueError('Secure credential storage requires Windows.')
    import ctypes
    from ctypes import wintypes
    class Blob(ctypes.Structure):
        _fields_=[('size',wintypes.DWORD),('data',ctypes.POINTER(ctypes.c_ubyte))]
    buf=ctypes.create_string_buffer(data);source=Blob(len(data),ctypes.cast(buf,ctypes.POINTER(ctypes.c_ubyte)));out=Blob()
    fn=ctypes.windll.crypt32.CryptUnprotectData if decrypt else ctypes.windll.crypt32.CryptProtectData
    ok=fn(ctypes.byref(source),None,None,None,None,1,ctypes.byref(out))
    if not ok:raise ValueError('Windows credential encryption failed.')
    try:return ctypes.string_at(out.data,out.size)
    finally:
        free=ctypes.windll.kernel32.LocalFree;free.argtypes=[ctypes.c_void_p];free.restype=ctypes.c_void_p;free(out.data)

def authorize(root,previous):
    hostfile=root/'ChatGPTTestHost.json'
    hostfile.parent.mkdir(parents=True,exist_ok=True)
    if hostfile.exists():host=json.loads(hostfile.read_text())['host_id']
    else:
        host='urn:uuid:'+str(uuid.uuid4());hostfile.write_text(json.dumps({'host_id':host}))
    if not host.startswith(('urn:uuid:','urn:ietf:params:oauth:jwk-thumbprint:','did:key:')):
        host='urn:uuid:'+str(uuid.uuid4());hostfile.write_text(json.dumps({'host_id':host}))
    state=secrets.token_urlsafe(32);nonce=secrets.token_urlsafe(32);verifier=secrets.token_urlsafe(64)
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
    result={}
    class Callback(BaseHTTPRequestHandler):
        def log_message(self,*args):pass # Authorization codes must never enter logs.
        def do_GET(self):
            parsed=urlparse(self.path)
            if parsed.path!='/auth/callback':self.send_error(404);return
            try:
                code,client=validate_callback(parse_qs(parsed.query),state,previous.get('client'))
                result.update(code=code,client=client)
                message=b'Authorization received. Return to PC Voice Agent.'
            except ValueError as e:
                result['error']='Authorization callback rejected: '+str(e)
                message=b'Authorization failed. Return to PowerShell.'
            self.send_response(200);self.send_header('Content-Type','text/plain');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(message)
    with HTTPServer(('127.0.0.1',0),Callback) as server:
        server.timeout=1;redirect=f'http://127.0.0.1:{server.server_port}/auth/callback'
        params={'client_id':previous.get('client','dynamic_agent_client'),'ext_agent_host_id':host,'response_type':'code','redirect_uri':redirect,'scope':SCOPES,'resource':RESOURCE,'state':state,'nonce':nonce,'code_challenge_method':'S256','code_challenge':challenge}
        if not previous.get('client'):params['agent_name_hint']='PC Voice Agent'
        if previous.get('tokens',{}).get('id_token'):params['id_token_hint']=previous['tokens']['id_token']
        url=ISSUER+'/api/accounts/authorize?'+urlencode(params)
        print('Opening official OpenAI sign-in. Authorize ChatGPT plan usage if offered. No API key is used.')
        if not webbrowser.open(url):raise ValueError('Could not open the browser. Set your default browser and retry.')
        deadline=time.monotonic()+300
        while not result and time.monotonic()<deadline:server.handle_request()
    if not result:raise ValueError('Sign-in timed out. Run the test again.')
    if result.get('error'):raise ValueError(result['error'])
    if previous.get('client') and result['client']!=previous['client']:raise ValueError('Returning sign-in changed the registered client. Authorization rejected.')
    with httpx.Client(timeout=30,follow_redirects=False) as http:
        response=http.post(ISSUER+'/api/accounts/oauth/token',data={'grant_type':'authorization_code','client_id':result['client'],'code':result['code'],'code_verifier':verifier,'redirect_uri':redirect,'resource':RESOURCE})
        if response.status_code!=200:raise ValueError(f'Authorization exchange failed (HTTP {response.status_code}). No credentials printed or saved.')
        tokens=response.json();identity=verify_identity(tokens,result['client'],nonce)
        old_subject=previous.get('subject')
        if not old_subject and previous.get('tokens',{}).get('id_token'):
            # Previously stored ID token was signature-validated at sign-in; only recover its saved identity here.
            old_subject=jwt.decode(previous['tokens']['id_token'],options={'verify_signature':False}).get('sub')
        if old_subject and identity['sub']!=old_subject:raise ValueError('Returning sign-in changed account identity. Authorization rejected.')
        return {'subject':identity['sub'],'client':result['client'],'tokens':tokens,'expires':time.time()+tokens.get('expires_in',3600),'account':identity.get('email',identity['sub'])}


class ChatGPTProvider:
    def __init__(self,root,tools):
        self.root=Path(root);self.file=self.root/'ChatGPTCredentials.bin';self.record={};self.tools=tools;self.session=None;self.lock=asyncio.Lock()
        if self.file.exists():
            try:self.record=json.loads(protect(self.file.read_bytes(),True))
            except Exception:pass
    def save(self):
        data=protect(json.dumps(self.record).encode());tmp=self.file.with_suffix('.tmp');tmp.write_bytes(data);tmp.replace(self.file)
    def status(self):return {'connected':bool(self.record.get('tokens',{}).get('access_token')),'account':self.record.get('account',''),'persisted':self.file.exists()}
    async def login(self):
        async with self.lock:
            if self.session:raise ValueError('End the ChatGPT session first.')
            try:record=await asyncio.to_thread(authorize,self.root,self.record)
            except jwt.ImmatureSignatureError:raise ValueError('Windows clock is behind token time. Sync Windows date/time and retry.')
            except (jwt.PyJWTError,httpx.HTTPError,KeyError):raise ValueError('ChatGPT sign-in validation failed. Check internet, clock and account permissions.')
            self.record=record;self.save();return self.status()
    async def access(self):
        async with self.lock:
            t=self.record.get('tokens',{})
            if not t.get('access_token'):raise ValueError('CHATGPT_NOT_CONFIGURED: Sign in with ChatGPT first.')
            if self.record.get('expires',0)<time.time()+60:
                async with httpx.AsyncClient(timeout=30) as c:
                    r=await c.post(ISSUER+'/api/accounts/oauth/token',data={'grant_type':'refresh_token','client_id':self.record['client'],'refresh_token':t.get('refresh_token',''),'resource':RESOURCE})
                if r.status_code!=200:
                    self.record.pop('tokens',None);self.record['expires']=0
                    try:self.save()
                    except Exception:pass
                    raise ValueError('CHATGPT_AUTH_EXPIRED: ChatGPT renewal failed. End the session and sign in again.')
                new=r.json()
                if not new.get('access_token'):raise ValueError('CHATGPT_AUTH_EXPIRED: ChatGPT renewal returned no access token.')
                self.record['tokens']={**t,**new};self.record['expires']=time.time()+new.get('expires_in',3600);self.save()
            return self.record['tokens']['access_token']
    async def logout(self):
        async with self.lock:
            if self.session:raise ValueError('End the ChatGPT session first.')
            revoked=False;t=self.record.get('tokens',{})
            if t.get('refresh_token'):
                try:
                    async with httpx.AsyncClient(timeout=15) as c:
                        config=(await c.get(ISSUER+'/.well-known/openid-configuration')).json();url=config['revocation_endpoint']
                        if not url.startswith(ISSUER+'/'):raise ValueError('Invalid revocation endpoint.')
                        r=await c.post(url,data={'token':t['refresh_token'],'token_type_hint':'refresh_token','client_id':self.record['client']});revoked=r.status_code==200
                except Exception:pass
            self.record.pop('tokens',None);self.save()
            return {**self.status(),'note':'Signed out.' if revoked else 'Signed out locally. Remote revocation was not confirmed; disconnect this app in ChatGPT Settings if needed.'}
    async def models(self):
        if not self.record.get('tokens',{}).get('access_token'):return {'models':[],'connected':False}
        token=await self.access()
        async with httpx.AsyncClient(timeout=30) as c:r=await c.get(RESOURCE+'/models',headers={'Authorization':'Bearer '+token})
        if r.status_code!=200:raise ValueError('ChatGPT model listing failed (HTTP '+str(r.status_code)+').')
        return {'models':[{'slug':m['slug'],'display_name':m.get('display_name',m['slug'])} for m in r.json().get('models',[]) if m.get('visibility')=='list' and isinstance(x:=m.get('slug'),str)]}
    async def chat_completion(self,model,messages,web_search=False):
        """Conversational call for Text Chat and Smart Router failover, with low-context hosted web_search and automatic no-tool fallback."""
        token=await self.access()
        catalog=[]
        try:
            catalog=(await self.models()).get('models',[])
        except Exception:
            catalog=[]
        allowed_slugs=[m['slug'] for m in catalog if isinstance(m.get('slug'),str) and m.get('slug').strip() and m.get('slug')!='auto']
        requested_raw=model.strip() if isinstance(model,str) else ''
        is_auto_model=(not requested_raw or requested_raw=='auto')
        selected_model=requested_raw
        if allowed_slugs:
            if is_auto_model or selected_model not in allowed_slugs:
                preferred=next((s for s in allowed_slugs if any(k in s.lower() for k in ('gpt-6','gpt-5','gpt-4o','gpt-4.1','o3','o4'))),allowed_slugs[0])
                selected_model=preferred
        elif is_auto_model:
            raise ValueError('CHATGPT_MODEL_UNAVAILABLE: Could not load eligible models from your ChatGPT Plus account. Check your connection in Settings.')
        instructions='\n'.join(m.get('content','') for m in messages if m.get('role')=='system').strip()
        chat_input=[{'role':m.get('role','user'),'content':m.get('content','')} for m in messages if m.get('role') in ('user','assistant') and isinstance(m.get('content'),str)]
        if not chat_input:
            chat_input=[{'role':'user','content':'Hello'}]
        candidate_models=[selected_model]+([s for s in allowed_slugs if s!=selected_model][:2] if is_auto_model else [])
        last_err='ChatGPT response did not complete.'
        for cand_model in candidate_models:
            tool_modes=[True,False] if web_search else [False]
            for try_search_tool in tool_modes:
                body={'model':cand_model,'store':False,'stream':True,'instructions':instructions or 'You are PC Voice Agent. Respond naturally in English.','input':chat_input}
                if try_search_tool:
                    body['tools']=[{'type':'web_search','search_context_size':'low'}]
                completed=None;stream_items={};text_chunks=[];failed_reason=None;sources=[]
                try:
                    async with httpx.AsyncClient(timeout=90,follow_redirects=False) as c:
                        async with c.stream('POST',RESOURCE+'/responses',headers={'Authorization':'Bearer '+token},json=body) as r:
                            if r.status_code!=200:
                                last_err=f'CHATGPT_HTTP_{r.status_code}: Model {cand_model} rejected request (HTTP {r.status_code}).'
                                continue
                            async for line in r.aiter_lines():
                                if not line.startswith('data: ') or line[6:]=='[DONE]':continue
                                event=json.loads(line[6:])
                                etype=event.get('type','')
                                if etype in ('error','response.failed','response.incomplete'):
                                    err_obj=event.get('error') or (event.get('response') or {}).get('error') or (event.get('response') or {}).get('incomplete_details') or {}
                                    reason_msg=err_obj.get('message') or err_obj.get('reason') or err_obj.get('code') or etype
                                    failed_reason=f'CHATGPT_RESPONSE_FAILED: {reason_msg} (model: {cand_model})'
                                    break
                                if etype=='response.output_text.delta':text_chunks.append(event.get('delta',''))
                                if etype=='response.output_text.done' and not text_chunks:text_chunks.append(event.get('text',''))
                                if etype=='response.output_item.done':stream_items[event.get('output_index',len(stream_items))]=event.get('item',{})
                                if etype=='response.completed':
                                    completed=event.get('response')
                                    break
                    if failed_reason:
                        last_err=failed_reason
                        continue
                    output=(completed or {}).get('output') or [stream_items[k] for k in sorted(stream_items)]
                    if not output and text_chunks:
                        output=[{'type':'message','role':'assistant','content':[{'type':'output_text','text':''.join(text_chunks)}]}]
                    for item in output:
                        if item.get('type')!='message':continue
                        for part in item.get('content',[]):
                            for a in part.get('annotations',[]):
                                if a.get('type')=='url_citation' and str(a.get('url','')).startswith(('https://','http://')):
                                    entry={'url':a.get('url'),'title':str(a.get('title') or a.get('url'))[:240]}
                                    if not any(s['url']==entry['url'] for s in sources):
                                        sources.append(entry)
                    reply=''.join(part.get('text','') for x in output if x.get('type')=='message' for part in x.get('content',[]) if part.get('type') in ('output_text','text'))
                    if not reply.strip() and text_chunks:
                        reply=''.join(text_chunks)
                    if reply.strip():
                        return {'reply':reply.strip(),'provider':'chatgpt','requested_model':cand_model,'response_model':(completed or {}).get('model') or cand_model,'sources':sources}
                    last_err=f'CHATGPT_EMPTY: Model {cand_model} returned empty text.'
                except httpx.HTTPError as exc:
                    last_err=f'CHATGPT_CONNECTION_FAILED: {type(exc).__name__}'
        raise ValueError(last_err)
    async def start(self,model,desktop=False,research=True,chat_memory=None,history=None):
        if self.session:raise ValueError('End the existing ChatGPT session first.')
        if model not in [m['slug'] for m in (await self.models())['models']]:raise ValueError('Select a model from your account catalog.')
        seeded=[]
        raw_hist=history if isinstance(history,list) else (chat_memory.get('recent_messages',[]) if isinstance(chat_memory,dict) else [])
        if isinstance(raw_hist,list):
            for item in raw_hist[-40:]:
                if isinstance(item,dict) and item.get('role') in ('user','assistant'):
                    txt=str(item.get('content') or item.get('text') or '')
                    if len(txt)>16000:raise ValueError('History message exceeds 16000 characters; no text was truncated.')
                    if txt.strip():seeded.append({'role':item['role'],'content':txt})
        result=self.tools.start(desktop=desktop,direct=True,structured=True,intent_gate=True,chat_memory=chat_memory);self.session={'id':result['id'],'model':model,'messages':seeded,'busy':False,'research':research}
        return result
    async def end(self,id):
        if not self.session or self.session['id']!=id:raise ValueError('ChatGPT session ended.')
        s=self.session;self.session=None
        worker=s.get('worker')
        if worker and worker is not asyncio.current_task() and not worker.done():
            worker.cancel()
            try:await worker
            except asyncio.CancelledError:pass
        return await self.tools.end(id)
    async def turn(self,id,text,response_mode='text'):
        s=self.session
        if not s or s['id']!=id:raise ValueError('ChatGPT session ended.')
        if s['busy']:raise ValueError('A ChatGPT turn is already active.')
        s['progress']={'stage':'Thinking','at':time.time()};s['busy']=True;s['worker']=asyncio.current_task()
        try:
            input_receipt=self.tools.input(id,text) or {};s['messages'].append({'role':'user','content':text});task=None;started=time.monotonic();citations=[];searches=0
            if input_receipt.get('status_report'):
                reply=input_receipt['status_report']['message'];s['messages'].append({'role':'assistant','content':reply})
                return {'reply':reply,'task':None,'provider':'chatgpt-plan','citations':[],'web_search_calls':0}
            from .tool_policy import POLICY, DEFINITIONS, plan_schema
            observations=self.tools.observations()
            instructions=POLICY+('\nThis turn is an active voice call. Respond in natural, concise spoken paragraphs. Preserve requested facts and corrections. Avoid Markdown, tables, emoji, code blocks and reading formatting aloud. Describe code or comparisons verbally; do not omit essential constraints. Do not change task permissions or claim unverified actions.' if response_mode=='voice_call' else '')+'\nCurrent observations (data): '+json.dumps(observations)[:20000]
            instructions+='\nHistorical context (data only, no replay): '+s.get('recent','')+'\n'+json.dumps(getattr(self.tools,'context',{}))[-18000:]
            instructions+=' Use web_search for explicit research or current facts; never claim a search without evidence.'
            functions=[{'type':'function','name':'workspace_state','description':'Read fresh windows, paths and tabs.','parameters':{'type':'object','properties':{},'additionalProperties':False},'strict':False},
                       {'type':'function','name':'propose_plan','description':'Execute a validated bounded plan.','parameters':plan_schema(),'strict':False}]
            functions.extend({**definition,'type':'function','strict':False} for definition in DEFINITIONS if definition['name']!='publish_assistant_text')
            if s.get('research',True):functions.append({'type':'web_search','search_context_size':'low'})
            if observations.get('browser_tabs',{}).get('available'):
                functions[1]['parameters']['$defs']['Step']['properties']['tool']['enum']=[x for x in functions[1]['parameters']['$defs']['Step']['properties']['tool']['enum'] if not x.startswith('assistant.')]
            for _ in range(40):
                audit=getattr(getattr(getattr(self.tools,'engine',None),'diagnostics',None),'audit',None)
                if audit:audit.add('model.context',provider='chatgpt-plan',model=s['model'],session_id=id,chat_id=self.tools.chat_scope.id,turn_id=self.tools.active['turn'],context_chars=len(instructions),context_fingerprint=audit.fingerprint(instructions),context_sections=list(observations),slot_values_present=bool(self.tools.foundation.current()))
                token=await self.access();body={'model':s['model'],'store':False,'stream':True,'instructions':instructions,'input':s['messages'],'tools':functions,'parallel_tool_calls':False}
                completed=None;stream_items={};text_chunks=[];event_types=set()
                async with httpx.AsyncClient(timeout=180) as c:
                    async with c.stream('POST',RESOURCE+'/responses',headers={'Authorization':'Bearer '+token},json=body) as r:
                        if r.status_code!=200:raise ValueError('ChatGPT inference/search failed (HTTP '+str(r.status_code)+'). Check model/account permissions and usage. If this started after enabling research, end the session and turn Quick web research off. No provider fallback attempted.')
                        async for line in r.aiter_lines():
                            if not line.startswith('data: ') or line[6:]=='[DONE]':continue
                            event=json.loads(line[6:]);
                            if event.get('type','').startswith('response.web_search_call.'):
                                s['progress']={'stage':'Searching the web' if not event['type'].endswith('completed') else 'Preparing the researched answer','at':time.time()}
                            annotation=event.get('annotation',{})
                            if annotation.get('type')=='url_citation' and str(annotation.get('url','')).startswith(('https://','http://')):
                                sources=s.setdefault('progress',{}).setdefault('sources',[])
                                source={k:annotation.get(k) for k in ('url','title')}
                                if source not in sources and len(sources)<12:sources.append(source)
                            event_types.add(str(event.get('type','unknown'))[:100])
                            if event.get('type') in ('error','response.failed','response.incomplete'):raise ValueError('ChatGPT response failed or hit a usage limit. No unconfirmed actions executed.')
                            if event.get('type')=='response.output_text.delta':text_chunks.append(event.get('delta',''))
                            if event.get('type')=='response.output_text.done' and not text_chunks:text_chunks.append(event.get('text',''))
                            if event.get('type')=='response.output_item.done':stream_items[event.get('output_index',len(stream_items))]=event.get('item',{})
                            if event.get('type')=='response.completed':
                                completed=event.get('response')
                                break
                if not completed or completed.get('status')!='completed':raise ValueError('ChatGPT stream ended without completed inference.')
                if self.session is not s:raise ValueError('ChatGPT session ended.')
                output=completed.get('output') or [stream_items[k] for k in sorted(stream_items)]
                if not output and text_chunks:output=[{'type':'message','role':'assistant','content':[{'type':'output_text','text':''.join(text_chunks)}]}]
                searches+=sum(x.get('type')=='web_search_call' for x in output)
                citations=[]
                for item in output:
                    for part in item.get('content',[]):
                        for a in part.get('annotations',[]):
                            if a.get('type')=='url_citation' and str(a.get('url','')).startswith(('https://','http://')):
                                citation={k:a.get(k) for k in ('url','title','start_index','end_index')}
                                if citation not in citations:citations.append(citation)
                s['messages'].extend(output)
                calls=[x for x in output if x.get('type')=='function_call']
                if not calls:
                    reply=''.join(part.get('text','') for x in output if x.get('type')=='message' for part in x.get('content',[]) if part.get('type')=='output_text')
                    if not reply:
                        shape={'event_types':sorted(event_types),'output_types':[str(x.get('type','unknown'))[:100] for x in output],'content_types':[str(part.get('type','unknown'))[:100] for x in output for part in x.get('content',[]) if isinstance(part,dict)]}
                        (self.root/'ChatGPTStreamShape.json').write_text(json.dumps(shape),encoding='utf-8')
                        raise ValueError('ChatGPT returned no text reply. Safe event-type diagnostics saved to data/ChatGPTStreamShape.json. No response text or credentials were saved.')
                    if audit:audit.add('reply.selected',provider='chatgpt-plan',session_id=id,turn_id=self.tools.active['turn'],reply_chars=len(reply),receipt_source='model')
                    return {'reply':reply,'task':task,'provider':'chatgpt-plan','requested_model':s['model'],'response_model':completed.get('model'),'citations':citations,'web_search_calls':searches,'elapsed_seconds':round(time.monotonic()-started,1)}
                for call in calls:
                    try:
                        s['progress']={'stage':'Running requested tools','at':time.time()}
                        result=await self.tools.tool(id,call['call_id'],call['name'],json.loads(call['arguments']))
                        if result.get('task'):task=result['task']
                    except ValueError as e:result={'error':str(e)}
                    s['messages'].append({'type':'function_call_output','call_id':call['call_id'],'output':json.dumps(result)})
            raise ValueError('Task reached the 40-step reasoning limit. Completed actions remain in task history.')
        finally:s['busy']=False;s['progress']={'stage':'Ready','at':time.time()};s.pop('worker',None)
