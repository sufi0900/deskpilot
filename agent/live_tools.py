from pathlib import Path
import secrets,json
from .contracts import Plan

class LiveTools:
    """Gemini requests tools; this local engine validates and executes them."""
    def __init__(self,engine):
        self.engine=engine;self.active=None;self.chatgpt_provider=None
        from .task_brief import TaskBrief
        self.task_brief=TaskBrief(engine.db)
        from .foundation import Foundation
        self.foundation=Foundation(engine.db)
        from .knowledge import Knowledge
        self.knowledge=Knowledge(engine.db)
        from .learning import Learning
        self.learning=Learning(engine.db,self.foundation)
        from .communication import Communication
        self.communication=Communication(engine)
        from .qualification import Qualification
        self.qualification=Qualification(engine.db)
        from .form_tasks import FormTasks
        self.form_tasks=FormTasks(engine)
        from .browser_workflow import BrowserWorkflow
        self.browser_workflow=BrowserWorkflow(engine)
        from .gmail_connector import GmailConnector
        from .service_routes import ServiceRoutes
        self.gmail=GmailConnector(engine);self.service_routes=ServiceRoutes(self.gmail)
        from .controlled_forms import ControlledForms
        self.controlled_forms=ControlledForms(engine,self.form_tasks)
        from .work_memory import WorkMemory
        self.memory=WorkMemory(engine.root)
        try:self.context=self.memory.load_context()
        except (ValueError,OSError):self.context={'requests':[],'tools':[]}
        from .chat_scope import ChatScope
        self.chat_scope=ChatScope(self)
        scoped=engine.db.execute('SELECT data FROM chat_scopes WHERE id=?',(self.chat_scope.id,)).fetchone()
        if scoped:self.context=json.loads(scoped[0]).get('context',{'requests':[],'tools':[]})
        elif self.chat_scope.id!='0'*24:self.context={'requests':[],'tools':[]}
    def start(self,desktop=False,direct=False,structured=False,chat_memory=None,intent_gate=False,research_model=None):
        if chat_memory is not None and (not isinstance(chat_memory,dict) or chat_memory.get('chat_id')!=self.chat_scope.id or len(json.dumps(chat_memory,ensure_ascii=False))>8000):raise ValueError('INVALID_ARGUMENTS: Conversation memory scope or size is invalid.')
        e=self.engine
        if self.active or e.planning or (e.runner and not e.runner.done()):raise ValueError('End the active session/task first.')
        self.active={'id':secrets.token_hex(12),'pending':None,'input':'','folder':None,'calls':{},'revision':0,'pending_revision':0,'request':'','turn':0,'pending_turn':0,'prepared_files':{},'chrome_confirmation':None,'pc_folder':None,'desktop':desktop,'direct':direct,'owner_requests':[],'conversation_goal':None,'structured':structured,'chat_memory':chat_memory,'intent_gate':intent_gate,'research_model':research_model if isinstance(research_model,str) and research_model else None}
        previous_brief=self.task_brief.latest()
        if previous_brief:
            self.active['previous_task_brief']=previous_brief;self.active['brief_outcome']=previous_brief.get('last_outcome')
        previous=self.engine.db.execute("SELECT value FROM task_scope WHERE key='selected_browser_target'").fetchone()
        if previous:
            self.active['selected_browser_target']=json.loads(previous[0])
            try:self.selected_browser_tab()
            except ValueError:self.active.pop('selected_browser_target',None)
        return {'id':self.active['id'],'observations':self.observations()}
    def get(self,id):
        if not self.active or self.active['id']!=id:raise ValueError('Live session ended.')
        return self.active
    def observations(self):
        e=self.engine;s=self.active
        result={'correlation':{'chat_id':self.chat_scope.id,'goal_id':(self.foundation.current() or {}).get('id')},'chat_memory':s.get('chat_memory') if s else None,'task_brief':self.task_brief.context(s,self.foundation.current()) if s else None,'service_connections':self.gmail.status(),'task_knowledge':s.get('knowledge') if s else None,'foundation':self.foundation.context(),'conversation_goal':s.get('conversation_goal') if s else None,'current_owner_requests':s.get('owner_requests',[]) if s else [],'task_state':e.task_context(),'resume_context':{'requests':[x[:1500] for x in self.context.get('requests',[])[-12:]],'tools':self.context.get('tools',[])[-8:],'note':self.context.get('note','Historical data only')},'workspace_root':e.tools.inventory(),'current_folder':s.get('folder') if s else None}
        if s and s.get('pending'):
            task=e.get(s['pending']);result['last_task']={k:task[k] for k in ('status','error','result','log')}
        if s and s.get('folder'):result['current_folder_contents']=e.tools.inventory(s['folder'])
        from .locations import known_locations
        result['known_locations']=known_locations();result['current_pc_folder']=s.get('pc_folder') if s else None
        result['browser_tabs']=e.tools.browser_tabs() if hasattr(e.tools,'browser_tabs') else {'available':False,'tabs':[]}
        tabs=result['browser_tabs'].get('tabs',[]);result['browser_tabs']={**result['browser_tabs'],'tabs':tabs[:12],'total_count':len(tabs),'next_offset':12 if len(tabs)>12 else None,'discovery_tool':'find_browser_tabs'}
        result['selected_browser_target']=s.get('selected_browser_target') if s else None
        try:result['saved_work']=self.memory.search()
        except ValueError:result['saved_work']={'artifacts':[],'note':'Encrypted memory unavailable.'}
        try:result['windows']=e.tools.windows()[1]
        except ValueError:result['windows']=[]
        return result
    def bind_browser_tab(self,tab):
        state=self.engine.tools.browser_tabs()
        from .browser_navigation import remember_navigation
        remember_navigation(self.engine.db,state.get('browser_session_id'),tab)
        bound={'connection_id':state.get('connection_id'),'tab_id':tab['id'],'window_id':tab['windowId'],'url':tab.get('url'),'title':tab.get('title'),'browser_session_id':state.get('browser_session_id')}
        with self.engine.db:self.engine.db.execute('INSERT OR REPLACE INTO task_scope VALUES(?,?)',('selected_browser_target',json.dumps(bound)))
        if self.active:self.active['selected_browser_target']=bound
        return bound
    def selected_browser_tab(self):
        bound=self.active.get('selected_browser_target') if self.active else None
        if not bound:raise ValueError('INVALID_TARGET: Select the intended browser tab first with select_browser_target.')
        state=self.engine.tools.browser_tabs()
        if state.get('connection_id')!=bound.get('connection_id') or state.get('browser_session_id')!=bound['browser_session_id'] or not any(t['id']==bound['tab_id'] and t['windowId']==bound['window_id'] and t.get('url')==bound['url'] for t in state.get('tabs',[])):raise ValueError('INVALID_TARGET: The selected tab navigated, closed or changed session. Discover again.')
        return bound
    def input(self,id,text,turn_id=None):
        s=self.get(id)
        if turn_id is not None and turn_id<s['turn']:raise ValueError('Old voice input rejected.')
        s['turn']=s['turn']+1 if turn_id is None else turn_id
        s['input']=text[-16000:];s['revision']+=1
        from .task_status import is_status_question,status_report
        s['status_only']=is_status_question(s['input'])
        s['status_report']=status_report(self) if s['status_only'] else None
        self.foundation.capture(id,s['turn'],s['input'])
        s['owner_requests']=(s.get('owner_requests',[])+[{'turn':s['turn'],'text':s['input']}])[-12:]
        self.engine.db.execute('INSERT OR REPLACE INTO task_scope VALUES(?,?)',('conversation_goal',json.dumps({'goal':s.get('conversation_goal'),'owner_requests':s['owner_requests']})));self.engine.db.commit()
        self.engine.diagnostics.audit.add('turn.input',chat_id=self.chat_scope.id,session_id=id,turn_id=s['turn'],goal_id=(self.foundation.current() or {}).get('id'),context_fingerprint=self.engine.diagnostics.audit.fingerprint(s['input']))
        self.context['requests']=(self.context.get('requests',[])+[s['input']])[-20:]
        self.persist_context();self.task_brief.save(s,self.foundation.current());return {'saved':True,'status_report':s.get('status_report'),'task_brief':self.task_brief.context(s,self.foundation.current())}
    def persist_context(self):
        self.context['note']='Historical owner requests and observed outcomes only. Do not replay actions; inspect current state before continuing when the owner asks.'
        self.chat_scope.persist()
        try:self.memory.save_context(self.context)
        except (ValueError,OSError):pass
    def remember_result(self,name,result):
        task=result.get('task',{})
        goal=self.foundation.current()
        self.foundation.experience(goal['id'] if goal else None,name,task.get('status',result.get('status','returned')),result.get('errorCode'))
        self.engine.diagnostics.add('tool.result',tool=name,status=task.get('status',result.get('status','returned')),task_id=task.get('id'),artifact_id=result.get('artifact',{}).get('artifact_id'))
        row={'name':name,'status':task.get('status','returned'),'error_code':task.get('error_code'),'actions':[{'tool':x.get('tool'),'target':x.get('target'),'status':x.get('status'),'saved_artifact':x.get('saved_artifact')} for x in task.get('log',[])]}
        self.context['tools']=(self.context.get('tools',[])+[row])[-20:];self.persist_context()
    def approval_context(self,id):
        s=self.get(id)
        if not s['pending']:raise ValueError('No pending plan.')
        task=self.engine.get(s['pending'])
        return {'task_id':task['id'],'plan':task['plan'],'input':s['input'],'request':s['request'],'revision':s['revision'],'eligible':task['status']=='review' and s['revision']>s['pending_revision'] and s['turn']>s['pending_turn']}
    async def run(self,s,task):
        intent=self.foundation.current()
        if intent:task['intent_goal_id']=intent['id'];self.engine.store(task)
        self.communication.track(task['id'])
        self.engine.start(task['id']);await self.engine.runner
        self.get(s['id']);task=self.engine.get(task['id'])
        for item in task['log']:
            if item['status']=='completed' and item['tool']=='chrome.select':
                tab=next((t for t in self.engine.tools.browser_tabs().get('tabs',[]) if str(t['id'])==str(item['target'])),None)
                if tab:self.bind_browser_tab(tab)
            if item['status']=='completed' and item['tool'] in ('pc.open_folder','pc.open_known'):s['pc_folder']=item['output']['path']
            if item['status']=='completed' and item['tool'] in ('folder.create','file.write'):
                from pathlib import PurePosixPath
                s['folder']=item['target'] if item['tool']=='folder.create' else str(PurePosixPath(item['target']).parent)
                if s['folder']=='.':s['folder']=''
        for item in task['log']:
            if item['status']=='completed' and item['tool']=='image.inspect':s.setdefault('inspected_images',set()).add(item.get('output',{}).get('image_path',''))
            if item['status']!='completed' or item['tool'] not in ('chrome.read','chrome.draft','chrome.compose','chrome.edit'):continue
            content=item.get('output',{}).get('content',{});text=content.get('draft',content.get('text',''))
            if not isinstance(text,str) or not text.strip():continue
            output=item['output'];tab=next((t for t in self.engine.tools.browser_tabs().get('tabs',[]) if t['id']==output.get('tab_id')),{})
            try:
                saved=self.memory.save(tab.get('title') or content.get('label') or 'Browser work',text,kind='browser-read' if item['tool']=='chrome.read' else 'editor-version',source=tab.get('url',''),task_id=task['id'],completeness=content.get('note','Loaded editor text or bounded DOM excerpt'))
                item['saved_artifact']=saved
            except ValueError:task['memory_note']='This result was not saved: encrypted memory unavailable.'
        self.engine.store(task)
        return {'task':task,'observations':self.observations()}
    async def tool(self,id,call_id,name,args,request_id=None):
        s=self.get(id);origin=s['turn'];meta={'chat_id':self.chat_scope.id,'session_id':id,'turn_id':origin,'call_id':call_id,'tool':name,'request_id':request_id,'goal_id':(self.foundation.current() or {}).get('id')}
        self.engine.diagnostics.audit.add('tool.requested',**meta,argument_keys=list(args) if isinstance(args,dict) else [])
        try:
            result=await self._audited_tool(id,call_id,name,args,request_id)
            self.engine.diagnostics.audit.add('tool.outcome',**meta,task_id=(result.get('task') or {}).get('id'),operation_id=result.get('operation_id'),status=result.get('status') or (result.get('task') or {}).get('status','returned'),error_code=result.get('errorCode'),evidence_keys=list(result.get('evidence') or {}))
            return result
        except BaseException as error:
            code=str(error).split(':')[0];self.engine.diagnostics.audit.add('tool.rejected',**meta,status='failed',error_code=code if code.isupper() and len(code)<80 else type(error).__name__)
            raise
    async def _audited_tool(self,id,call_id,name,args,request_id=None):
        s=self.get(id)
        try:
            result=await self._tool(id,call_id,name,args,request_id)
        except ValueError as error:
            if name!='classify_owner_turn':self.task_brief.save(s,self.foundation.current(),{'status':'blocked','errorCode':str(error).split(':')[0],'message':str(error)})
            raise
        if result.get('conversation_gate'):return result
        if name=='click_browser_control' and any(x.get('tool')=='chrome.act' for x in result.get('task',{}).get('log',[])):s['last_click_attempt']=[s['turn'],args.get('tab_id'),args.get('label')]
        if result.get('task',{}).get('status')=='dispatched' and any(x.get('tool')=='chrome.act' for x in result['task'].get('log',[])):
            result['next_step']='The click was dispatched once, not failed. Call wait_browser_result on the same tab with expected result text and up to 60 seconds. Do not repeat the click. Then read/report the held requested result.'
            result['message']='The click was sent; the result still needs checking.'
        challenge=next((x.get('output',{}).get('content',{}) for x in result.get('task',{}).get('log',[]) if x.get('output',{}).get('content',{}).get('human_verification',{}).get('present')),None)
        if challenge or result.get('task',{}).get('error_code')=='HUMAN_VERIFICATION_REQUIRED':
            from .browser_wait import human_handoff
            result={**result,**human_handoff(challenge or {})}
        if result.get('errorCode')=='HUMAN_VERIFICATION_REQUIRED':s['human_handoff_turn']=s['turn']
        if name=='report_browser_result' and result.get('result_observed'):
            state=self.engine.tools.browser_tabs();tab=next((t for t in state.get('tabs',[]) if t['id']==args.get('tab_id')),None)
            if tab:
                from .browser_navigation import remember_navigation
                remember_navigation(self.engine.db,state.get('browser_session_id'),tab)
        from .activity_sources import activity_sources
        needs_tabs=name in ('report_browser_result','wait_browser_result') or any(x.get('tool')=='chrome.read' for x in result.get('task',{}).get('log',[]))
        result['activity_sources']=activity_sources(name,result,self.engine.tools.browser_tabs().get('tabs',[]) if needs_tabs else [])
        if not result.get('status_only') and name not in ('publish_assistant_text','search_task_knowledge','inspect_task_foundation'):self.task_brief.save(s,self.foundation.current(),result)
        return {**result,'task_brief':self.task_brief.context(s,self.foundation.current())}
    async def _tool(self,id,call_id,name,args,request_id=None):
        from .tool_policy import validate_tool
        validate_tool(name,args)
        s=self.get(id)
        if s.get('status_only'):return s['status_report']
        from .turn_decision import gate,classify
        if name=='classify_owner_turn':
            signature=json.dumps({'name':name,'args':args},sort_keys=True)
            signatures=s.setdefault('call_signatures',{})
            if call_id in signatures and signatures[call_id]!=signature:raise ValueError('INVALID_ARGUMENTS: Call ID reuse differs from the original decision.')
            signatures[call_id]=signature
            if call_id in s['calls']:
                cached=s['calls'][call_id]
                if cached.get('turn')!=s['turn']:raise ValueError('INTENT_SOURCE_REQUIRED: Old decisions do not authorize a new turn.')
                return cached
            decision=classify(s,args)
            self.engine.diagnostics.audit.add('turn.decision',chat_id=self.chat_scope.id,session_id=id,turn_id=s['turn'],status=decision['kind'])
            result={'conversation_gate':True,'status':'classified','kind':decision['kind'],'turn':s['turn'],'next_step':'Continue authorized work using fresh targets and normal verification.' if decision['kind']=='action' else 'Answer the current owner question naturally in the selected reply language. No PC or browser action is authorized.'}
            s['calls'][call_id]=result;return result
        blocked=gate(s,name)
        if blocked:return blocked
        from .site_permission import compatibility_blocker
        permission_block=compatibility_blocker(self,s,name,args)
        if permission_block:return permission_block
        if name=='click_browser_control' and s.get('last_click_attempt')==[s['turn'],args.get('tab_id'),args.get('label')]:return {'status':'uncertain','errorCode':'RECONCILIATION_REQUIRED','message':'That click was already attempted. I need to inspect its result before another submission; I have not clicked it again.','next_step':'Use wait_browser_result or a fresh page read. Do not repeat the initiating click automatically.'}
        signature=json.dumps({'name':name,'args':args},sort_keys=True)
        signatures=s.setdefault('call_signatures',{})
        if call_id in signatures and signatures[call_id]!=signature:
            raise ValueError('INVALID_ARGUMENTS: A call ID cannot be reused with different arguments.')
        signatures[call_id]=signature
        if s.get('human_handoff_turn')==s['turn']:
            from .browser_wait import human_handoff
            return human_handoff({})
        if call_id in s['calls']:return s['calls'][call_id]
        self.engine.diagnostics.add('tool.started',tool=name,session_id=id,call_id=call_id,turn=s['turn'],request_id=request_id)
        if len(s['calls'])>=200:raise ValueError('Session tool limit reached. Start a new session.')
        if s.get('waiting_turn') is not None and s['turn']<=s['waiting_turn'] and not (name=='confirm_site_interaction' and s.get('site_consent')):
            if s.get('site_consent'):return {'conversation_gate':True,'status':'waiting_for_owner','next_step':'Wait for the owner reply to the exact website permission question. Do not perform another action or repeat the question.'}
            return {'status':'waiting','interaction_state':'waiting_for_owner','message':'Wait for the owner answer. Do not perform another action or repeat the question.'}
        if name in ('request_site_interaction','confirm_site_interaction'):
            from . import site_permission
            result=site_permission.request(self,s,args['tab_id']) if name=='request_site_interaction' else await site_permission.confirm(self,s,args['request_id'])
            s['calls'][call_id]=result;return result
        if name=='gather_online_information':
            if not self.chatgpt_provider or not self.chatgpt_provider.status().get('connected'):
                result={'status':'failed','errorCode':'RESEARCH_UNAVAILABLE','message':'Online research isn\u2019t connected yet. Connect ChatGPT in Settings to enable it; I will not guess instead.'}
            else:
                model=s.get('research_model')
                if not model:
                    result={'status':'failed','errorCode':'RESEARCH_MODEL_REQUIRED','message':'Select a ChatGPT model in Settings to enable online research.'}
                else:
                    from .web_research import gather
                    try:
                        found=await gather(self.chatgpt_provider,model,args.get('question',''))
                        result={'status':'completed','message':found['reply'],'citations':found['citations'],'searches':found.get('web_search_calls',0)}
                    except ValueError as e:
                        result={'status':'failed','errorCode':str(e).split(':')[0],'message':str(e)}
            s['calls'][call_id]=result;return result
        if name=='navigate_browser':
            from .browser_navigation import BrowserNavigation
            if s.get('intent_turn')!=s['turn']:
                held=self.foundation.current() or {}
                continuation=bool(args.get('choice') and s.get('navigation_choices') and held.get('target_context')=='browser_navigation')
                transition='continue' if continuation else 'new'
                mode='create' if args.get('action')=='open_new' else 'read' if args.get('action') in ('list','reconcile_open') else 'select'
                self.foundation.record(id,s['turn'],{'transition':transition} if continuation else {'transition':'new','goal':s['input'],'target_context':'browser_navigation','operations':[{'target':'browser_navigation','operation':mode}]})
                s['intent_turn']=s['turn'];s['intent_transition']=transition
            s['knowledge']=self.knowledge.search('browser navigation tab selection profile windows duplicates recovery','browser_navigation')
            result=await BrowserNavigation(self.engine).run(s,args)
            if result.get('selected_tab') and result.get('requested_satisfied'):
                result['selected_browser_target']=self.bind_browser_tab(result['selected_tab'])
            self.foundation.verify_navigation(result)
            result['navigation_guidance']=s['knowledge']
            s['calls'][call_id]=result;self.remember_result(name,result);return result
        if name=='find_task_context':
            from .task_recall import TaskRecall
            result=TaskRecall(self.foundation).find(args.get('query',''));s['calls'][call_id]=result;return result
        if name=='resume_task_context':
            from .task_recall import TaskRecall
            result=TaskRecall(self.foundation).resume(id,s['turn'],args['goal_id'])
            s['intent_turn']=s['turn'];s['intent_transition']='new';s['intent_goal_id']=result['goal']['id']
            s['calls'][call_id]=result;return result
        if name=='report_browser_result':
            import time
            packet=await self.engine.tools.chrome.run('read',str(args['tab_id']),json.dumps({'scope':'page'}))
            text=packet.get('content',{}).get('text','')
            normalize=lambda value:' '.join(str(value).split()).casefold()
            quotes=args['excerpts']
            from .result_report import observation_report,owner_query
            query=owner_query(s,self.foundation.current(),args.get('query',''))
            structured=observation_report(packet.get('content',{}),query,quotes,args.get('requested_columns',[]))
            from_table=bool(structured and structured.get('source') in ('table','empty_result'))
            if packet.get('content',{}).get('human_verification',{}).get('present') and not from_table and any(normalize(q) not in normalize(text) for q in quotes):
                from .browser_wait import human_handoff
                result=human_handoff(packet['content']);s['calls'][call_id]=result;return result
            if len(quotes)>4 or any(len(q)>400 for q in quotes) or not from_table and (not quotes or any(not q.strip() or normalize(q) not in normalize(text) for q in quotes)):raise ValueError('RESULT_NOT_GROUNDED: Each result excerpt must appear in a fresh read of this exact tab. Inspect the page; do not guess values.')
            result={'status':'observed','verified':True,'result_observed':True,'tab_id':args['tab_id'],'message':'Here’s what I can read from the page:\n'+ '\n'.join('• '+q for q in quotes),'evidence':{'kind':'fresh_page_excerpts','captured_at':time.time(),'tab_id':args['tab_id'],'browser_connection':self.engine.tools.chrome.session_identity(),'excerpts':quotes},'note':'Reports observed text only. Does not verify who caused it or any upload, send or deletion.'}
            if structured:
                if structured['complete']:s.pop('last_click_attempt',None)
                if from_table:result['evidence']={**result['evidence'],'kind':'fresh_no_results' if structured.get('source')=='empty_result' else 'fresh_table_row','fields':structured['fields'],'query':structured['query'],'excerpts':[]}
                result.update(message=structured['message'],speech_text=structured.get('speech_message'),report=structured,result_complete=structured['complete'])
            else:
                result.update(result_complete=False,message=result['message']+'\nThis is a page excerpt, not a verified full result row. I have not confirmed any missing metric or numeric score.',next_step='Read result_tables from a fresh page read and report the exact query row with its real column labels. Do not invent a score or treat a bare excerpt as task completion.')
            s['calls'][call_id]=result;return result
        if name=='wait_browser_result':
            from .browser_wait import wait_for_observation
            tab_id=args['tab_id'];adapter=self.engine.tools.chrome
            identity=adapter.session_identity()
            async def read():
                if adapter.session_identity()!=identity:raise ValueError('INVALID_TARGET: Browser connection changed during waiting.')
                return await adapter.run('read',str(tab_id),json.dumps({'scope':'page'}))
            result=await wait_for_observation(read,expected_text=args.get('expected_text',''),timeout_seconds=args.get('timeout_seconds',30))
            result['tab_id']=tab_id
            if result.get('condition_met'):
                s.pop('last_click_attempt',None)
                from .result_report import observation_report,owner_query
                query=owner_query(s,self.foundation.current(),args.get('query',''))
                report=observation_report(result['content'],query,[],args.get('requested_columns',[]))
                if report:
                    result.update(result_observed=True,result_complete=report['complete'],message=report['message'],speech_text=report.get('speech_message'),report=report,evidence={'kind':'fresh_no_results' if report['source']=='empty_result' else 'fresh_table_row','query':query,'fields':report['fields']})
                else:
                    result.update(result_observed=False,result_complete=False,message='The page is ready, but I still need to read the requested result before I can give you a report.',next_step='Read the exact query row or explicit no-results state and call report_browser_result. Page readiness alone does not complete the owner task. Do not recite footer or navigation text.')
            s['calls'][call_id]=result;return result
        if name=='fill_browser_field':
            if s.get('structured') and s.get('intent_turn')!=s['turn']:return {'status':'blocked','errorCode':'INTENT_REQUIRED','message':'Record the current owner instruction with record_task_intent, then continue. No approval question is needed.'}
            tab_id=args['tab_id'];adapter=self.engine.tools.chrome
            value=args['text']
            if args.get('value_kind')=='url':
                from .browser_wait import normalize_url_value
                value=normalize_url_value(value)
            before=await adapter.read_editor(tab_id,args['label'])
            result=await adapter.edit_editor(tab_id,before['editor_snapshot'],value,**({'validate_url':True} if args.get('value_kind')=='url' else {}))
            result.update(status='completed',requested_satisfied=True,message='The field now contains the requested value. I have not submitted it.',next_step='If submission was requested, discover its current control, click once, then use wait_browser_result for the expected result. A field edit is not the whole research task.')
            s['calls'][call_id]=result;return result
        if name=='publish_assistant_text':
            row=self.communication.deliver(args['text'],args.get('kind','text'),False,key='tool:'+id+':'+call_id)
            result={'status':'dispatched','delivery_id':row['id'],'message':'Visible content queued. Do not read code aloud or claim it was rendered until its delivery receipt is present.','next_step':'This is separate visible text delivery, not a PC action. Answer the current owner question naturally through the normal response in the selected reply language. Do not replace the answer with a dispatch, verification or delivery acknowledgement. Never use text delivery as evidence that a browser or PC action succeeded. Code stays silent.'}
            s['calls'][call_id]=result;return result
        if name=='inspect_learning_memory':
            result=self.learning.status();s['calls'][call_id]=result;return result
        if name=='propose_learning_candidate':
            result=self.learning.candidate(args);s['calls'][call_id]=result;return result
        if name=='record_task_intent':
            result=self.foundation.record(id,s['turn'],args)
            if args['transition']!='side_question':
                s['intent_turn']=s['turn'];s['intent_transition']=args['transition'];s['intent_goal_id']=result['goal']['id']
                s['knowledge']=self.knowledge.search(result['goal']['goal']+' '+' '.join(x['target']+' '+x['operation'] for x in result['goal']['operations']))
            result['knowledge']=s.get('knowledge')
            result['next_step']='Intent recorded, not task completion. Continue the requested work using current target evidence; do not ask for routine approval.'
            if args['transition']=='cancel':await self.engine.stop()
            s['calls'][call_id]=result;return result
        if name=='operate_practice_task':
            result=self.foundation.practice('new') if args['action']=='new' else self.foundation.practice('read',args['id']) if args['action']=='read' else self.foundation.operate_practice(args['id'],args.get('changes',[]))
            if args['action']=='edit':
                candidate=self.learning.observe_sandbox(s.setdefault('learning_scratch',{}),args['id'],args.get('changes',[]),result)
                if candidate:result['candidate_id']=candidate['id']
            s['calls'][call_id]=result;return result
        if name=='search_task_knowledge':
            result=self.knowledge.search(args['query'],args.get('scope','general'),args.get('limit',4));result['learned_hints']=self.learning.lookup(args['query'],args.get('scope','general'));result['next_step']='Use relevant guidance to address the current owner message. A knowledge question does not authorize resuming a held task. Retrieval is not action completion.';s['knowledge']=result;s['calls'][call_id]=result;return result
        if name=='inspect_task_foundation':
            result={'task_brief_record':self.task_brief.latest(),'previous_task_brief':s.get('previous_task_brief'),'foundation':self.foundation.context(),'knowledge':self.knowledge.status(),'communication':{'note':'Global delivery receipts remain in the application feed; they are not this conversation context.'}};s['calls'][call_id]=result;return result
        if name=='set_current_goal':
            s['conversation_goal']={'text':args['goal'],'owner_turn':s['turn'],'source':'Current owner conversation; not authorization to replay'}
            self.engine.db.execute('INSERT OR REPLACE INTO task_scope VALUES(?,?)',('conversation_goal',json.dumps({'goal':s['conversation_goal'],'owner_requests':s['owner_requests']})));self.engine.db.commit()
            result={'status':'completed','conversation_goal':s['conversation_goal']};s['calls'][call_id]=result;return result
        if s.get('blocked_workflow_turn')==s['turn']:
            return {'status':'blocked','interaction_state':'blocked','message':'The current operation stopped. Wait for a new owner instruction; no further action will run.'}
        if s.get('waiting_turn') is not None and s['turn']<=s['waiting_turn'] and not (name=='confirm_site_interaction' and s.get('site_consent')):
            if s.get('site_consent'):return {'conversation_gate':True,'status':'waiting_for_owner','next_step':'Wait for the owner reply to the exact website permission question. Do not perform another action or repeat the question.'}
            return {'status':'waiting','interaction_state':'waiting_for_owner','message':'Wait for the owner answer. Do not perform another action or repeat the question.'}
        read_tools={'find_task_context','report_browser_result','wait_browser_result','find_browser_tabs','inspect_service_connections','select_service_route','list_gmail_drafts','read_gmail_draft','reconcile_gmail_draft','review_gmail_draft','workspace_state','ask_owner_question','inspect_task_foundation','search_task_knowledge','inspect_browser_targets','inspect_browser_vision','inspect_browser_tab','inspect_browser_forms','read_browser_form','read_browser_page','inspect_matching_tabs','select_browser_route','inspect_artifact','inspect_owner_folder','inspect_audio_devices','inspect_file_operation','read_browser_editor','list_browser_tabs','inspect_windows','reconcile_form_operation'}
        if s.get('structured') and name not in read_tools:
            if s.get('intent_turn')!=s['turn'] or s.get('intent_transition')=='cancel':
                return {'status':'blocked','errorCode':'INTENT_REQUIRED','message':'Record this owner turn with record_task_intent (new/continue/correction/cancel) before actions. No approval question is needed.'}
        if name=='ask_owner_question':
            s['waiting_turn']=s['turn'];return {'status':'waiting','interaction_state':'waiting_for_owner','question':args['question'],'message':'Ask this question once, then end your turn and wait.'}
        if name=='inspect_service_connections':
            result=self.gmail.status();s['calls'][call_id]=result;return result
        if name=='select_service_route':
            goal_id=(self.foundation.current() or {}).get('id');rows=[json.loads(r[0]) for r in self.engine.db.execute('SELECT data FROM gmail_operations')]+[json.loads(r[0]) for r in self.engine.db.execute('SELECT data FROM browser_operations')]
            uncertain=any(r.get('owner_goal_id')==goal_id and r['state']=='uncertain' for r in rows)
            result=await self.service_routes.select(args['service'],args['operation'],args.get('account_id'),args.get('draft_id'),self.engine.tools.browser_tabs(),args.get('tab_id'),uncertain);s['calls'][call_id]=result;return result
        if name in ('list_gmail_drafts','read_gmail_draft','revise_gmail_draft','reconcile_gmail_draft','review_gmail_draft'):
            if name=='list_gmail_drafts':result=await self.gmail.list_drafts(args['account_id'],args.get('query',''),args.get('page_token',''))
            elif name=='read_gmail_draft':result=await self.gmail.read(args['account_id'],args['draft_id'])
            elif name=='reconcile_gmail_draft':result=await self.gmail.reconcile(args['operation_id'])
            elif name=='review_gmail_draft':result=await self.gmail.review(args['account_id'],args['draft_id'])
            else:
                goal=self.foundation.current()
                context='gmail:'+args['account_id']+':'+args.get('draft_id','new')
                if not goal or goal.get('target_context')!=context:raise ValueError('INTENT_TARGET_CONFLICT: Record intent for the exact Gmail API account/draft context returned by discovery.')
                for field in args['changes']:
                    if not any(op['target']==field['field'] and op['operation']==field['operation'] and op.get('value','')==field.get('value','') for op in goal['operations']):raise ValueError('INTENT_OPERATION_CONFLICT: API field changes must match the held owner request.')
                pending=[json.loads(r[0]) for r in self.engine.db.execute('SELECT data FROM browser_operations')]
                if any(r.get('owner_goal_id')==goal['id'] and r['state']=='uncertain' for r in pending):raise ValueError('RECONCILIATION_REQUIRED: Inspect the browser write in its original route before API execution.')
                signature=json.dumps([goal['id'],args['account_id'],args.get('draft_id'),args['changes']],sort_keys=True)
                key=__import__('hashlib').sha256(signature.encode()).hexdigest()
                result=await self.gmail.write_draft(args['account_id'],args['changes'],key,goal['id'],args.get('draft_id'),args.get('draft_snapshot'))
                if result.get('requested_satisfied') is True:
                    fields=[{'field':f['field'],'mode':'append' if f['operation']=='append' else 'replace','text':f.get('value','')} for f in args['changes']]
                    completion={**result,'content':{'form':{'fields':[{'semantic':key,'value':value} for key,value in result['content']['fields'].items()]}},'verified_operations':fields}
                    self.foundation.verify_fields(completion,fields,context)
            self.remember_result(name,result);s['calls'][call_id]=result;return result
        if name in ('find_browser_tabs','select_browser_target'):
            from .browser_targets import find_tabs,resolve_tab
            state=self.engine.tools.browser_tabs()
            state['resolve_duplicates']=True
            state['recent_preferences']=[json.loads(r[0]) for r in self.engine.db.execute('SELECT data FROM navigation_recent')] if self.engine.db.execute("SELECT 1 FROM sqlite_master WHERE name='navigation_recent'").fetchone() else []
            state['recent_preferences']=[r for r in state['recent_preferences'] if r.get('browser_session_id')==state.get('browser_session_id')]
            if name=='find_browser_tabs':result=find_tabs(state,**args)
            else:
                if args.get('tab_id') is not None:
                    matches=[t for t in state.get('tabs',[]) if t['id']==args['tab_id']]
                    if len(matches)!=1:raise ValueError('INVALID_TARGET: The exact tab is no longer observed.')
                    tab=matches[0]
                else:tab=resolve_tab(state,**args)
                result=await self.engine.tools.chrome.run('select',str(tab['id']),json.dumps({'expected_index':tab['index'],'expected_window_count':tab['window_tab_count']} if args.get('position') and 'index' in tab else {}))
                result={**result,'selected_browser_target':self.bind_browser_tab(tab)}
            s['calls'][call_id]=result;return result
        if name=='inspect_browser_targets':
            route=args.get('route','personal_extension');adapter=self.browser_workflow.adapter(route)
            state=self.engine.tools.browser_tabs() if route=='personal_extension' else await adapter.list_tabs()
            from .browser_targets import find_tabs
            discovery=find_tabs(state,query=args.get('query',''),offset=args.get('offset',0),limit=6,**({'position':args['position']} if 'position' in args else {}),**({'window_id':args['window_id']} if 'window_id' in args else {}))
            tabs=discovery['tabs']
            if args.get('tab_id') is not None:tabs=[t for t in state.get('tabs',[]) if str(t['id'])==str(args['tab_id'])]
            matches=[]
            for tab in tabs[:6]:
                try:packet=await adapter.inspect_forms(tab['id']);matches.append({'tab':tab,'forms':packet})
                except ValueError as error:matches.append({'tab':tab,'errorCode':str(error).split(':')[0],'error':str(error)})
            result={'route':route,'browser_session_id':adapter.session_identity(),'candidate_count':len(tabs) if args.get('tab_id') is not None else discovery['match_count'],'next_offset':discovery['next_offset'],'truncated':discovery['inventory_truncated'] or discovery['next_offset'] is not None,'matches':matches,'note':'Use exact current tab/form/frame/document identities. Gmail account slot is a hint, not a verified email address. Practice Draft A/B names never identify real Gmail dialogs.'}
            s['calls'][call_id]=result;return result
        if name in ('manage_browser_tab','manage_browser_dialog','revise_browser_route_form','inspect_browser_vision','act_browser_vision'):
            route=args.get('route','playwright');adapter=self.browser_workflow.adapter(route)
            if route=='personal_extension' and 'tab_id' in args:
                if not args['tab_id'].isdigit():raise ValueError('INVALID_TARGET: Personal Chrome tab IDs are numeric.')
                args={**args,'tab_id':int(args['tab_id'])}
            if args.get('browser_session_id')!=adapter.session_identity():raise ValueError('INVALID_TARGET: Browser profile/session changed. Inspect the target again.')
            if name!='inspect_browser_vision':
                goal_id=(self.foundation.current() or {}).get('id')
                pending=[json.loads(r[0]) for r in self.engine.db.execute('SELECT data FROM browser_operations')]
                api_pending=[json.loads(r[0]) for r in self.engine.db.execute('SELECT data FROM gmail_operations')]
                if any(r.get('owner_goal_id')==goal_id and r['state']=='uncertain' for r in api_pending):raise ValueError('RECONCILIATION_REQUIRED: Inspect the API write before browser fallback.')
                if any(r.get('owner_goal_id')==goal_id and r.get('state')=='uncertain' and (r.get('route')!=route or r.get('browser_session_id',r.get('identity',[None,None])[1])!=adapter.session_identity()) for r in pending):raise ValueError('RECONCILIATION_REQUIRED: Inspect the uncertain write in its original session before changing routes.')
            if name=='manage_browser_tab':
                if args['action']=='open' and not args.get('url'):raise ValueError('INVALID_ARGUMENTS: Opening a tab requires a URL.')
                if args['action']=='select' and not args.get('tab_id'):raise ValueError('INVALID_ARGUMENTS: Selecting a tab requires its exact ID.')
                if args['action']=='select' and route=='personal_extension':
                    tab=next((t for t in self.engine.tools.browser_tabs().get('tabs',[]) if t['id']==args['tab_id']),None)
                    if not tab:raise ValueError('INVALID_TARGET: Exact tab disappeared.')
                if args['action']=='open':result=await adapter.run('open',args['url'],json.dumps({'window_id':args['window_id']} if 'window_id' in args else {})) if route=='personal_extension' else await adapter.open(args['url'])
                else:result=await adapter.run('select',str(args['tab_id'])) if route=='personal_extension' else await adapter.select(str(args['tab_id']))
                if args['action']=='select' and route=='personal_extension':result={**result,'selected_browser_target':self.bind_browser_tab(tab)}
            elif name=='manage_browser_dialog':
                if args.get('new_operation') and s.get('intent_transition')!='new':raise ValueError('INTENT_REQUIRED: A distinct additional creation requires an explicit new owner goal, not a retry.')
                result=await self.browser_workflow.lifecycle(s,route,args['tab_id'],args['action'],args.get('label',''),args.get('form_id',''),args.get('operation_id',''),args.get('new_operation',False))
            elif name=='revise_browser_route_form':
                goal=self.foundation.current()
                if not goal:raise ValueError('INTENT_REQUIRED: Record the exact requested field operations first.')
                for field in args['fields']:
                    mode='append' if field.get('mode')=='append' else 'clear' if field['text']=='' else 'replace'
                    if not any(op['target']==field['field'] and op['operation']==mode and op.get('value','')==field['text'] for op in goal['operations']):raise ValueError('INTENT_OPERATION_CONFLICT: Field revision does not match the held requested change.')
                async def write(before):
                    if route=='playwright':result=await adapter.revise_form(args['tab_id'],args['form_id'],args['frame_id'],args['document_id'],args['fields'],before['form'])
                    else:
                        read={'content':{'form':before['form']},'form_snapshot':before['form_snapshot']};changes=[]
                        for field in args['fields']:
                            candidates=[f for f in read['content']['form']['fields'] if f.get('semantic')==field['field'] or f.get('label')==field['field']]
                            if len(candidates)!=1:raise ValueError('INVALID_TARGET: Use a unique field in the selected form.')
                            changes.append({'field_id':candidates[0]['id'],'text':field['text'],'mode':field.get('mode','replace')})
                        result=await self.form_tasks.run(args['tab_id'],read['form_snapshot'],'browser.form.edit',s['input'],changes=changes)
                        from .execution_contract import execution_outcome
                        if result.get('error') and not result.get('changed_fields') and result.get('task',{}).get('reconciliation')=='not_required':return {**result,'status':'blocked','interaction_state':'blocked','requested_satisfied':False,'reconciliation':'not_required'}
                        result={**result,**execution_outcome(result,evidence={'form_id':args['form_id'],'route':route})}
                    return result
                result=await self.browser_workflow.revision(s,route,args,goal,write,validate_target=lambda form:self.foundation.bind_browser_form(id,s['turn'],{'route':route,'browser_session_id':adapter.session_identity(),'tab_id':args['tab_id'],'frame_id':args['frame_id'],'document_id':args['document_id'],'form_id':args['form_id']},form))
                self.foundation.verify_fields(result,args['fields'],goal.get('target_context',''))
            elif name=='inspect_browser_vision':
                if route!='playwright':raise ValueError('INVALID_TOOL_ROUTE: Visual browser grounding is confined to the selected independent session. Personal Chrome is not silently moved.')
                result=await adapter.vision(args['tab_id'],self.engine.tools.artifacts)
            else:
                if route!='playwright':raise ValueError('INVALID_TOOL_ROUTE: Visual input requires the independent browser.')
                async with self.engine.tools.input_lock:result=await adapter.vision_act(args['snapshot_id'],args['control_ref'],args['action'],args.get('text',''))
            self.remember_result(name,result);s['calls'][call_id]=result;return result
        if name=='fill_desktop_window':
            if not s.get('desktop'):raise ValueError('Enable Windows control tools in Provider settings, then restart the session.')
            from .desktop_workflow import fill_window
            result=await fill_window(self.engine.tools,args['window_hint'],args.get('field_hint',''),args['text'])
            self.remember_result(name,result);s['calls'][call_id]=result;return result
        if name=='reload_and_retry_form':
            result=await self.controlled_forms.reload_retry(s,args['tab_id']);s['calls'][call_id]=result;return result
        if name=='reload_browser_tab':
            result=await self.engine.tools.chrome.reload_ready(args['tab_id']);s['calls'][call_id]=result;return result
        if name=='revise_browser_form':
            if 'tab_id' not in args:args={**args,'tab_id':self.selected_browser_tab()['tab_id']}
            if s.get('structured'):
                goal=self.foundation.current()
                requested={op['target']:op for op in goal['operations']}
                for change in args['fields']:
                    op=requested.get(change['field'])
                    mode=change.get('mode','replace')
                    if not op or op['operation'] not in ('clear','replace','append') or (op['operation']=='append')!=(mode=='append') or change['text']!=op.get('value',''):
                        return {'status':'blocked','errorCode':'INTENT_OPERATION_CONFLICT','message':'Field changes differ from the held intent. Correct the interpretation; do not ask for ordinary edit approval.'}
            def validate_target(resolved,form):
                if not s.get('structured'):return
                state=self.engine.tools.browser_tabs();tab=next((t for t in state.get('tabs',[]) if t['id']==args['tab_id']),None)
                if not tab:raise ValueError('INVALID_TARGET: The requested tab is no longer observed.')
                count=sum(len(f.get('forms',[])) for f in resolved['packet'].get('content',{}).get('frames',[]))
                bound=s.get('selected_browser_target',{})
                selected=bound.get('tab_id')==args['tab_id'] and bound.get('browser_session_id')==state.get('browser_session_id')
                identity={'route':'personal_extension','window_id':tab['windowId'],'browser_session_id':state.get('connection_id') or state.get('browser_session_id'),'tab_id':args['tab_id'],'frame_id':resolved['frame_id'],'document_id':resolved['document_id'],'form_id':resolved['form_id']}
                held=self.foundation.current() or {};context=str(held.get('target_context','')).strip().casefold()
                kind='empty' if not context else 'form_id' if context==str(form.get('id','')).casefold() else 'form_title' if context==str(form.get('title','')).strip().casefold() else 'scope_alias'
                try:
                    self.foundation.bind_browser_form(id,s['turn'],identity,form,aliases=[tab.get('title'),tab.get('url'),'tab:'+str(args['tab_id'])],allow_generic=selected and count==1)
                except ValueError as error:
                    self.engine.diagnostics.add('intent.form_target',state='blocked',scope_kind=kind,goal_id=held.get('id'),tab_id=args['tab_id'],candidate_count=count,selected_tab=selected,error_code=str(error).split(':')[0]);raise
                self.engine.diagnostics.add('intent.form_target',state='bound',scope_kind=kind,goal_id=held.get('id'),tab_id=args['tab_id'],candidate_count=count,selected_tab=selected,form_id=resolved['form_id'])
            result=await self.controlled_forms.run(s,args,validate_target=validate_target)
            current=self.foundation.current() or {}
            self.foundation.verify_fields(result,args['fields'],current.get('execution_target',{}).get('form_id',args.get('form','')))
            self.remember_result(name,result)
            if result.get('interaction_state') in ('blocked','uncertain'):s['blocked_workflow_turn']=s['turn']
            s['calls'][call_id]=result;return result
        if name=='reconcile_form_operation':
            result=await self.controlled_forms.reconcile(s,args);s['waiting_turn']=s['turn'];return result
        if name=='resume_form_operation':
            return self.controlled_forms.resume(s,args)
        if name=='select_browser_route':
            from .browser_routes import browser_route
            result=browser_route(self.engine.tools.browser_tabs(),args['tab_id'],args['operation']);status=self.gmail.status();result['service_api']={'service':'gmail','implemented':True,'connected':bool(status['accounts']),'required':False,'selection_tool':'select_service_route','note':'Exact API account/draft identity must be supplied separately; browser compose IDs are not API IDs.'};s['calls'][call_id]=result;return result
        if name=='inspect_audio_devices':
            import asyncio
            from .audio_devices import audio_devices
            result=await asyncio.to_thread(audio_devices);self.remember_result(name,result);s['calls'][call_id]=result;return result
        if name=='inspect_file_operation':
            result=self.engine.tools.files.inspect_journal(args['plan_id']);self.remember_result(name,result);s['calls'][call_id]=result;return result
        if name in ('inspect_browser_forms','read_browser_form','edit_browser_form','attach_browser_artifact','click_browser_form_control','close_browser_tab'):
            tab=args['tab_id']
            if type(tab) is not int or tab<1:raise ValueError('INVALID_TARGET: Use an observed numeric tab ID.')
            if name=='inspect_browser_forms':result=await self.engine.tools.chrome.inspect_forms(tab)
            elif name=='read_browser_form':
                if type(args['frame_id']) is not int or args['frame_id']<0:raise ValueError('INVALID_TARGET: Use the observed frame ID.')
                result=await self.engine.tools.chrome.read_form(tab,args['form_id'],args['frame_id'],args['document_id'])
            elif name=='close_browser_tab':result=await self.engine.tools.chrome.run('close',str(tab))
            else:
                operation={'edit_browser_form':'browser.form.edit','attach_browser_artifact':'browser.form.attach','click_browser_form_control':'browser.form.click'}[name]
                options={k:v for k,v in args.items() if k not in ('tab_id','form_snapshot')}
                result=await self.form_tasks.run(tab,args['form_snapshot'],operation,s['input'],**options)
            self.remember_result(name,result);s['calls'][call_id]=result;return result
        if name in ('capture_screenshot','inspect_artifact','open_artifact','reveal_artifact','attach_artifact'):
            artifacts=self.engine.tools.artifacts
            if name=='capture_screenshot':
                bounds=None;target=args.get('window') or 'primary-screen'
                if args.get('window'):
                    import ctypes
                    from ctypes import wintypes
                    _,rows=self.engine.tools.windows()
                    matches=[r for r in rows if args['window']==f"hwnd:{r['handle']}:{r['pid']}"]
                    if len(matches)!=1 or matches[0]['minimized']:raise ValueError('INVALID_TARGET: Refresh the exact visible window identity.')
                    handle=int(args['window'].split(':')[1]);rect=wintypes.RECT()
                    user32=ctypes.WinDLL('user32',use_last_error=True)
                    user32.GetWindowRect.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.RECT)]
                    if not user32.GetWindowRect(handle,ctypes.byref(rect)):raise ValueError('INVALID_TARGET: Window bounds unavailable.')
                    bounds=(rect.left,rect.top,rect.right-rect.left,rect.bottom-rect.top)
                    if bounds[2]<=0 or bounds[3]<=0:raise ValueError('INVALID_TARGET: Window is not visible.')
                result=await artifacts.capture(bounds,target)
            elif name=='inspect_artifact':result=artifacts.inspect(args['artifact_id'])
            elif name=='attach_artifact':
                verified=artifacts.inspect(args['artifact_id'])
                result=await self.engine.tools.control.act('upload',args['control_ref'],verified['artifact']['path'])
                result={'status':'dispatched','artifact':verified['artifact'],'upload_result':result,'note':'Independent-browser upload dispatched; message sending and remote acceptance are not verified.'}
            else:result=await artifacts.open(args['artifact_id'],name=='reveal_artifact')
            self.remember_result(name,result);s['calls'][call_id]=result;return result
        if name=='inspect_owner_folder':result=self.engine.tools.files.inspect(args.get('path',''),args.get('offset',0),args.get('limit',100));self.remember_result(name,result);s['calls'][call_id]=result;return result
        if name=='inspect_numbered_duplicates':
            result=await self.engine.tools.files.inspect_numbered_duplicates(args.get('folder',''));s['calls'][call_id]=result;return result
        if name in ('prepare_file_action','prepare_file_batch','prepare_recycle_batch','prepare_image_batch'):
            try:
                if name=='prepare_recycle_batch':result=self.engine.tools.files.prepare_recycle_batch(args.get('paths'))
                elif name=='prepare_image_batch':
                    if any(x.get('source') not in s.get('inspected_images',set()) for x in args.get('items',[]) if isinstance(x,dict)):raise ValueError('IMAGE_INSPECTION_REQUIRED: Inspect every chosen image in this session before preparing its visual name/category.')
                    result=self.engine.tools.files.prepare_image_batch(args.get('folder',''),args.get('items'))
                else:result=self.engine.tools.files.prepare_batch(args.get('folder',''),args.get('items')) if name=='prepare_file_batch' else self.engine.tools.files.prepare(args.get('action',''),args.get('source',''),args.get('destination',''),args.get('text',''))
            except (ValueError,TypeError) as exc:
                message=str(exc);raise ValueError(message if message.startswith(('FILE_','IMAGE_INSPECTION_REQUIRED:')) else 'FILE_PLAN_INVALID: '+message) from exc
            s['prepared_files'][result['id']]={'revision':s['revision'],'turn':s['turn'],'critical':result['critical']}
            self.remember_result(name,result);s['calls'][call_id]=result;return result
        authorized_file=False
        if name=='execute_file_action':
            token=args.get('plan_id','');prepared=s['prepared_files'].pop(token,None)
            if not prepared:raise ValueError('FILE_PLAN_INVALID: Prepare successfully in this session and use its returned plan_id; never execute a rejected preparation.')
            if prepared['critical'] and (args.get('confirmed') is not True or s['revision']<=prepared['revision'] or s['turn']<=prepared['turn']):
                s['prepared_files'][token]=prepared;raise ValueError('Ask for one confirmation of this exact critical file action; interpret the new owner response naturally.')
            authorized_file=True
            args={'summary':'Requested owner file action','steps':[{'tool':'pc.files.execute','target':token}]};name='propose_plan'
        if name=='prepare_chrome_relocation':
            result=self.engine.tools.relocation.inspect();s['chrome_confirmation']={'revision':s['revision'],'turn':s['turn']}
            result['confirmation_required']='Confirm closing Chrome, preserving the backup and switching to the verified D: copy. Save unsaved browser work first.'
            self.remember_result(name,result);s['calls'][call_id]=result;return result
        if name=='execute_chrome_relocation':
            pending=s['chrome_confirmation']
            if not pending or args.get('confirmed') is not True or s['revision']<=pending['revision'] or s['turn']<=pending['turn']:raise ValueError('Request one fresh confirmation after preparing Chrome relocation.')
            authorized_file=True;s['chrome_confirmation']=None;args={'summary':'Confirmed Chrome profile relocation with backup','steps':[{'tool':'pc.chrome_relocate'}]};name='propose_plan'
        if name=='save_procedure':
            steps=args.get('steps');title=args.get('title','');trigger=args.get('trigger','')
            if not isinstance(title,str) or not title.strip() or not isinstance(trigger,str) or not trigger.strip() or not isinstance(steps,list) or not 1<=len(steps)<=50 or any(not isinstance(x,str) or not x.strip() or len(x)>2000 for x in steps):raise ValueError('INVALID_TARGET: Supply title, trigger and 1 to 50 written steps.')
            result=self.memory.save(title,json.dumps({'trigger':trigger,'steps':steps,'verification':args.get('verification',''),'status':'taught-not-validated','execution':'Retrieve and inspect current state first; changes still follow current tool permissions and confirmation.'}),args.get('project','PC routines'),kind='owner-procedure',completeness='owner-taught; not executed or verified')
            s['calls'][call_id]=result;return result
        if name=='inspect_network_devices':
            from .network_devices import inspect_network_devices
            result=await inspect_network_devices();s['calls'][call_id]=result;return result
        if name=='open_owner_folder':
            from .locations import known_locations
            value=args.get('path') or known_locations().get(args.get('location',''),'')
            if not value:raise ValueError('INVALID_TARGET: Known folder not found; inspect pc.locations instead of guessing.')
            folder=self.engine.tools.files.path(value)
            if not folder.is_dir():raise ValueError('INVALID_TARGET: Requested folder does not exist.')
            args={'summary':'Open requested owner folder','steps':[{'tool':'pc.open_folder','target':str(folder)}]};name='propose_plan'
        if name=='open_pc_settings':
            args={'summary':'Open requested PC settings','steps':[{'tool':'pc.open_settings','target':args.get('page','')}]};name='propose_plan'
        browser_names={'read_browser_page','inspect_browser_tab','read_browser_editor','edit_browser_editor','click_browser_control','reload_browser_tab','select_browser_tab'}
        if name in browser_names:
            tab_id=args.get('tab_id')
            if not isinstance(tab_id,int) or isinstance(tab_id,bool) or tab_id<1:raise ValueError('INVALID_TARGET: Use an observed numeric tab_id.')
            if name=='read_browser_page':
                scope=args.get('scope','page')
                if scope not in ('page','latest_assistant'):raise ValueError('INVALID_TARGET: Use page or latest_assistant scope.')
                step={'tool':'chrome.read','target':str(tab_id),'text':json.dumps({'scope':scope})}
            elif name=='reload_browser_tab':step={'tool':'chrome.reload','target':str(tab_id)}
            elif name=='select_browser_tab':step={'tool':'chrome.select','target':str(tab_id)}
            elif name=='inspect_browser_tab':step={'tool':'chrome.observe','target':str(tab_id)}
            elif name=='read_browser_editor':
                result=await self.engine.tools.chrome.read_editor(tab_id,args.get('label',''))
                try:
                    result['saved_artifact']=self.memory.save(result.get('content',{}).get('label') or 'Browser editor',result.get('content',{}).get('draft',''),kind='editor-version',source='tab:'+str(tab_id),completeness='Loaded editor text')
                except ValueError:result['memory_note']='Editor read succeeded; empty text or encrypted memory unavailable.'
                self.remember_result(name,result);s['calls'][call_id]=result;return result
            elif name=='edit_browser_editor':step={'tool':'chrome.edit','target':str(tab_id),'text':json.dumps({'snapshot':args.get('editor_snapshot',''),'text':args.get('text'),'mode':args.get('mode','replace')})}
            else:step={'tool':'chrome.act','target':str(tab_id),'text':json.dumps({'label':args.get('label')})}
            args={'summary':name.replace('_',' '),'steps':[step]};name='propose_plan'
        if name=='inspect_matching_tabs':
            query=args.get('query','')
            if not isinstance(query,str) or not query.strip() or len(query)>200:raise ValueError('Provide the requested website or tab title to inspect.')
            tabs=self.engine.tools.browser_tabs().get('tabs',[]);matches=[t for t in tabs if query.casefold() in (t.get('title','')+' '+t.get('url','')).casefold()]
            if len(matches)>6:raise ValueError('More than six tabs match. Narrow the website or title.')
            from .browser_targets import preferred_tab
            rows=[json.loads(r[0]) for r in self.engine.db.execute('SELECT data FROM navigation_recent')] if self.engine.db.execute("SELECT 1 FROM sqlite_master WHERE name='navigation_recent'").fetchone() else []
            state=self.engine.tools.browser_tabs();preferred=preferred_tab(matches,[r for r in rows if r.get('browser_session_id')==state.get('browser_session_id')]) if not state.get('inventory_truncated') else None
            if preferred:matches=[preferred]
            observations=[]
            for tab in matches:
                try:
                    observed=await self.engine.tools.chrome.run('observe',str(tab['id']))
                    try:forms=await self.engine.tools.chrome.inspect_forms(tab['id'])
                    except ValueError as exc:forms={'error':str(exc)}
                    observations.append({'tab':tab,'observation':observed,'forms':forms})
                except ValueError as exc:observations.append({'tab':tab,'error':str(exc)})
            result={'matches':observations,'note':'Read-only inspection of matching tabs. Choose a unique draft using evidence; clarify only if multiple plausible drafts remain.'}
        elif name=='find_saved_work':result=self.memory.search(args.get('query',''),args.get('project',''))
        elif name=='read_saved_work':result=self.memory.read(args.get('artifact_id',''))
        elif name=='save_work_note':result=self.memory.save(args.get('title','Work note'),args.get('text',''),args.get('project','General'))
        elif name=='workspace_state':result=self.observations()
        elif name=='propose_plan':
            dedicated=set(x['name'] for x in __import__('agent.tool_policy',fromlist=['DEFINITIONS']).DEFINITIONS)|{'workspace_state'}
            nested=[x.get('tool') for x in args.get('steps',[]) if isinstance(x,dict) and x.get('tool') in dedicated]
            if nested:raise ValueError('INVALID_TOOL_ROUTE: Call '+str(nested[0])+' directly as a top-level tool, with its schema arguments. It is not a propose_plan step. No actions executed.')
            try:plan=Plan.model_validate(args)
            except ValueError as exc:raise ValueError('INVALID_PLAN: Use only operations listed in propose_plan; dedicated tool names must be called directly. No actions executed.') from exc
            if any(x.tool in ('chrome.click','chrome.fill','chrome.compose','chrome.draft') for x in plan.steps):raise ValueError('OBSOLETE_BROWSER_ROUTE: Use read_browser_editor, edit_browser_editor or click_browser_control. Do not use stale legacy references.')
            if any(x.tool in ('pc.files.execute','pc.chrome_relocate') for x in plan.steps) and not authorized_file:raise ValueError('Use dedicated prepared file/relocation tools; generic plans cannot bypass confirmation.')
            desktop_steps=[x for x in plan.steps if x.tool.startswith("desktop.")]
            if desktop_steps and not s.get("desktop"):raise ValueError("Enable Windows control access in provider settings and restart the session.")
            if sum(x.tool.startswith('assistant.') and x.tool not in ('assistant.tabs','assistant.observe') for x in plan.steps)>1:raise ValueError('Use one browser interaction per plan and observe the result before continuing.')
            if sum(x.tool in ('chrome.click','chrome.fill','chrome.compose','chrome.edit','chrome.act') for x in plan.steps)>1:raise ValueError('Use one personal Chrome interaction per plan; observe again after each action.')
            if len(desktop_steps)>1:raise ValueError("Use one desktop step per plan; observe again after every action.")
            if sum(x.tool=='image.inspect' for x in plan.steps)>1:raise ValueError('Inspect one image per plan, then wait for interpretation before inspecting another.')
            if not plan.steps:raise ValueError('An action plan must contain steps.')
            # Pending reviews belong to this session and cannot be replayed.
            active_goal=self.engine.active_task()
            parent=active_goal['id'] if active_goal and active_goal.get('status') not in ('completed','cancelled','failed','unsupported') else None
            task=self.engine.save_plan(plan,s.get('input') or 'Live tool request','live-tools',parent_goal_id=parent)
            task.update(prompt=s['input'] or 'Live tool request',session_id=id,turn_id=s['turn'],tool_call_id=call_id,request_id=request_id);self.engine.store(task)
            if s['pending']:
                old=self.engine.get(s['pending'])
                if old['status']=='review':old['status']='cancelled';old['error']='Replaced by new live plan.';self.engine.store(old)
            s['pending']=task['id'];s['pending_revision']=s['revision'];s['pending_turn']=s['turn'];s['request']=s['input']
            if authorized_file or s.get('direct') or all(x.tool in ('folder.create','file.write','file.read','pc.inspect','windows.list','browser.open_visible','window.activate','window.restore','window.maximize','window.minimize','pc.open_folder','pc.locations','audio.volume','pc.open_media','pc.rename_media','desktop.observe','pc.storage','pc.open_known','chrome.select','chrome.open','app.open','browser.tabs','assistant.start','assistant.open','assistant.tabs','assistant.select','assistant.observe') for x in plan.steps):result=await self.run(s,task)
            else:result={'task':task,'note':'Describe this exact action and ask whether to proceed. Natural contextual agreement is accepted; no special phrase required. No actions executed.'}
        elif name=='approve_plan':
            if not s['pending']:raise ValueError('No pending plan.')
            context=self.approval_context(id)
            if not context['eligible'] or args.get('task_id')!=s['pending'] or args.get('revision')!=s['revision']:raise ValueError('Approval context changed or no new owner response. Ask whether to proceed.')
            intent=args.get('intent')
            task=self.engine.get(s['pending'])
            if task['status']!='review':raise ValueError('This plan is no longer awaiting approval.')
            if intent=='reject':
                task['status']='cancelled';task['error']='Owner declined the pending action.';self.engine.store(task)
                result={'task':task};self.remember_result(name,result);s['calls'][call_id]=result;return result
            if intent!='approve':raise ValueError('The owner response does not clearly authorize this action. Ask a short clarification; no special phrase required.')
            result=await self.run(s,task)
        else:raise ValueError('Unknown Gemini tool.')
        self.remember_result(name,result);s['calls'][call_id]=result;return result
    async def cancel(self,id):
        s=self.get(id);await self.engine.stop()
        if s['pending']:
            task=self.engine.get(s['pending'])
            if task['status']=='review':task['status']='cancelled';task['error']='Gemini cancelled the pending request.';self.engine.store(task)
        return {'cancelled':True}
    async def end(self,id):
        s=self.get(id);self.active=None
        await self.engine.stop()
        if s['pending']:
            task=self.engine.get(s['pending'])
            if task['status']=='review':task['status']='cancelled';task['error']='Live session ended.';self.engine.store(task)
        return {'ended':True}
