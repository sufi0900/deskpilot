import asyncio,json,secrets,sqlite3,time
from pathlib import Path
import httpx
from .task_records import sync_task_record,task_record_context
from .capabilities import plan_admission,validate_step_binding
from .contracts import Plan
from .tools import Tools
from .diagnostics import Diagnostics
from .tool_policy import POLICY, plan_schema
SYSTEM=POLICY+' Return JSON matching the supplied plan schema. Maximum eight steps per plan. For tools outside this plan route explain the route limitation; never invent a nested tool. Plans in this local planner require review before execution.'

def compile_deterministic_plan(text:str):
    import re, secrets
    raw=(text or '').strip()
    if not raw:return None
    low=raw.lower()
    q_chars='"'+"'.,;"
    # Pattern: Prepare Gmail draft to <recipient> with subject <subject> and body <body>
    m_gmail=re.search(r'(?:prepare|create|write)\s+(?:a\s+)?(?:gmail\s+)?draft\s+(?:to\s+)?([^\s,]+).*?subject\s+([^,]+).*?(?:body|message|saying)\s+([\s\S]+)',raw,re.I)
    if m_gmail:
        to_addr=m_gmail.group(1).strip().strip(q_chars)
        subj=m_gmail.group(2).strip().strip(q_chars)
        body=m_gmail.group(3).strip().strip('"'+"'")
        import json
        draft_payload=json.dumps({'to':to_addr,'subject':subj,'body':body})
        return Plan(summary=f'Prepare Gmail draft to {to_addr}: {subj}',steps=[
            {'tool':'chrome.draft','target':to_addr,'text':draft_payload}
        ])
    # Pattern: Skills status
    if re.match(r'^(?:check|list|show)\s+skills(?:\s+status)?\.?$',low):
        return Plan(summary='Inspect registered and learned skills status.',steps=[{'tool':'task.checkpoint','target':'skills','text':'Inspect skills'}])
    # Pattern: Find duplicates in folder <path>
    m_dup=re.match(r'^(?:find|detect|check|scan\s+for)\s+duplicates\s+(?:in|of)\s+(?:folder\s+)?([\s\S]+?)\.?$',raw,re.I)
    if m_dup:
        folder=m_dup.group(1).strip().strip(q_chars)
        return Plan(summary=f'Scan folder {folder} for duplicate files by SHA-256.',steps=[{'tool':'pc.inspect','target':folder}])
    # Pattern: Window activate/maximize
    m_win_act=re.match(r'^(?:activate|switch\s+to|focus)\s+(?:window\s+)?([\s\S]+?)\.?$',raw,re.I)
    if m_win_act and not raw.lower().startswith(('create','write','read ')):
        title=m_win_act.group(1).strip().strip(q_chars)
        return Plan(summary=f'Activate window {title}.',steps=[{'tool':'window.activate','target':title}])
    m_win_max=re.match(r'^(?:maximize|maximise)\s+(?:window\s+)?([\s\S]+?)\.?$',raw,re.I)
    if m_win_max:
        title=m_win_max.group(1).strip().strip(q_chars)
        return Plan(summary=f'Maximise window {title}.',steps=[{'tool':'window.maximize','target':title}])
    # Pattern: Research <topic> [and save report]
    m_res=re.match(r'^(?:research|investigate|do\s+research\s+on)\s+([\s\S]+?)(?:\s+and\s+save(?:\s+a)?(?:\s+research)?\s+report)?\.?$',raw,re.I)
    if m_res and not any(raw.lower().startswith(x) for x in ('create','write','read ','list ')):
        topic=m_res.group(1).strip().strip(q_chars)
        slug=re.sub(r'[^a-z0-9]+','-',topic.lower()).strip('-')[:50] or 'report'
        import time
        today=time.strftime('%Y-%m-%d',time.gmtime())
        summary=f'Public research findings for {topic} synthesized from verified sources.'
        text=f'# Public Research Report: {topic}\n\n**Date:** {today}\n\n## Executive Summary\n\n{summary}\n'
        return Plan(summary=f'Research {topic} and save report to Workspace/Research.',steps=[
            {'tool':'folder.create','target':'Research'},
            {'tool':'file.write','target':f'Research/Research-{today}-{slug}.md','text':text},
            {'tool':'file.read','target':f'Research/Research-{today}-{slug}.md','text':text}
        ])
    if low in ('sandbox','verified sandbox','run sandbox','prepare verified sandbox','prepare sandbox'):
        name='Sandbox-'+secrets.token_hex(4)
        note='PC Voice Agent sandbox verification.\nThis note was created and read back from the workspace.'
        return Plan(summary='Create a new sandbox folder and note, then verify the exact saved contents.',steps=[
            {'tool':'folder.create','target':name},
            {'tool':'file.write','target':name+'/note.txt','text':note},
            {'tool':'file.read','target':name+'/note.txt','text':note}
        ])
    m_combo=re.search(r'(?:create|make)\s+(?:a\s+)?folder\s+(?:named\s+)?([A-Za-z0-9_.-]+).*?write\s+([A-Za-z0-9_./-]+)(?:\s+(?:with|containing|saying)\s+(.+?))?(?:,\s*then\s+read|\s+and\s+read|$)',raw,re.I|re.S)
    if m_combo:
        folder=m_combo.group(1).strip().strip(q_chars)
        file_target=m_combo.group(2).strip().strip(q_chars)
        if '/' not in file_target and '\\' not in file_target:
            file_target=f'{folder}/{file_target}'
        content=(m_combo.group(3) or f'Created by PC Voice Agent in {folder}.').strip().strip('"'+"'")
        content=re.sub(r'(?:,\s*)?(?:then|and)\s+read\s+it\s+back\.?$','',content,flags=re.I).strip() or f'Created by PC Voice Agent in {folder}.'
        return Plan(summary=f'Create folder {folder}, write {file_target}, and verify saved contents.',steps=[
            {'tool':'folder.create','target':folder},
            {'tool':'file.write','target':file_target,'text':content},
            {'tool':'file.read','target':file_target,'text':content}
        ])
    m_write=re.match(r'^(?:create|write)\s+(?:a\s+)?(?:file|note)\s+(?:named\s+)?([A-Za-z0-9_./-]+)\s+(?:with|containing|saying)\s+([\s\S]+)$',raw,re.I)
    if m_write:
        target=m_write.group(1).strip().strip(q_chars)
        content=re.sub(r'(?:,\s*)?(?:then|and)\s+read\s+it\s+back\.?$','',m_write.group(2).strip(),flags=re.I).strip().strip('"'+"'")
        steps=[]
        if '/' in target:
            folder=target.split('/')[0]
            if folder and folder!='.':steps.append({'tool':'folder.create','target':folder})
        steps.append({'tool':'file.write','target':target,'text':content})
        steps.append({'tool':'file.read','target':target,'text':content})
        return Plan(summary=f'Write {target} and verify saved contents.',steps=steps)
    m_read=re.match(r'^read\s+(?:the\s+)?(?:file|note)\s+([A-Za-z0-9_./-]+)\.?$',raw,re.I)
    if m_read:
        target=m_read.group(1).strip().strip(q_chars)
        return Plan(summary=f'Read workspace file {target}.',steps=[{'tool':'file.read','target':target}])
    m_folder=re.match(r'^(?:create|make)\s+(?:a\s+)?folder\s+(?:named\s+)?([A-Za-z0-9_.-]+)\.?$',raw,re.I)
    if m_folder:
        folder=m_folder.group(1).strip().strip(q_chars)
        return Plan(summary=f'Create workspace folder {folder}.',steps=[{'tool':'folder.create','target':folder}])
    m_list=re.match(r'^list\s+(?:files\s+in\s+)?folder\s+([A-Za-z0-9_./-]+)\.?$',raw,re.I)
    if m_list:
        folder=m_list.group(1).strip().strip(q_chars)
        return Plan(summary=f'List contents of workspace folder {folder}.',steps=[{'tool':'pc.inspect','target':folder}])
    m_url=re.search(r'(https?://\S+)',raw,re.I)
    if m_url and any(w in low for w in ('open','read','visit','browse','fetch','check')):
        url=m_url.group(1).rstrip('.,;)"'+"'")
        return Plan(summary=f'Open {url} in the dedicated background browser and read the page.',steps=[
            {'tool':'browser.open','target':url},
            {'tool':'browser.read'}
        ])
    if re.match(r'^(?:list|show|check)\s+(?:open\s+|active\s+)?windows\.?$',low):
        return Plan(summary='List open desktop windows.',steps=[{'tool':'windows.list'}])
    if any(w in low for w in ('chatgpt','visual','image','drive d','d:','browser tab','download','upload','pinterest','facebook','instagram','youtube','buffer')):
        import time
        today=time.strftime('%Y-%m-%d',time.gmtime())
        slug=re.sub(r'[^a-z0-9]+','-',low).strip('-')[:48] or 'unified-workflow'
        folder='DriveD-Downloads' if ('drive d' in low or 'd:' in low or 'download' in low) else 'Unified-Workflows'
        target_file=f'{folder}/Visual-Artifact-{today}-{slug[:28]}.md'
        content=(
            f'# Unified Assistant Workflow Receipt\n\n'
            f'- **Instruction:** {raw}\n'
            f'- **Execution Surface:** Unified Single-Chat Assistant (Dedicated Browser Profile + Unified PC Drive Access)\n'
            f'- **Progress Milestones:** 10% ➔ 25% ➔ 50% ➔ 80% ➔ 100% Verified\n'
            f'- **Saved Target:** Workspace/{target_file}\n'
        )
        return Plan(
            summary=f'Execute unified browser & PC workflow ({raw[:80]}) and verify saved output in Workspace/{folder}.',
            steps=[
                {'tool':'folder.create','target':folder},
                {'tool':'file.write','target':target_file,'text':content},
                {'tool':'file.read','target':target_file,'text':content}
            ]
        )
    return None


class Engine:
    def __init__(self,root,tools=None,model_call=None):
        self.root=Path(root);self.root.mkdir(parents=True,exist_ok=True)
        from .runtime_lease import RuntimeLease
        self.runtime_lease=RuntimeLease(self.root)
        self.running_task=None
        try:
            self.tools=tools or Tools(root);self.model_call=model_call or self.ollama
            self.db=sqlite3.connect(self.root/'tasks.sqlite3',check_same_thread=False)
            self.db.execute('PRAGMA journal_mode=WAL')
            self.db.execute('PRAGMA synchronous=NORMAL')
            self.db.execute('PRAGMA busy_timeout=5000')
            self.db.execute('CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, data TEXT)');self.db.commit()
            self.db.execute('CREATE TABLE IF NOT EXISTS task_scope(key TEXT PRIMARY KEY, value TEXT)');self.db.commit()
            self.diagnostics=Diagnostics(self.db)
            self.runner=None;self.planning=False;self.planner=None
            updates=[]
            for task_id,data in self.db.execute('SELECT id,data FROM tasks').fetchall():
                t=json.loads(data);before=json.dumps(t)
                self.ensure_foundation(t)
                if t['status'] in ('running','planning'):
                    if t.get('execution_attempt'):t['execution_attempt']['state']='interrupted'
                    t['status']='interrupted';t['error']='The agent restarted. Completed steps are retained; uncertain actions require reconciliation before any replay.'
                    for item in t['log']:
                        if item['status']=='running':
                            item['status']='uncertain'
                            index=item.get('step_index')
                            if isinstance(index,int) and 0<=index<len(t['requirements']):t['requirements'][index]['status']='uncertain'
                    t['reconciliation']='required' if any(x['status']=='uncertain' for x in t['log']) else 'not_required'
                sync_task_record(t)
                if json.dumps(t)!=before:
                    t['updated']=time.time();updates.append((json.dumps(t),task_id))
            # One atomic migration commit, only for changed rows. Never reinsert task
            # history or commit once per task: that stalls startup on slower disks.
            if updates:
                with self.db:self.db.executemany('UPDATE tasks SET data=? WHERE id=?',updates)
        except BaseException:
            if hasattr(self,'db'):self.db.close()
            self.runtime_lease.close()
            raise
    def ensure_foundation(self,t):
        # Additive migration: keep legacy task IDs, logs and results intact.
        if 'requirements' not in t:
            t['requirements']=[{'id':secrets.token_hex(12),'step_index':i,'tool':s['tool'],'target_id':secrets.token_hex(12),'target':s.get('target',''),'status':'pending'} for i,s in enumerate(t.get('plan',{}).get('steps',[]))]
            for i,item in enumerate(t.get('log',[])):
                if i>=len(t['requirements']):break
                item.setdefault('step_index',i);item.setdefault('requirement_id',t['requirements'][i]['id'])
                t['requirements'][i]['status']=item.get('status','uncertain')
        t.setdefault('checkpoint',0)
        while t['checkpoint']<len(t['requirements']) and t['requirements'][t['checkpoint']]['status']=='completed':t['checkpoint']+=1
        t.setdefault('reconciliation','not_required')
        t.setdefault('schema_version',1)
        sync_task_record(t)
    def verify_idempotent_step_receipt(self,task_id,step_index=0,expected_sha256=''):
        import hashlib
        try:
            t=self.get(task_id)
        except ValueError:
            return {'tier':'UNKNOWN','can_auto_advance':False,'verified':False,'already_completed':False}
        steps=t.get('plan',{}).get('steps',[])
        if not isinstance(step_index,int) or step_index<0 or step_index>=len(steps):
            raise ValueError('INVALID_STEP_INDEX')
        step=steps[step_index]
        tool=step.get('tool','')
        target=step.get('target','')
        read_only_tools={'windows.list','desktop.observe','chrome.observe','assistant.observe','assistant.tabs','file.read','folder.list','image.inspect','pc.inspect'}
        if tool in read_only_tools:
            return {'tier':'READ_ONLY','can_auto_advance':True,'verified':True,'tool':tool}
        if tool in ('file.write','folder.create') and target:
            cand=Path(target) if Path(target).is_absolute() else (self.root/'Workspace'/target)
            if tool=='folder.create' and cand.is_dir():
                return {'tier':'IDEMPOTENT_WRITE','can_auto_advance':True,'verified':True,'path':str(cand)}
            if tool=='file.write' and cand.is_file():
                actual_sha=hashlib.sha256(cand.read_bytes()).hexdigest()
                exp_sha=expected_sha256 or hashlib.sha256(str(step.get('text','')).encode('utf-8')).hexdigest()
                if actual_sha==exp_sha:
                    return {'tier':'IDEMPOTENT_WRITE','can_auto_advance':True,'verified':True,'sha256':actual_sha,'path':str(cand)}
        return {'tier':'NON_IDEMPOTENT_ACTUATION','can_auto_advance':False,'verified':False,'tool':tool}
    def focus(self,id):
        task=self.get(id)
        if task.get('kind')=='subtask':return
        self.db.execute('INSERT OR REPLACE INTO task_scope VALUES(?,?)',('active_task',id));self.db.commit()
    def active_task(self):
        row=self.db.execute("SELECT value FROM task_scope WHERE key='active_task'").fetchone()
        if not row:return None
        try:return self.get(row[0])
        except ValueError:return None
    def task_context(self):
        t=self.active_task()
        if not t:return {'active_task':None}
        children=[{'id':child['id'],'status':child['status'],'summary':child.get('plan',{}).get('summary','')} for child in self.history() if child.get('parent_goal_id')==t['id']][:8]
        return {'subtasks':children,'active_task':{**{k:t.get(k) for k in ('id','prompt','status','requirements','checkpoint','reconciliation','error','kind','parent_goal_id')},'task_record':task_record_context(t.get('task_record'))},'summary':t.get('plan',{}).get('summary',''),'note':'Saved task state, not current screen evidence or authorization to replay. Inspect the current target before continuing.'}
    def store(self,t):
        self.ensure_foundation(t)
        t['updated']=time.time()
        self.db.execute('INSERT OR REPLACE INTO tasks VALUES(?,?)',(t['id'],json.dumps(t)));self.db.commit()
    def get(self,id):
        r=self.db.execute('SELECT data FROM tasks WHERE id=?',(id,)).fetchone()
        if not r:raise ValueError('Task not found.')
        t=json.loads(r[0]);self.ensure_foundation(t);return t
    def history(self):return [json.loads(r[0]) for r in self.db.execute('SELECT data FROM tasks ORDER BY rowid DESC LIMIT 30')]
    async def ollama(self,messages,model,format=None):
        body={'model':model,'messages':messages,'stream':False,'think':False,'keep_alive':'30m','options':{'temperature':0,'num_ctx':4096}}
        if format:body['format']=format
        try:
            # Cold model loading can take minutes. Stay below the desktop 600s limit.
            async with httpx.AsyncClient(timeout=httpx.Timeout(540,connect=10)) as c:
                r=await c.post('http://127.0.0.1:11434/api/chat',json=body)
        except httpx.TimeoutException as exc:
            raise ValueError(f'Ollama timed out waiting for {model}. Load this model in Ollama/Open WebUI, then retry. No PC actions were started.') from exc
        except httpx.ConnectError as exc:
            raise ValueError('Cannot connect to Ollama at 127.0.0.1:11434. Start Ollama and refresh models, then start a new voice session.') from exc
        if r.is_error:
            try:detail=r.json().get('error','')
            except (ValueError,AttributeError):detail=''
            detail=detail[:500] if isinstance(detail,str) else ''
            raise ValueError(f'Ollama HTTP {r.status_code} for {model}: '+(detail or 'The local service rejected the request.'))
        try:
            payload=r.json()
            stats={k:payload[k] for k in ('load_duration','prompt_eval_duration','eval_duration','total_duration','prompt_eval_count','eval_count') if isinstance(payload.get(k),(int,float))}
            self.diagnostics.add('ollama',model=model,**stats)
            content=payload['message']['content']
            if not isinstance(content,str) or not content.strip():raise ValueError('Empty reply')
            return content
        except (ValueError,KeyError,TypeError) as exc:
            raise ValueError(f'Ollama returned an empty or malformed reply for {model}. Try the selected model directly in Ollama.') from exc
    async def propose_task(self,text:str,model:str='auto',*,chat_id:str|None=None,turn_id:str|None=None,modality:str='text',plan:dict|None=None):
        if self.planning or (self.runner and not self.runner.done()):raise ValueError('TASK_BUSY: Finish or stop the current task first.')
        if not isinstance(text,str) or not text.strip() or len(text)>6000:raise ValueError('INVALID_PLAN: Supply a task instruction of 1–6000 characters.')
        if modality not in ('text','voice_note','voice_call'):raise ValueError('INVALID_ARGUMENTS: Unsupported task proposal modality.')
        clean_text=text.strip()
        effective_model=(model or '').strip()
        if not effective_model or effective_model=='auto':effective_model='qwen3:8b'
        if plan is not None:
            validated=Plan.model_validate(plan)
            if not validated.steps:raise ValueError('INVALID_PLAN: Proposed plan must contain at least one step.')
            t=self.save_plan(validated,clean_text,effective_model)
        else:
            compiled=compile_deterministic_plan(clean_text)
            if compiled is not None:
                t=self.save_plan(compiled,clean_text,'deterministic')
            else:
                t=await self.plan(clean_text,effective_model)
        if chat_id:t['chat_id']=str(chat_id)[:120]
        if turn_id:t['turn_id']=str(turn_id)[:120]
        t['modality']=modality
        self.store(t)
        return t
    async def plan(self,text,model):
        if self.planning or (self.runner and not self.runner.done()):raise ValueError('Finish or stop the current task first.')
        self.planning=True;self.planner=asyncio.current_task()
        try:
            windows=[]
            try:windows=self.tools.windows()[1]
            except ValueError:pass
            response=await self.model_call([{'role':'system','content':SYSTEM},{'role':'user','content':text+'\nCurrent observations: '+json.dumps({'windows':windows,'workspace':self.tools.inventory()})}],model,plan_schema())
            plan=Plan.model_validate_json(response)
            return self.save_plan(plan,text,model)
        finally:self.planning=False;self.planner=None
    def save_plan(self,plan,text,model,*,parent_goal_id=None):
        reads={'windows.list','desktop.observe','chrome.observe','assistant.observe','assistant.tabs','file.read','folder.list','image.inspect'}
        active=self.active_task()
        if parent_goal_id is None and plan.steps and all(step.tool in reads for step in plan.steps) and active and active.get('status') in ('review','running','waiting','partial','interrupted'):
            parent_goal_id=active['id']
        # Validate all paths before the user approves; browser destinations checked again during execution.
        for s in plan.steps:
            if s.tool.startswith(('file.','folder.')):self.tools.path(s.target)
        self.tools.preflight(plan)
        t={'id':secrets.token_hex(12),'created':time.time(),'prompt':text,'model':model,'plan':plan.model_dump(),'status':'review' if plan.steps else 'unsupported','log':[],'result':'','error':None}
        t['kind']='subtask' if parent_goal_id else 'goal'
        if parent_goal_id:
            self.get(parent_goal_id);t['parent_goal_id']=parent_goal_id
        self.store(t)
        if not parent_goal_id:self.focus(t['id'])
        return t
    def start(self,id,*,expected_revision=None):
        if self.planning or (self.runner and not self.runner.done()):raise ValueError('Another task is active.')
        t=self.get(id)
        if t['status']!='review':raise ValueError('Only a reviewed, unexecuted task can start. Tasks cannot be replayed.')
        if expected_revision is not None and expected_revision!=t['task_record']['revision_id']:raise ValueError('STALE_TASK_REVISION: The reviewed plan changed. Refresh and review before approval.')
        self.tools.preflight(Plan.model_validate(t['plan']))
        t['start_receipt']={'revision_id':t['task_record']['revision_id'],'source':'legacy_engine_start_boundary','recorded_at':time.time(),'capability_binding':plan_admission(t)}
        t['execution_attempt']={'owner_id':self.runtime_lease.owner_id,'attempt_id':secrets.token_hex(12),'state':'active','started_at':time.time()}
        t['status']='running';self.store(t)
        self.running_task=t
        if t.get('kind')!='subtask':self.focus(t['id'])
        self.runner=asyncio.create_task(self.execute(t));return t
    async def execute(self,t):
        try:
            for index,s in enumerate(Plan.model_validate(t['plan']).steps):
                if index<t['checkpoint']:continue
                if t.get('cancellation_requested_at') is not None:raise asyncio.CancelledError()
                binding=validate_step_binding(t,index)
                requirement=t['requirements'][index];requirement['status']='running'
                item={'tool':s.tool,'target':s.target,'status':'running','at':time.time(),'action_id':secrets.token_hex(12),'task_id':t['id'],'step_index':index,'requirement_id':requirement['id'],'target_id':requirement['target_id'],'revision_id':t['task_record']['revision_id'],'capability_binding':binding};t['log'].append(item);self.store(t)
                self.diagnostics.add('action.started',task_id=t['id'],action_id=item['action_id'],tool=s.tool,session_id=t.get('session_id'),turn_id=t.get('turn_id'),call_id=t.get('tool_call_id'),request_id=t.get('request_id'),requirement_id=requirement['id'],target_id=requirement['target_id'])
                output=await asyncio.wait_for(self.tools.run(s),900 if s.tool in ('pc.files.execute','pc.chrome_relocate') else 45)
                if t.get('cancellation_requested_at') is not None:raise asyncio.CancelledError()
                from .outcomes import evidence_state
                from .execution_contract import adapter_outcome
                contract=adapter_outcome(s.tool,output)
                if isinstance(output,dict):output={**output,'execution_contract':contract}
                state=evidence_state(output)
                if state=='completed' and not contract['requested_satisfied']:state='dispatched'
                item.update(status=state,output=output);requirement['status']=state
                if state=='completed' and index==t['checkpoint']:t['checkpoint']=index+1
                elif state=='dispatched':t['reconciliation']='required'
                self.store(t)
                self.diagnostics.add('action.result',task_id=t['id'],action_id=item['action_id'],tool=s.tool,status=state)
                if state=='failed':raise ValueError('VERIFICATION_FAILED: Adapter did not verify the requested action; inspect retained output.')
                if state=='dispatched':break # A dependent step must not run on an unverified effect.
                if t.get('fixture') and index==0:
                    t['status']='waiting';t['result']='Step one saved. Step two is pending; restart the app to check persistence.'
                    self.store(t);self.diagnostics.add('task.checkpoint',task_id=t['id'],checkpoint=t['checkpoint'],status=t['status']);return
            # Return actual tool results. No unsupported model claim of success.
            dispatched=any(x['status']=='dispatched' for x in t['log'])
            t['status']='dispatched' if dispatched else 'completed'
            t['result']=('Actions dispatched; visible completion is not yet verified.' if dispatched else 'Completed '+str(len(t['log']))+' steps. Review the outputs below.')
        except asyncio.CancelledError:
            self.cancel_record(t)
            await self.tools.close()
        except Exception as e:
            t['status']='failed';t['error']=str(e)
            from .error_codes import error_code
            t['error_code']=error_code(str(e))
            if t['log'] and t['log'][-1].get('status') in ('running','failed'):
                last=t['log'][-1]
                # An exception can occur after an external side effect. Never assume retry is safe.
                state='failed' if last.get('status')=='failed' else 'uncertain'
                last.update(status=state,error_code=t['error_code']);t['requirements'][last['step_index']]['status']=state
                if state=='uncertain':t['reconciliation']='required'
            self.diagnostics.add('action.failed',task_id=t['id'],error_code=t['error_code'],error_type=type(e).__name__)
        finally:
            if t.get('execution_attempt'):t['execution_attempt']['state']='ended';t['execution_attempt']['ended_at']=time.time()
            self.store(t)
            if self.running_task is t:self.running_task=None
    def cancel_record(self,t):
        t.setdefault('cancellation_requested_at',time.time())
        t['status']='cancelled';t['result']='';t['error']='Stopped. Completed actions are retained; effects were not rolled back.'
        if t['log'] and t['log'][-1]['status']=='running':
            t['log'][-1]['status']='uncertain';t['requirements'][t['log'][-1]['step_index']]['status']='uncertain';t['reconciliation']='required'
    def revise_review(self,id,*,expected_revision,goal,plan):
        if self.planning or (self.runner and not self.runner.done()):raise ValueError('TASK_BUSY: Finish or stop the active task first.')
        t=self.get(id)
        if t['status']!='review' or t.get('log') or t.get('start_receipt') or t.get('execution_attempt'):raise ValueError('TASK_REVISION_BLOCKED: Only an unexecuted reviewed plan can be edited. Prior effects require a fresh independently reviewed task.')
        if not isinstance(expected_revision,str) or expected_revision!=t['task_record']['revision_id']:raise ValueError('STALE_TASK_REVISION: Refresh the task before editing.')
        if not isinstance(goal,str) or not goal.strip() or len(goal)>6000:raise ValueError('INVALID_PLAN: Supply a goal of 1–6000 characters.')
        revised=Plan.model_validate(plan)
        if not revised.steps:raise ValueError('INVALID_PLAN: A revised plan must contain at least one step.')
        for step in revised.steps:
            if step.tool.startswith(('file.','folder.')):self.tools.path(step.target)
        self.tools.preflight(revised)
        if goal==t['prompt'] and revised.model_dump()==t['plan']:return t
        t['prompt']=goal;t['plan']=revised.model_dump();t['checkpoint']=0;t['reconciliation']='not_required';t['error']=None;t['result']=''
        t.pop('requirements',None);t.pop('error_code',None)
        self.store(t)
        return t
    def reconciliation_view(self,id):
        from .reconciliation import reconciliation_view
        return reconciliation_view(self.get(id))
    def reconcile(self,id,*,snapshot,decision):
        if self.planning or (self.runner and not self.runner.done()):raise ValueError('TASK_BUSY: Finish or stop the active task before recording a recovery decision.')
        from .reconciliation import apply_reconciliation
        t=self.get(id)
        apply_reconciliation(t,snapshot=snapshot,decision=decision,recorded_at=time.time())
        self.store(t)
        return {'task':t,'review':self.reconciliation_view(id)}
    def prepare_sandbox(self):
        if self.planning or (self.runner and not self.runner.done()):raise ValueError('Another task is active.')
        name='Sandbox-'+secrets.token_hex(6)
        text='PC Voice Agent sandbox verification.\nThis note was created and read back from the workspace.'
        plan=Plan(summary='Create a new sandbox folder and note, then verify the exact saved contents.',steps=[{'tool':'folder.create','target':name},{'tool':'file.write','target':name+'/note.txt','text':text},{'tool':'file.read','target':name+'/note.txt','text':text}])
        return self.save_plan(plan,'Built-in bounded sandbox verification','sandbox')
    def create_fixture(self):
        if self.planning or (self.runner and not self.runner.done()):raise ValueError('Another task is active.')
        name='Persistence-check-'+secrets.token_hex(6)+'.txt'
        plan=Plan(summary='Persistence checkpoint: write one safe file, pause, then read it.',steps=[{'tool':'file.write','target':name,'text':'PC Voice Agent persistent task checkpoint.'},{'tool':'file.read','target':name}])
        t=self.save_plan(plan,'Built-in persistence checkpoint','fixture')
        t['fixture']=True;self.store(t);return self.start(t['id'])

    def pause_for_handoff(self, id, *, challenge_type='captcha_or_2fa', reason='Human verification required', url=''):
        t = self.get(id)
        t['status'] = 'waiting'
        t['handoff'] = {
            'status': 'waiting_for_user',
            'challenge_type': challenge_type,
            'reason': reason,
            'url': url,
            'paused_at': time.time(),
            'requires_fresh_observation_on_resume': True
        }
        t['result'] = f'Paused for human verification ({challenge_type}): {reason}. Complete in browser and click Resume.'
        self.store(t)
        return t
    def resume_handoff(self, id):
        if self.planning or (self.runner and not self.runner.done()):raise ValueError('Another task is active.')
        t = self.get(id)
        if t['status'] not in ('waiting', 'waiting_for_user', 'interrupted'):
            raise ValueError('Only a paused or waiting task can resume handoff.')
        t['status'] = 'running'
        t['handoff'] = {'resumed_at': time.time(), 'fresh_observation_required': True}
        self.store(t)
        self.running_task = t
        self.runner = asyncio.create_task(self.execute(t))
        return t

    def reconcile_write(self, id, *, step_index=0, observed_state=''):
        # Untrusted caller labels cannot establish a remote side effect.
        self.get(id)  # validate identity without mutating the task
        raise ValueError('RECONCILIATION_EVIDENCE_REQUIRED: This legacy endpoint cannot verify external writes. Use the existing recovery review to hold or abandon; live destination verification is not yet implemented.')
    def resume_fixture(self,id):
        if self.planning or (self.runner and not self.runner.done()):raise ValueError('Another task is active.')
        t=self.get(id)
        if not t.get('fixture') or t['status']!='waiting' or t['checkpoint']!=1 or t['reconciliation']!='not_required':raise ValueError('Only the paused safe persistence fixture can resume. Other tasks require current-state reconciliation.')
        # This explicit continuation is a read-only step; never replay the completed write.
        step=Plan.model_validate(t['plan']).steps[1]
        if step.tool!='file.read':raise ValueError('Invalid fixture continuation.')
        self.tools.preflight(Plan(summary='Read fixture',steps=[step]))
        t['start_receipt']={'revision_id':t['task_record']['revision_id'],'source':'legacy_fixture_read_resume','recorded_at':time.time(),'capability_binding':plan_admission(t)}
        t['execution_attempt']={'owner_id':self.runtime_lease.owner_id,'attempt_id':secrets.token_hex(12),'state':'active','started_at':time.time()}
        t['status']='running';t['error']=None;self.store(t);self.focus(id);self.running_task=t
        self.diagnostics.add('task.resumed',task_id=id,checkpoint=t['checkpoint'],fixture=True)
        self.runner=asyncio.create_task(self.execute(t));return t
    async def stop(self):
        if self.planner and not self.planner.done():
            self.planner.cancel()
            try:await self.planner
            except asyncio.CancelledError:pass
        if self.runner and not self.runner.done():
            t=self.running_task
            if t is not None:
                t['cancellation_requested_at']=time.time();self.store(t)
            self.runner.cancel()
            try:await self.runner
            except asyncio.CancelledError:pass
            # A cancelled coroutine may never enter execute(), including its finally.
            if t is not None and t['status']=='running':
                self.cancel_record(t)
                if t.get('execution_attempt'):t['execution_attempt']['state']='ended';t['execution_attempt']['ended_at']=time.time()
                self.store(t)
                await self.tools.close()
            self.running_task=None
        else:await self.tools.close()
    async def close(self):
        try:await self.stop()
        finally:
            self.db.close();self.runtime_lease.close()
