import asyncio,os,secrets,tempfile,time,json
from typing import Literal
from contextlib import asynccontextmanager
from pathlib import Path
import httpx
from fastapi import FastAPI,Request,HTTPException
from .contracts import Prompt,Plan,_V2
from pydantic import BaseModel,Field
if _V2:
    from pydantic import ConfigDict
    _SrvBase = BaseModel
else:
    from .contracts import _Base as _SrvBase
    def ConfigDict(**kw): return kw
from .coding import prepare_code
from .speech import assess_segments,TRANSCRIBE_OPTIONS,transcription_options,offset_segments
from .audio_turn import prepare_audio



class SpeechSettings(_SrvBase):
    model_config=ConfigDict(extra='forbid')
    language:Literal['auto','en','ur']='auto'

class BrowserStart(_SrvBase):
    model_config=ConfigDict(extra='forbid')
    visible:bool=False

class LiveInput(_SrvBase):
    model_config=ConfigDict(extra='forbid')
    text:str=Field(min_length=1,max_length=16000)
    turn_id:int|None=Field(default=None,ge=0)

class LiveToolCall(_SrvBase):
    model_config=ConfigDict(extra='forbid')
    call_id:str=Field(min_length=1,max_length=200)
    name:str=Field(min_length=1,max_length=80)
    args:dict=Field(default_factory=dict)


class FormIdentity(_SrvBase):
    model_config=ConfigDict(extra='forbid')
    tab_id:int=Field(ge=1)
    form_id:str=Field(min_length=1,max_length=100)
    frame_id:int=Field(ge=0)
    document_id:str=Field(min_length=1,max_length=100)

class FormChange(_SrvBase):
    model_config=ConfigDict(extra='forbid')
    field_id:str=Field(min_length=1,max_length=100)
    text:str=Field(max_length=16000)
    mode:Literal['replace','append']='replace'

class FormEdit(_SrvBase):
    model_config=ConfigDict(extra='forbid')
    tab_id:int=Field(ge=1)
    form_snapshot:str=Field(pattern='^[a-f0-9]{24}$')
    changes:list[FormChange]=Field(**({'min_length':1,'max_length':12} if _V2 else {'min_items':1,'max_items':12}))

class PracticeRead(_SrvBase):
    model_config=ConfigDict(extra='forbid')
    id:str=Field(pattern='^[a-f0-9]{24}$')

class PracticeEdit(PracticeRead):
    tab_id:int=Field(ge=1)
    form_snapshot:str=Field(pattern='^[a-f0-9]{24}$')

class FoundationPractice(_SrvBase):
    model_config=ConfigDict(extra='forbid')
    action:Literal['new','next','read']
    id:str|None=Field(default=None,pattern='^[a-f0-9]{24}$')

class Metrics(_SrvBase):
    model_config=ConfigDict(extra="forbid")
    transcription:float=Field(ge=0,le=3600)
    thinking:float=Field(ge=0,le=3600)
    speech:float|None=Field(default=None,ge=0,le=3600)
    voiceStart:float|None=Field(default=None,ge=0,le=3600)
    toAudio:float|None=Field(default=None,ge=0,le=3600)

from .core import Engine
from .conversation import Conversations,Turn
from .live_tools import LiveTools

def create_app(root=None,token=None,engine=None):
    root=Path(root or os.getenv('VOICE_AGENT_DATA',str(Path(__file__).resolve().parents[1]/'data')))
    root.mkdir(parents=True,exist_ok=True)
    token=token or os.environ['VOICE_AGENT_TOKEN']
    engine=engine or Engine(root)
    conversations=Conversations(engine)
    live_tools=LiveTools(engine)
    from .background_supervisor import BackgroundSupervisor
    from .commercial_pilot import CommercialPilot
    supervisor=BackgroundSupervisor(engine)
    from .pipeline_engine import PipelineEngine
    from .agency_graph import AgencyGraph
    pipeline_engine=PipelineEngine(engine)
    agency_graph=AgencyGraph(engine,pipeline_engine)
    from .rethink_engine import DynamicRethinkEngine
    rethink_engine=DynamicRethinkEngine(engine,pipeline_engine,supervisor)
    from .unified_agent_loop import UnifiedAgentLoop
    unified_agent=UnifiedAgentLoop(engine)
    from .task_controller import TaskController
    controller=TaskController(engine)
    pilot=CommercialPilot(engine,supervisor)
    from .chatgpt_provider import ChatGPTProvider
    chatgpt=ChatGPTProvider(root,live_tools)
    live_tools.chatgpt_provider=chatgpt
    from .sql_review import SQLReview
    sql=SQLReview(root,engine.tools.path);engine.tools.sql=sql
    whisper=None;voice_lock=asyncio.Lock();practice_ids=set()
    speech_settings=SpeechSettings()
    settings_path=root/'speech-settings.json'
    if settings_path.exists():
        try:speech_settings=SpeechSettings.model_validate_json(settings_path.read_text())
        except (ValueError,OSError):pass
    @asynccontextmanager
    async def lifespan(app):
        yield
        if chatgpt.session:await chatgpt.end(chatgpt.session['id'])
        await live_tools.gmail.close()
        await live_tools.communication.close()
        live_tools.memory.close()
        await engine.close()
    app=FastAPI(lifespan=lifespan,docs_url=None,redoc_url=None,openapi_url=None)
    app.state.engine=engine
    @app.middleware('http')
    async def guard(request,call_next):
        if request.headers.get('host') not in ('127.0.0.1:8776','testserver'):return __import__('starlette.responses',fromlist=['JSONResponse']).JSONResponse({'detail':'Host denied'},403)
        if request.headers.get('origin') not in (None,'null'):return __import__('starlette.responses',fromlist=['JSONResponse']).JSONResponse({'detail':'Browser origin denied'},403)
        if request.method=='GET' and request.url.path.startswith('/practice/') and request.url.path.split('/')[-1] in practice_ids:
            return await call_next(request)
        if not secrets.compare_digest(request.headers.get('x-agent-token',''),token):return __import__('starlette.responses',fromlist=['JSONResponse']).JSONResponse({'detail':'Unauthorised'},401)
        correlation=secrets.token_hex(12);request.state.request_id=correlation
        response=await call_next(request);response.headers['Cache-Control']='no-store';response.headers['X-Request-ID']=correlation;return response
    @app.exception_handler(ValueError)
    async def invalid(request,e):
        from fastapi.responses import JSONResponse
        from .error_codes import error_code
        code=error_code(str(e));rid=getattr(request.state,'request_id',None)
        print('[PC Voice Agent] '+json.dumps({'stage':'request.rejected','request_id':rid,'error_code':code,'message':str(e)[:400]}),flush=True)
        return JSONResponse({'detail':str(e),'error_code':code,'request_id':rid},400)
    from fastapi.exceptions import RequestValidationError
    @app.exception_handler(RequestValidationError)
    async def invalid_fields(request,e):
        from fastapi.responses import JSONResponse
        fields=[{'field':'.'.join(str(v) for v in x['loc']),'type':x['type']} for x in e.errors()]
        return JSONResponse({'detail':'INVALID_ARGUMENTS: Request schema validation failed.','error_code':'INVALID_ARGUMENTS','fields':fields,'request_id':getattr(request.state,'request_id',None)},422)
    @app.get('/practice/{id}')
    async def practice_page(id:str):
        if id not in practice_ids:raise HTTPException(404,'Practice page expired.')
        from fastapi.responses import HTMLResponse
        from .practice import FORM_HTML
        return HTMLResponse(FORM_HTML,headers={'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; connect-src 'none'; base-uri 'none'"})
    @app.post('/browser/personal-tabs')
    async def personal_tab_request(body:dict):
        from .personal_tabs import personal_tabs
        return await personal_tabs(root,engine.tools.chrome,body)
    @app.post('/browser/targets')
    async def browser_targets(body:dict):
        from .browser_targets import find_tabs
        if set(body)-{'query','offset','tab_id'}:raise ValueError('Unsupported browser target request.')
        state=engine.tools.browser_tabs()
        if 'tab_id' in body:
            matches=[t for t in state.get('tabs',[]) if type(body['tab_id']) is int and t['id']==body['tab_id']]
            if len(matches)!=1:raise ValueError('Exact tab is no longer observed.')
            result=await engine.tools.chrome.run('select',str(matches[0]['id']))
            return {**result,'selected_browser_target':live_tools.bind_browser_tab(matches[0])}
        return find_tabs(state,query=body.get('query',''),offset=body.get('offset',0))
    @app.post('/practice/browser')
    async def practice_create():
        id=secrets.token_hex(12)
        if len(practice_ids)>=12:raise ValueError('Close and reopen the app to reset disposable practice pages.')
        practice_ids.add(id);return {'id':id,'url':'http://127.0.0.1:8776/practice/'+id}
    def practice_tab(id):
        if id not in practice_ids:raise ValueError('Practice page expired. Open it again.')
        url='http://127.0.0.1:8776/practice/'+id
        matches=[t for t in engine.tools.browser_tabs().get('tabs',[]) if t['url']==url]
        if len(matches)!=1:raise ValueError('Open this exact practice address in one Chrome tab and refresh the extension connection.')
        return matches[0]['id']
    @app.post('/practice/browser/read')
    async def practice_read(body:PracticeRead):
        tab=practice_tab(body.id);packet=await engine.tools.chrome.inspect_forms(tab)
        matches=[(frame,f) for frame in packet.get('content',{}).get('frames',[]) for f in frame.get('forms',[]) if f['title']=='Draft A']
        if len(matches)!=1:raise ValueError('Draft A is missing or ambiguous. Check the practice page and extension permission.')
        frame,form=matches[0]
        return await engine.tools.chrome.read_form(tab,form['id'],frame['frame_id'],frame['chrome_document_id'])
    @app.post('/practice/browser/edit')
    async def practice_edit(body:PracticeEdit):
        if body.tab_id!=practice_tab(body.id):raise ValueError('INVALID_TARGET: Practice tab changed.')
        old=engine.tools.chrome.form_snapshot(body.tab_id,body.form_snapshot)
        if old['spec']['expected']['title']!='Draft A':raise ValueError('INVALID_TARGET: Practice editing is restricted to Draft A.')
        fields=old['spec']['expected']['fields'];changes=[]
        for semantic,text,mode in [('subject','Updated subject','replace'),('body','\nAdded detailed feature explanation.','append')]:
            matches=[f for f in fields if f['semantic']==semantic]
            if len(matches)!=1:raise ValueError('INVALID_TARGET: Practice fields changed.')
            changes.append({'field_id':matches[0]['id'],'text':text,'mode':mode})
        return await live_tools.form_tasks.run(body.tab_id,body.form_snapshot,'browser.form.edit','Improve Draft A; preserve recipient and Draft B.',changes=changes)
    @app.post('/browser/forms/read')
    async def browser_form_read(body:FormIdentity):return await engine.tools.chrome.read_form(body.tab_id,body.form_id,body.frame_id,body.document_id)
    @app.post('/browser/forms/edit')
    async def browser_form_edit(body:FormEdit):return await live_tools.form_tasks.run(body.tab_id,body.form_snapshot,'browser.form.edit','Requested form revision',changes=[x.model_dump() for x in body.changes])
    @app.post('/artifacts/capture')
    async def artifact_capture():return await engine.tools.artifacts.capture()
    @app.get('/artifacts/{id}')
    async def artifact_inspect(id:str):return engine.tools.artifacts.inspect(id)
    @app.post('/artifacts/{id}/open')
    async def artifact_open(id:str):return await engine.tools.artifacts.open(id)
    @app.post('/artifacts/{id}/reveal')
    async def artifact_reveal(id:str):return await engine.tools.artifacts.open(id,True)
    @app.get('/task-progress')
    async def task_progress():
        return {'file':engine.tools.files.progress,'chrome_relocation':engine.tools.relocation.progress,'active':bool(engine.runner and not engine.runner.done())}
    @app.get('/work-memory')
    async def memory_list():return live_tools.memory.search()
    @app.get('/work-memory/{id}')
    async def memory_read(id:str):return live_tools.memory.read(id)
    @app.post('/work-memory')
    async def memory_save(body:dict):return live_tools.memory.save(body.get('title','Work note'),body.get('text',''),body.get('project','General'))
    @app.post('/work-memory/{id}/remove')
    async def memory_remove(id:str):return live_tools.memory.remove(id)
    @app.get('/connectors/gmail')
    async def gmail_status():return live_tools.gmail.status()
    @app.post('/connectors/gmail/configure')
    async def gmail_configure(body:dict):return live_tools.gmail.configure(body.get('document'),body.get('remember',False))
    @app.post('/connectors/gmail/connect')
    async def gmail_connect():return await live_tools.gmail.connect()
    @app.post('/connectors/gmail/cancel')
    async def gmail_cancel():
        if live_tools.gmail.auth_task:live_tools.gmail.auth_task.cancel()
        return {'cancel_requested':True}
    @app.post('/connectors/gmail/account')
    async def gmail_account(body:dict):
        if body.get('action')=='disconnect':return live_tools.gmail.disconnect(body.get('account_id'))
        if body.get('action')=='probe':return await live_tools.gmail.probe(body.get('account_id'))
        if body.get('action')=='enabled':return live_tools.gmail.set_enabled(body.get('account_id'),body.get('enabled'))
        raise ValueError('INVALID_ARGUMENTS: Choose a supported account action.')
    @app.get('/browser/reliability')
    async def browser_reliability():
        independent=await engine.tools.control.list_tabs() if engine.tools.control.context else {'route':'playwright','running':False,'profile':'AgentControlProfile','browser_session_id':engine.tools.control.session_identity(),'tabs':[],'interaction_origins':sorted(engine.tools.control.permissions())}
        return {'personal_extension':engine.tools.browser_tabs(),'playwright':independent,'note':'Separate sessions. Website permission and current identity are checked at action time.'}
    @app.post('/browser/reliability/start')
    async def browser_reliability_start():return await engine.tools.control.start(visible=True)
    @app.post('/browser/reliability/permission')
    async def browser_reliability_permission(body:dict):
        if set(body)!={'url','enabled'} or type(body['enabled']) is not bool:raise ValueError('INVALID_ARGUMENTS: Choose an exact origin and interaction setting.')
        return await engine.tools.control.permit(body['url'],body['enabled'])
    @app.get('/qualification')
    async def qualification_status():return live_tools.qualification.status()
    @app.post('/qualification/run')
    async def qualification_run():return live_tools.qualification.run()
    @app.post('/qualification/group-checkpoint')
    async def qualification_group_checkpoint():
        learning=live_tools.learning
        candidate=learning.candidate({'name':'Group 2 checkpoint procedure','source':'demonstrated','classification':'procedure','scope':'sandbox:foundation','changes':[{'target':'recipient','operation':'clear','value':''},{'target':'subject','operation':'replace','value':'Learned proposal'}]})
        a=learning.trial(candidate['id']);b=learning.trial(candidate['id']);promoted=learning.promote(candidate['id']);reuse=learning.reuse(candidate['id'])
        learning.change_sandbox_version()
        invalidated=next(r for r in learning.status()['candidates'] if r['id']==candidate['id'])['validation_state']=='needs_revalidation'
        report=live_tools.qualification.run();continuation=live_tools.communication.checkpoint()
        return {'passed':a['passed'] and b['passed'] and a['run_id']!=b['run_id'] and reuse['verified'] and invalidated and report['passed']==report['total'],'candidate_id':candidate['id'],'independent_trials':2,'reused_with_verification':reuse['verified'],'dependency_invalidation':invalidated,'executor_report':{'id':report['id'],'passed':report['passed'],'total':report['total']},'continuation_id':continuation['id'],'provider_evaluation':'not_run','note':'Isolated executor and lifecycle checks only. The delayed result will appear in Assistant updates.'}
    @app.post('/qualification/checkpoint')
    async def qualification_checkpoint():return live_tools.communication.checkpoint()
    @app.get('/learning')
    async def learning_status():return live_tools.learning.status()
    @app.post('/learning/candidate')
    async def learning_candidate(body:dict):return live_tools.learning.candidate(body)
    @app.post('/learning/action')
    async def learning_action(body:dict):
        action=body.get('action');id=body.get('id')
        if action=='trial':return live_tools.learning.trial(id)
        if action=='reuse':return live_tools.learning.reuse(id)
        if action=='promote':return live_tools.learning.promote(id)
        if action=='reject':return live_tools.learning.reject(id)
        if action=='revise':return live_tools.learning.revise(id,body.get('changes'))
        if action=='rollback':return live_tools.learning.rollback(id,body.get('version'))
        if action=='change_sandbox_version':return live_tools.learning.change_sandbox_version()
        raise ValueError('INVALID_ARGUMENTS: Select a supported learning action.')
    @app.get('/communication')
    async def communication_status():return live_tools.communication.poll()
    @app.post('/communication/ack')
    async def communication_ack(body:dict):return live_tools.communication.ack(body.get('id'))
    @app.get('/knowledge')
    async def knowledge_status():return live_tools.knowledge.status()
    @app.post('/knowledge/reference')
    async def knowledge_reference(body:dict):return live_tools.knowledge.add_reference(body.get('title',''),body.get('text',''),body.get('scope','general'),body.get('source_url','owner://reference'))
    @app.post('/knowledge/remove')
    async def knowledge_remove(body:dict):return live_tools.knowledge.remove_reference(body.get('id',''))
    @app.post('/knowledge/search')
    async def knowledge_search(body:dict):
        if set(body)-{'query','scope','limit'}:raise ValueError('INVALID_ARGUMENTS: Unknown knowledge fields.')
        return live_tools.knowledge.search(body.get('query',''),body.get('scope','general'),body.get('limit',4))
    @app.get('/foundation/export')
    async def foundation_export():return live_tools.foundation.export()
    @app.post('/foundation/clear')
    async def foundation_clear(body:dict):
        if body!={'confirm':'clear-foundation-records'}:raise ValueError('CONFIRMATION_REQUIRED: Confirm foundation record deletion.')
        if live_tools.active or engine.runner and not engine.runner.done():raise ValueError('SESSION_ACTIVE: End the active session/task before clearing memory.')
        return live_tools.foundation.clear()
    @app.post('/foundation/practice-edit')
    async def foundation_practice_edit(body:dict):
        if not isinstance(body.get('id'),str) or not isinstance(body.get('changes'),list):raise ValueError('INVALID_ARGUMENTS: Supply a sandbox ID and changes.')
        return live_tools.foundation.operate_practice(body['id'],body['changes'])
    @app.get('/foundation/context')
    async def foundation_context():return live_tools.foundation.context()
    @app.post('/foundation/practice')
    async def foundation_practice(body:FoundationPractice):return live_tools.foundation.practice(body.action,body.id)
    @app.get('/health')
    async def health():return {'release':'0.45.0','workspace':str(engine.tools.workspace),'voice_ready':(root/'SpeechModel'/'model.bin').exists(),'sound_event_model_installed':(root/'SoundEvents'/'model.int8.onnx').exists(),'windows':os.name=='nt'}
    @app.get('/speech-settings')
    async def get_speech_settings():return speech_settings.model_dump()
    @app.post('/speech-settings')
    async def set_speech_settings(body:SpeechSettings):
        nonlocal speech_settings
        speech_settings=body
        settings_path.write_text(body.model_dump_json() if _V2 else speech_settings.json(),encoding='utf-8');return body.model_dump()
    @app.post('/diagnostics/audit/clear')
    async def clear_audit():
        engine.diagnostics.audit.clear();return {'cleared':True}
    @app.get('/diagnostics')
    async def diagnostics():return engine.diagnostics.export()
    @app.post('/metrics')
    async def metrics(body:Metrics):
        engine.diagnostics.add('voice_turn',**body.model_dump());return {'saved':True}
    @app.post('/code')
    async def code(body:Prompt):return await prepare_code(engine,body.text,body.model)
    @app.get('/sql/status')
    async def sql_status():return sql.status()
    @app.post('/sql/configure')
    async def sql_configure(body:dict):return sql.configure(body.get('project',''),body.get('token',''),body.get('remember') is True)
    @app.post('/sql/clear')
    async def sql_clear():return sql.clear()
    @app.post('/sql/prepare')
    async def sql_prepare(body:dict):return sql.prepare(body.get('file',''))
    @app.post('/sql/execute')
    async def sql_execute(body:dict):return await sql.execute(body.get('id'),body.get('sha256'),body.get('project'))
    @app.get('/chatgpt/status')
    async def chatgpt_status():return chatgpt.status()
    @app.get('/chatgpt/models')
    async def chatgpt_models():
        try:return await chatgpt.models()
        except httpx.HTTPError as exc:
            print('[PC Voice Agent] ChatGPT model connection failed: '+type(exc).__name__,flush=True)
            raise HTTPException(503,'ChatGPT model connection failed during sign-in refresh or model loading. Check connectivity and retry; Gemini-only mode does not require these models.') from exc
    @app.post('/chatgpt/login')
    async def chatgpt_login():return await chatgpt.login()
    @app.post('/chatgpt/logout')
    async def chatgpt_logout():return await chatgpt.logout()
    @app.post('/chatgpt/chat')
    async def chatgpt_chat(body:dict):
        try:return await chatgpt.chat_completion(body.get('model','gpt-4o'),body.get('messages',[]),web_search=body.get('web_search') is True)
        except httpx.HTTPError as exc:raise ValueError('CHATGPT_CONNECTION_FAILED: ChatGPT connection failed.') from exc
    @app.post('/chatgpt/start')
    async def chatgpt_start(body:dict):
        if conversations.active:raise ValueError('End the local conversation first.')
        try:
            recent=body.get('recent','')
            if not isinstance(recent,str) or len(recent)>12000:raise ValueError('Invalid recent context.')
            history=body.get('history',[]) if isinstance(body.get('history'),list) else []
            result=await chatgpt.start(body.get('model',''),body.get('desktop') is True,body.get('research',True) is True,body.get('chat_memory'),history=history)
            chatgpt.session['recent']=recent
            return result
        except httpx.HTTPError as exc:raise HTTPException(503,'ChatGPT connection failed during session startup. No voice session or PC actions started.') from exc
    @app.get('/chatgpt/{id}/progress')
    async def chatgpt_progress(id:str):
        s=chatgpt.session
        if not s or s['id']!=id:raise ValueError('ChatGPT session ended.')
        progress=s.get('progress',{'stage':'Ready'})
        file=engine.tools.files.progress;chrome=engine.tools.relocation.progress
        return {**progress,'details':chrome.get('stage') or ('File '+str(file.get('current'))+' of '+str(file.get('total')) if file else ''),'long_task':bool(file or chrome)}
    @app.post('/chatgpt/{id}/turn')
    async def chatgpt_turn(id:str,body:Turn):
        try:return await chatgpt.turn(id,body.text,response_mode=body.response_mode)
        except httpx.HTTPError:raise ValueError('ChatGPT connection failed. Check internet and retry; no provider fallback attempted.')
    @app.post('/chatgpt/{id}/end')
    async def chatgpt_end(id:str):return await chatgpt.end(id)
    @app.get('/models')
    async def models():
        try:
            async with httpx.AsyncClient(timeout=5) as c:
                r=await c.get('http://127.0.0.1:11434/api/tags');r.raise_for_status()
                return {'models':[x['name'] for x in r.json()['models']]}
        except Exception:raise HTTPException(503,'Ollama is unavailable. Start Ollama, then refresh models.')
    @app.post('/assistant/start')
    async def assistant_start(body:BrowserStart):
        if engine.planning or (engine.runner and not engine.runner.done()):raise ValueError('Finish the active task first.')
        return await engine.tools.control.start(body.visible)
    @app.post('/assistant/practice')
    async def assistant_practice():
        if engine.runner and not engine.runner.done():raise ValueError('Finish the active task first.')
        control=engine.tools.control
        await control.start(visible=True)
        page=await control.context.new_page()
        await page.set_content('<html><head><title>Voice Agent Practice</title></head><body><h1>Practice form</h1><label>Message<input aria-label="Message"></label><button onclick="document.getElementById(\'result\').textContent=\'Submitted: \'+document.querySelector(\'input\').value">Send practice message</button><p id="result"></p></body></html>')
        control.sync();control.current=next(k for k,v in control.tabs.items() if v==page)
        return await control.observe()
    @app.get('/assistant/tabs')
    async def assistant_tabs():return await engine.tools.control.list_tabs()
    @app.get('/assistant/observe')
    async def assistant_observe():
        if engine.runner and not engine.runner.done():raise ValueError('Finish the active task first.')
        return await engine.tools.control.observe()
    @app.get('/awareness')
    async def awareness():return live_tools.observations()
    @app.get('/windows')
    async def windows():return {'windows':engine.tools.windows()[1]}
    @app.get('/capabilities')
    async def capabilities(channel:Literal['text_chat','assistant_tasks']='assistant_tasks'):
        from .capabilities import registry_snapshot
        return registry_snapshot(channel=channel)
    @app.get('/agent/chat-memory')
    async def agent_chat_memory_get(chat_id:str='default'):
        mem=unified_agent.memory_store.get(chat_id)
        return {**mem,'siblings':unified_agent.memory_store.list_siblings(chat_id)}
    @app.post('/agent/chat-memory/clone')
    async def agent_chat_memory_clone(body:dict):
        return unified_agent.memory_store.clone_to_sibling(body.get('source_chat_id','default'),body.get('new_chat_id'))
    @app.post('/controller/start')
    async def controller_start(body:dict):return controller.start(body['chat_id'],body['goal'],body.get('request_id'),body.get('provider'),body.get('model'),body.get('max_actions'))
    @app.post('/controller/action')
    async def controller_action(body:dict):return await controller.act(body['id'],body['chat_id'],body['action_id'],body['kind'],body.get('args',{}),body.get('purpose'))
    @app.post('/controller/finish')
    async def controller_finish(body:dict):return controller.finish(body['id'],body['chat_id'],body['status'],body.get('reason',''),body.get('points'),body.get('summary'))
    @app.post('/controller/context')
    async def controller_context(body:dict):
        chat = body['chat_id']
        packet = controller.context(chat,body.get('query',''))
        control = engine.tools.control
        profile = control.chat_profiles.get(chat,{})
        context = control.context
        if context and profile.get('profile_name') == control._launched_profile == control.active_profile:
            try:
                snapshot = await asyncio.wait_for(control.list_tabs(),1.0)
                if context is control.context and control._launched_profile == profile.get('profile_name'):
                    packet['live_tabs'] = [{k:t.get(k) for k in ('id','title','url','selected')} for t in snapshot['tabs']]
            except Exception:
                pass  # Cached journal context remains available during navigation or shutdown.
        return packet
    @app.post('/controller/phase')
    async def controller_phase(body:dict):return controller.phase(body['id'],body['chat_id'],body['stage'])
    @app.post('/controller/get')
    async def controller_get(body:dict):return controller.get(body['id'],body['chat_id'])
    @app.post('/controller/status')
    async def controller_status(body:dict):
        return controller.status(body['chat_id'],body.get('id'),body.get('file_query',False),body.get('retry',False))
    @app.get('/agent/unified-progress')
    async def agent_unified_progress_get(chat_id:str='default'):
        return controller.progress(chat_id) if controller.progress(chat_id).get('task_id') else unified_agent.get_live_progress(chat_id)
    @app.post('/agent/unified-cancel')
    async def agent_unified_cancel(body:dict):
        a=await controller.cancel(body.get('chat_id','default'))
        b=await unified_agent.cancel(body.get('chat_id','default'))
        return {'cancelled':a['cancelled'] or b['cancelled']}
    @app.post('/agent/unified-turn')
    async def agent_unified_turn_post(body:dict):
        return await unified_agent.execute_turn(
            chat_id=body.get('chat_id','default'),
            text=body.get('text',''),
            model=body.get('model','auto'),
            modality=body.get('modality','text'),
            history=body.get('history',[])
        )
    @app.get('/rethink/channels')
    async def rethink_channels_list():
        return rethink_engine.list_channels()
    @app.post('/rethink/channels')
    async def rethink_channels_connect(body:dict):
        return rethink_engine.connect_channel(body.get('platform','Instagram'), bool(body.get('connected',True)))
    @app.get('/rethink/traces')
    async def rethink_traces_list(chat_id:str|None=None):
        return rethink_engine.list_traces(chat_id)
    @app.post('/rethink/run')
    async def rethink_run(body:dict):
        return rethink_engine.execute_interleaved_rethink_workflow(
            instruction=body.get('instruction','Copy video to Workspace, check connected Buffer channels (Facebook, Instagram, Pinterest), upload video, and recover newly connected channels mid-turn'),
            chat_id=body.get('chat_id','chat-main'),
            requested_channels=body.get('requested_channels'),
            user_connects_missing_mid_turn=bool(body.get('user_connects_missing_mid_turn',True)),
            simulate_transient_error_recovery=bool(body.get('simulate_transient_error_recovery',True))
        )
    @app.get('/browser/profiles')
    async def browser_profiles_list():
        return engine.tools.control.list_chat_profiles()
    @app.post('/browser/profiles/bind')
    async def browser_profiles_bind(body:dict):
        return engine.tools.control.bind_chat_profile(body.get('chat_id','chat-main'), body.get('profile_name'))
    @app.get('/pipelines')
    async def pipelines_list(chat_id:str|None=None):
        return pipeline_engine.list_pipelines(chat_id)
    @app.post('/pipelines/compile')
    async def pipelines_compile(body:dict):
        return pipeline_engine.compile_multi_stage_pipeline(
            body.get('instruction','Generate 10 website images in ChatGPT, download to folder, and upload to Pinterest'),
            chat_id=body.get('chat_id'),
            agent_id=body.get('agent_id'),
            target_folder=body.get('target_folder','CampaignAssets'),
            item_count=int(body.get('item_count',10)),
            platform=body.get('platform','Pinterest')
        )
    @app.post('/pipelines/run')
    async def pipelines_run(body:dict):
        compiled = pipeline_engine.compile_multi_stage_pipeline(
            body.get('instruction','Generate 10 website images in ChatGPT, download to folder, and upload to Pinterest'),
            chat_id=body.get('chat_id'),
            agent_id=body.get('agent_id'),
            target_folder=body.get('target_folder','CampaignAssets'),
            item_count=int(body.get('item_count',10)),
            platform=body.get('platform','Pinterest')
        )
        return await pipeline_engine.execute_pipeline_simulation(compiled['id'])
    @app.post('/pipelines/{id}/heartbeat')
    async def pipelines_heartbeat(id:str, body:dict):
        return pipeline_engine.record_wait_heartbeat(
            id,
            int(body.get('stage_index',0)),
            int(body.get('percent',10)),
            int(body.get('bytes_done',0)),
            int(body.get('bytes_total',0)),
            str(body.get('detail',''))
        )
    @app.get('/agency/overview')
    async def agency_overview():
        return agency_graph.get_graph_overview()
    @app.post('/agency/provision-blueprint')
    async def agency_provision_blueprint():
        return agency_graph.provision_default_agency_blueprint()
    @app.post('/agency/agents')
    async def agency_register_agent(body:dict):
        return agency_graph.register_agent(
            body.get('name','Specialist Agent'),
            role=body.get('role','worker_agent'),
            specialty=body.get('specialty',''),
            chat_id=body.get('chat_id'),
            group_id=body.get('group_id')
        )
    @app.post('/agency/agents/{id}/clone')
    async def agency_clone_agent(id:str, body:dict|None=None):
        return agency_graph.clone_agent(id, (body or {}).get('new_name'))
    @app.post('/agency/connect')
    async def agency_connect_nodes(body:dict):
        return agency_graph.connect_nodes(
            body.get('from_agent_id',''),
            body.get('to_agent_id',''),
            body.get('channel','node_pipeline_handoff')
        )
    @app.post('/agency/handoff')
    async def agency_handoff(body:dict):
        return agency_graph.handoff_between_nodes(
            body.get('from_agent_id',''),
            body.get('to_agent_id',''),
            body.get('artifacts',[]),
            body.get('instruction','')
        )
    @app.post('/agency/groups')
    async def agency_create_group(body:dict):
        return agency_graph.create_group(
            body.get('name','Custom Agency Group'),
            body.get('head_name','Group Head (Boss)'),
            body.get('workers',[]),
            bool(body.get('connect_chain',True))
        )
    @app.post('/agency/groups/{id}/interrupt')
    async def agency_interrupt_group(id:str, body:dict):
        return agency_graph.interrupt_group(
            id,
            reason=body.get('reason','Group Head priority redirection'),
            new_directive=body.get('new_directive','')
        )
    @app.post('/agency/main-assistant/dispatch')
    async def agency_main_dispatch(body:dict):
        return agency_graph.dispatch_from_main_assistant(
            body.get('instruction','Pinterest wale ko bolo ke aaj 3 mazeed pins upload karni hain'),
            target_group_query=body.get('target_group','')
        )
    @app.get('/research/route-comparison')
    async def research_route_comparison():
        from .web_research import compare_browser_routes
        return compare_browser_routes(engine.tools.control, engine.tools.browser_tabs())
    @app.post('/research/run')
    async def research_run(body:dict):
        from .web_research import run_live_public_research
        return await run_live_public_research(
            engine.tools.workspace,
            body.get('topic','Frontier AI Models 2026'),
            body.get('urls'),
            body.get('summary','')
        )
    @app.post('/files/organize-preview')
    async def files_organize_preview(body:dict):
        return engine.tools.files.preview_organize_folder(body.get('folder','Workspace'))
    @app.post('/guidance/invalidate')
    async def guidance_invalidate(body:dict):
        return supervisor.invalidate_annotations(int(body.get('layout_revision', 2)))
    @app.post('/knowledge/packs/search')
    async def knowledge_packs_search(body:dict):
        return live_tools.knowledge.search_project_packs(body.get('query',''), body.get('project','General'), body.get('limit',4))
    @app.post('/knowledge/packs/remove')
    async def knowledge_packs_remove(body:dict):
        return live_tools.knowledge.remove_project_pack(body.get('id',''))
    @app.post('/workflows/stage-draft')
    async def workflows_stage_draft(body:dict):
        return supervisor.stage_authenticated_draft(body)
    @app.post('/tasks/{id}/handoff')
    async def task_pause_handoff(id:str, body:dict):
        return engine.pause_for_handoff(
            id,
            challenge_type=body.get('challenge_type','captcha_or_2fa'),
            reason=body.get('reason','Human verification required'),
            url=body.get('url','')
        )
    @app.get('/supervisor/schedules')
    async def supervisor_schedules_list():
        return supervisor.list_schedules()
    @app.post('/supervisor/schedules')
    async def supervisor_schedules_create(body:dict):
        return supervisor.create_schedule(
            body.get('name','Daily Workspace Audit'),
            body.get('instruction','Scan Workspace for duplicate files'),
            body.get('cadence','daily'),
            body.get('enabled',True),
            body.get('pinned_version','0.44.1')
        )
    @app.post('/supervisor/schedules/{id}/toggle')
    async def supervisor_schedules_toggle(id:str, body:dict):
        return supervisor.toggle_schedule(id, bool(body.get('enabled', False)))
    @app.post('/supervisor/schedules/{id}/delete')
    async def supervisor_schedules_delete(id:str):
        return supervisor.delete_schedule(id)
    @app.get('/release/pilot-telemetry')
    async def release_pilot_telemetry():
        return pilot.telemetry_summary()
    @app.post('/release/record-telemetry')
    async def release_record_telemetry(body:dict):
        return pilot.record_telemetry(body)
    @app.post('/release/qualify')
    async def release_qualify():
        return pilot.run_grand_qualification()
    @app.get('/supervisor/status')
    async def supervisor_status():
        tasks_list = engine.history()
        running = [t['id'] for t in tasks_list if t.get('status') == 'running']
        waiting = [t['id'] for t in tasks_list if t.get('status') in ('review', 'waiting', 'waiting_for_user')]
        return {
            'supervisor': 'active',
            'owner_id': engine.runtime_lease.owner_id,
            'running_tasks': running,
            'waiting_tasks': waiting,
            'total_recorded_tasks': len(tasks_list),
            'concurrent_reads_enabled': None,
            'physical_input_serialized': None,
            'uncertain_write_auto_replay': False
        }
    @app.post('/supervisor/soak-run')
    async def supervisor_soak_run():
        return supervisor.run_soak_qualification()
    @app.get('/release/readiness')
    async def release_readiness():
        tasks_list = engine.history()
        verified = sum(1 for t in tasks_list if t.get('status') == 'completed' and t.get('task_record', {}).get('outcome', {}).get('requested_satisfied') is True)
        return {
            'release': '0.45.0',
            'status': 'blocked',
            'milestones_implemented': 'Under recovery audit; live qualification pending',
            'verified_tasks_count': verified,
            'total_tasks_count': len(tasks_list),
            'security_redaction': 'enabled',
            'rollback_safe_migrations': None
        }
    @app.post('/release/support-bundle')
    async def release_support_bundle(body:dict|None=None):
        return pilot.export_redacted_support_bundle(body)
    async def _legacy_support_bundle(body:dict|None=None):
        import re
        raw = json.dumps({
            'release': '0.45.0',
            'diagnostics': engine.diagnostics.export(),
            'tasks_summary': [{'id': t['id'], 'status': t['status'], 'revision_id': t.get('task_record', {}).get('revision_id')} for t in engine.history()[:20]],
            'sample_redaction_check': (body or {}).get('sample_secret', '')
        })
        redacted = re.sub(r'(?:sk-[A-Za-z0-9_-]{12,}|gsk_[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,})', '[REDACTED_SECRET]', raw)
        return json.loads(redacted)
    @app.get('/knowledge/packs')
    async def get_knowledge_packs(project:str|None=None):
        return live_tools.knowledge.list_project_packs(project)
    @app.post('/knowledge/packs')
    async def post_knowledge_packs(body:dict):
        return live_tools.knowledge.ingest_project_pack(
            body.get('project','General'),
            body.get('title',''),
            body.get('text',''),
            body.get('version',1),
            body.get('source_url','owner://project-pack')
        )
    @app.post('/work-memory/{id}/edit')
    async def post_work_memory_edit(id:str,body:dict):
        return live_tools.memory.edit(id, body.get('title',''), body.get('text',''), body.get('project'))
    @app.get('/skills')
    async def get_skills_status():
        return live_tools.learning.status()
    @app.get('/folders')
    async def get_enabled_folders():
        return engine.tools.files.list_enabled_roots()
    @app.post('/folders')
    async def post_enabled_folder(body:dict):
        folder = body.get('path','')
        enabled = body.get('enabled',True)
        return engine.tools.files.add_enabled_root(folder, enabled)
    @app.post('/files/duplicates')
    async def post_file_duplicates(body:dict):
        folder = body.get('folder','')
        return await engine.tools.files.detect_all_duplicates(folder)
    @app.post('/files/inspect')
    async def post_files_inspect(body:dict):
        raw_folder = (body.get('folder') or 'Workspace').strip()
        if not raw_folder or raw_folder.lower() == 'workspace':
            target_path = str(engine.tools.workspace)
        elif not Path(raw_folder).is_absolute():
            target_path = str((engine.tools.root / raw_folder).resolve())
        else:
            target_path = raw_folder
        return engine.tools.files.inspect(target_path, offset=int(body.get('offset', 0)), limit=int(body.get('limit', 100)))
    @app.post('/files/execute')
    async def post_files_execute(body:dict):
        act = str(body.get('action', '')).strip()
        raw_src = str(body.get('source_path') or body.get('folder') or 'Workspace').strip()
        raw_dst = str(body.get('destination_path') or '').strip()
        def _resolve_p(val):
            if not val: return ''
            if val.lower() == 'workspace': return str(engine.tools.workspace)
            p = Path(val)
            return str(p if p.is_absolute() else (engine.tools.workspace / p).resolve())
        src_p = _resolve_p(raw_src)
        dst_p = _resolve_p(raw_dst)
        mapped = {'move_or_rename': 'move', 'recycle_file': 'recycle', 'organize': 'organize'}.get(act, act)
        plan = engine.tools.files.prepare(mapped, src_p, dst_p, str(body.get('text', '')))
        if body.get('execute', True) and (mapped != 'recycle' or body.get('confirm') is True):
            return await engine.tools.files.execute(plan['id'])
        return plan
    @app.post('/windows/action')
    async def post_windows_action(body:dict):
        act = str(body.get('action', 'list_windows')).strip()
        win_title = str(body.get('window_title', '')).strip()
        ctrl_ref = str(body.get('control_ref', '')).strip()
        if act == 'list_windows':
            return {'windows': engine.tools.windows()[1]}
        if act == 'minimize_window':
            return await engine.tools.window_action('window.minimize', win_title)
        if act == 'observe_window':
            target = win_title
            if not target.startswith('hwnd:'):
                _, rows = engine.tools.windows()
                matches = [r for r in rows if win_title.casefold() in r['title'].casefold()]
                if not matches:
                    raise ValueError(f'WINDOW_NOT_FOUND: No open window matching "{win_title}".')
                row = matches[0]
                target = f"hwnd:{row['handle']}:{row['pid']}"
            return await engine.tools.desktop.run('desktop.observe', target)
        tool_map = {'click_control': 'desktop.click', 'fill_control': 'desktop.fill', 'send_key': 'desktop.key'}
        if act in tool_map:
            val = str(body.get('text') if act == 'fill_control' else body.get('key', ''))
            return await engine.tools.desktop.run(tool_map[act], ctrl_ref, val)
        raise ValueError(f'UNSUPPORTED_WINDOW_ACTION: {act}')
    @app.get('/guidance/annotations')
    async def get_guidance_annotations():
        return supervisor.list_annotations()
    @app.post('/guidance/annotate')
    async def post_guidance_annotate(body:dict):
        return supervisor.save_annotation(body)
    @app.get('/research/browser-status')
    async def research_browser_status():
        control = engine.tools.control
        return {
            'route': 'playwright',
            'profile': 'AgentControlProfile',
            'session_id': control.session_id,
            'running': bool(control.context),
            'tabs': len(control.tabs) if control.context else 0,
            'note': 'Dedicated agent profile isolated from personal Chrome.'
        }
    @app.post('/research/browser-read')
    async def research_browser_read(body:dict):
        url = body.get('url','')
        max_chars = int(body.get('max_chars', 16000))
        from .web_research import read_page_in_agent_browser
        return await read_page_in_agent_browser(engine.tools.control, url, max_chars)
    @app.post('/research/save-report')
    async def research_save_report(body:dict):
        topic = body.get('topic','General Research')
        sources = body.get('sources',[])
        unavailable = body.get('unavailable_sources',[])
        summary = body.get('summary','')
        from .web_research import save_workspace_research_report
        return save_workspace_research_report(engine.tools.workspace, topic, sources, unavailable, summary)
    @app.get('/task-state')
    async def task_state():return {'task':engine.active_task(),**engine.task_context()}
    @app.get('/tasks/{id}/reconciliation')
    async def task_reconciliation(id:str):return engine.reconciliation_view(id)
    @app.post('/tasks/{id}/reconcile')
    async def task_reconcile(id:str,body:dict):
        if set(body)!={'snapshot','decision'}:raise ValueError('INVALID_RECOVERY_DECISION: Supply only snapshot and decision.')
        return engine.reconcile(id,snapshot=body['snapshot'],decision=body['decision'])
    @app.post('/tasks/{id}/focus')
    async def task_focus(id:str):
        engine.focus(id);return {'task':engine.get(id)}
    @app.post('/tasks/{id}/resume-handoff')
    async def task_resume_handoff(id:str):
        return engine.resume_handoff(id)
    @app.post('/tasks/{id}/reconcile-write')
    async def task_reconcile_write(id:str, body:dict):
        step_index = int(body.get('step_index', 0))
        observed_state = str(body.get('observed_state', ''))
        return engine.reconcile_write(id, step_index=step_index, observed_state=observed_state)
    @app.post('/tasks/{id}/resume-fixture')
    async def fixture_resume(id:str):return engine.resume_fixture(id)
    @app.post('/demo/persistence')
    async def persistence_fixture():return engine.create_fixture()
    @app.get('/tasks')
    async def tasks():return engine.history()
    @app.get('/tasks/{id}')
    async def task(id:str):return engine.get(id)
    @app.post('/tasks/propose')
    async def task_propose(body:dict):
        allowed={'text','model','chat_id','turn_id','modality','plan'}
        if not isinstance(body,dict) or set(body)-allowed:raise ValueError('INVALID_ARGUMENTS: Unsupported task proposal fields.')
        try:
            return await engine.propose_task(
                body.get('text',''),
                body.get('model','auto'),
                chat_id=body.get('chat_id'),
                turn_id=body.get('turn_id'),
                modality=body.get('modality','text'),
                plan=body.get('plan')
            )
        except asyncio.CancelledError:raise HTTPException(409,'Task planning stopped.')
        except (httpx.HTTPError,KeyError):raise HTTPException(503,'Could not prepare task plan. Use a workspace/browser instruction or confirm Ollama is running.')
    @app.post('/plan')
    async def plan(body:Prompt):
        try:return await engine.plan(body.text,body.model)
        except asyncio.CancelledError:raise HTTPException(409,'Planning stopped.')
        except (httpx.HTTPError,KeyError):raise HTTPException(503,'Ollama could not create a plan. Confirm the selected model is installed and running.')
    @app.post('/tasks/{id}/revise')
    async def task_revise(id:str,body:dict):
        if set(body)!={'revision_id','goal','plan'}:raise ValueError('INVALID_PLAN: Supply revision_id, goal and plan only.')
        return engine.revise_review(id,expected_revision=body['revision_id'],goal=body['goal'],plan=body['plan'])
    @app.post('/tasks/{id}/approve')
    async def approve(id:str,body:dict):
        if set(body)!={'revision_id'} or not isinstance(body['revision_id'],str):raise ValueError('STALE_TASK_REVISION: Refresh and review the plan before approving.')
        return engine.start(id,expected_revision=body['revision_id'])
    # async endpoint is essential: create_task must run on the event loop.
    @app.post('/stop')
    async def stop():
        if chatgpt.session:await chatgpt.end(chatgpt.session['id'])
        await engine.stop();return {'stopped':True}
    @app.post('/demo/{kind}')
    async def demo(kind:str):
        if engine.planning or (engine.runner and not engine.runner.done()):raise ValueError('A task is active.')
        if kind=='sandbox':return engine.prepare_sandbox()
        if kind=='folder':
            name='Demo-'+secrets.token_hex(3)
            plan=Plan(summary='Create a new demo folder, write a text file, then read it back.',steps=[{'tool':'folder.create','target':name},{'tool':'file.write','target':name+'/hello.txt','text':'Hello from PC Voice Agent.'},{'tool':'file.read','target':name+'/hello.txt'}])
        elif kind=='browser':plan=Plan(summary='Open example.com in the independent background browser and read the page.',steps=[{'tool':'browser.open','target':'https://example.com'},{'tool':'browser.read'}])
        else:raise ValueError('Unknown demo.')
        return engine.save_plan(plan,'Built-in '+kind+' demo','demo')
    @app.post('/minimize')
    async def minimize(body:Prompt):
        return engine.save_plan(Plan(summary='Minimise exactly this selected window.',steps=[{'tool':'window.minimize','target':body.text}]),'Minimise '+body.text,'demo')
    @app.post('/chat-scope')
    async def chat_scope(body:dict):
        if conversations.active or chatgpt.session:raise ValueError('CHAT_BUSY: End the active provider session first.')
        return live_tools.chat_scope.switch(body.get('chat_id'))
    @app.post('/live/start')
    async def live_start(body:dict|None=None):
        if conversations.active:raise ValueError('End the Ollama voice session first.')
        return live_tools.start(desktop=(body or {}).get("desktop") is True,direct=True,structured=True,intent_gate=True,chat_memory=(body or {}).get('chat_memory'),research_model=(body or {}).get('research_model'))
    @app.get('/live/{id}/approval-context')
    async def approval_context(id:str):return live_tools.approval_context(id)
    @app.get('/live/{id}/site-approval-context')
    async def site_approval_context(id:str):
        from .site_permission import approval_context
        return approval_context(live_tools,id)
    @app.post('/live/{id}/site-approval-decision')
    async def site_approval_decision(id:str,body:dict):
        from .site_permission import record_decision
        return record_decision(live_tools,id,body)
    @app.post('/live/{id}/input')
    async def live_input(id:str,body:LiveInput):return live_tools.input(id,body.text,body.turn_id)
    @app.post('/live/{id}/tool')
    async def live_tool(id:str,body:LiveToolCall,request:Request):return await live_tools.tool(id,body.call_id,body.name,body.args,request_id=getattr(request.state,'request_id',None))
    @app.post('/live/{id}/cancel')
    async def live_cancel(id:str):return await live_tools.cancel(id)
    @app.post('/live/{id}/end')
    async def live_end(id:str):return await live_tools.end(id)
    @app.post('/conversations')
    async def conversation_start(body:Prompt):
        if live_tools.active:raise ValueError('End the Gemini session first.')
        return conversations.start(body.model)
    @app.post('/conversations/{id}/turn')
    async def conversation_turn(id:str,body:Turn):
        try:return await conversations.turn(id,body.text)
        except asyncio.CancelledError:raise HTTPException(409,'Conversation turn stopped.')
        except httpx.HTTPError:raise HTTPException(503,'Ollama conversation failed. Check the model and retry.')
    @app.post('/conversations/{id}/end')
    async def conversation_end(id:str):return await conversations.end(id)
    @app.post('/voice')
    async def voice(request:Request):
        nonlocal whisper
        input_language=request.headers.get('X-Speech-Language',speech_settings.language)
        if input_language not in ['auto','en','ur']:raise ValueError('Unsupported recognition language.')
        purpose=request.headers.get('X-Speech-Purpose','final')
        if purpose not in ['final','preview','activity']:raise ValueError('Unsupported recognition purpose.')
        if purpose=='activity':
            pcm=bytearray()
            async for block in request.stream():
                pcm.extend(block)
                if len(pcm)>32000:raise HTTPException(413,'Voice activity window is too large.')
            stream_id=request.headers.get('X-Voice-Session')
            if not stream_id and len(pcm)!=32000:raise ValueError('Invalid voice activity window.')
            try:
                from .voice_activity import detect_activity, detect_stream
                if stream_id:return await asyncio.to_thread(detect_stream,bytes(pcm),stream_id,int(request.headers.get('X-Voice-Sequence','-1')))
                return await asyncio.to_thread(detect_activity,bytes(pcm))
            except (ImportError,RuntimeError,OSError):return {'available':False,'last_speech_sample':0}
        speech_started=time.perf_counter()
        model=root/'SpeechModel'
        if not (model/'model.bin').exists():raise HTTPException(409,'Run Setup-Voice.ps1 first to install local speech recognition.')
        if purpose=='preview' and voice_lock.locked():return {'text':'','needs_repeat':True,'reason':'Caption recognizer busy.'}
        async with voice_lock:
            path=None
            try:
                with tempfile.NamedTemporaryFile(dir=root,suffix='.webm',delete=False) as f:
                    path=Path(f.name);size=0
                    async for block in request.stream():
                        size+=len(block)
                        if size>8*1024*1024:raise HTTPException(413,'Voice recording exceeds the eight-MiB buffer limit.')
                        f.write(block)
                if size==0:raise ValueError('Empty recording.')
                def transcribe():
                    nonlocal whisper
                    from faster_whisper import WhisperModel
                    preparing=time.perf_counter()
                    prepared=prepare_audio(str(path),event_directory=root/'SoundEvents',preview=purpose=='preview')
                    prepared['metrics']['prepare_seconds']=round(time.perf_counter()-preparing,3)
                    if prepared['empty']:return {**assess_segments([],purpose=purpose),'language':input_language,'needs_repeat':True,'reason':'No clear audio was captured. Please record your instruction again.','audio':prepared['metrics']}
                    loading=time.perf_counter()
                    if whisper is None:
                        import os as _os
                        try:threads=max(4,min(12,int(_os.environ.get('PCVA_WHISPER_THREADS') or (_os.cpu_count() or 8)//2)))
                        except ValueError:threads=4
                        cfg_file=model/'config.json'
                        if cfg_file.exists() and not (model/'preprocessor_config.json').exists():
                            try:
                                cfg_txt=cfg_file.read_text(encoding='utf-8')
                                if '"num_mel_bins": 128' in cfg_txt or '"n_mels": 128' in cfg_txt:
                                    (model/'preprocessor_config.json').write_text('{"feature_size": 128}',encoding='utf-8')
                            except Exception:pass
                        whisper=WhisperModel(str(model),device='cpu',compute_type='int8',cpu_threads=threads)
                    prepared['metrics']['model_load_seconds']=round(time.perf_counter()-loading,3)
                    decoding=time.perf_counter()
                    opts=transcription_options(purpose)
                    units=prepared.get('units') or [prepared['audio']]
                    segments=[];detected=None if input_language=='auto' else input_language
                    for i,u in enumerate(units):
                        segs,info=whisper.transcribe(u,language=detected,**opts)
                        detected=getattr(info,'language','en') or detected
                        offset=(prepared.get('unit_ranges') or [{'start':0} for _ in units])[i]['start']
                        segments.extend(offset_segments(segs,offset))
                    prepared['metrics']['decode_seconds']=round(time.perf_counter()-decoding,3)
                    result=assess_segments(segments,purpose=purpose,events=prepared.get('events'),speech_spans=prepared.get('speech_spans'))
                    return {**result,'language':detected,'audio':prepared['metrics']}
                work=asyncio.create_task(asyncio.to_thread(transcribe))
                try:result=await asyncio.shield(work)
                except asyncio.CancelledError:
                    # Keep the model lock/file until its worker actually finishes.
                    await work
                    raise
                engine.diagnostics.add('transcription',seconds=time.perf_counter()-speech_started,language=result['language'],needs_repeat=result['needs_repeat'],purpose=purpose,**{k:v for k,v in result.get('audio',{}).items() if k in ['duration_seconds','decoded_seconds','unit_count','flagged_event_count','event_detector','prepare_seconds','model_load_seconds','decode_seconds','speech_span_count']})
                return result
            except ImportError:raise HTTPException(409,'Run Setup-Voice.ps1 to install speech dependencies.')
            except HTTPException:raise
            except Exception as e:raise HTTPException(503,'Local speech recognition failed: '+str(e))
            finally:
                if path:path.unlink(missing_ok=True)
    return app
