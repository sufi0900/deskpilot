import asyncio,json,secrets,time,re
from typing import Literal
import pydantic
from pydantic import BaseModel,Field
from .contracts import Step,Plan,_V2

if _V2:
    from pydantic import ConfigDict
    class Reply(BaseModel):
        model_config=ConfigDict(extra='forbid')
        reply:str=Field(min_length=1,max_length=1800)
        summary:str=Field(default='',max_length=2000)
        steps:list[Step]=Field(default_factory=list,max_length=8)
    class Turn(BaseModel):
        model_config=ConfigDict(extra='forbid')
        text:str=Field(min_length=1,max_length=16000)
        response_mode:Literal['text','voice_call']='text'
        modality:Literal['text','voice_note','voice_call']='text'
else:
    from .contracts import _Base
    class Reply(_Base):
        reply:str=Field(min_length=1,max_length=1800)
        summary:str=Field(default='',max_length=2000)
        steps:list[Step]=Field(default_factory=list,max_items=8)
    class Turn(_Base):
        text:str=Field(min_length=1,max_length=16000)
        response_mode:Literal['text','voice_call']='text'
        modality:Literal['text','voice_note','voice_call']='text'

def reply_schema():
    from .tool_policy import plan_schema
    schema=Reply.model_json_schema() if _V2 else Reply.schema()
    defs_key='$defs' if '$defs' in schema else 'definitions'
    p_schema=plan_schema()
    p_defs=p_schema.get('$defs') or p_schema.get('definitions') or {}
    if defs_key in schema and 'Step' in schema[defs_key] and 'Step' in p_defs:
        schema[defs_key]['Step']['properties']['tool']['enum']=p_defs['Step']['properties']['tool']['enum']
    return schema

def is_approval(text):
    approval=' '.join(re.sub(r'[^\w\s]','',text.casefold()).split())
    return approval in {'approve','approved','i approve','yes approve','approve it','approve and run','i approve it','yes run it','go ahead','yes go ahead','do it','just do it','run it','create it','create it now','just create it now','please create it','please create it now','i approve create it','i approve create it now','اپروو','میں اپروو کرتا ہوں','میں منظور کرتا ہوں'}

from .tool_policy import POLICY
SYSTEM=POLICY+' Return JSON matching the reply schema. This local conversational planner exposes plan operations only; top-level browser/file-preparation tools require Gemini or ChatGPT routing. Do not claim these top-level actions executed here. Use steps=[] for conversation; available simple creation and reads run automatically, other plans require review.'
class Conversations:
    def __init__(self,engine):
        self.engine=engine;self.sessions={};self.active=None
        engine.db.execute('CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY,data TEXT)');engine.db.commit()
        for id,raw in engine.db.execute('SELECT id,data FROM conversations').fetchall():
            old=json.loads(raw)
            if not old.get('closed'):
                old['closed']=True;old['interrupted']=True;self.save(old)
    def save(self,s):
        self.engine.db.execute('INSERT OR REPLACE INTO conversations VALUES(?,?)',(s['id'],json.dumps(s)));self.engine.db.commit()
    def start(self,model):
        if self.active:raise ValueError('End the current conversation first.')
        s={'id':secrets.token_hex(12),'model':model,'created':time.time(),'messages':[],'closed':False,'pending':None};self.sessions[s['id']]=s;self.active=s['id'];self.save(s);return {'id':s['id']}
    def get(self,id):
        s=self.sessions.get(id)
        if not s or s['closed']:raise ValueError('Conversation ended. Start a new session.')
        return s
    def discard(self,s):
        if s['pending']:
            task=self.engine.get(s['pending'])
            if task['status']=='review':task['status']='cancelled';task['error']='Replaced or ended conversation plan.';self.engine.store(task)
            s['pending']=None
    async def run_pending(self,s):
        task=self.engine.get(s['pending'])
        if task['status']!='review':return {'reply':'That plan is no longer awaiting approval. Please give a new instruction.','task':task}
        self.engine.start(task['id']);await self.engine.runner
        task=self.engine.get(task['id'])
        if task['status']=='completed':
            targets=[x['target'] for x in task['log'] if x['tool'] in ('folder.create','file.write')]
            reply='Completed and verified: '+(', '.join(targets) if targets else task['result'])
            inspections=[x['output'] for x in task['log'] if x['tool']=='pc.inspect']
            if inspections:
                item=inspections[-1]
                reply='Inspected '+item['path']+'. It is a '+item['type']+'. '+('Size: '+str(item['size_bytes'])+' bytes. ' if item['type']=='file' else 'Listed '+str(len(item.get('entries',[])))+' entries. ')+'The metadata is in the results. This alone cannot establish that deletion is safe.'
        else:reply='The task did not complete: '+str(task['error'])
        s['messages'].append({'role':'assistant','content':reply});s['messages']=s['messages'][-20:];self.save(s)
        return {'reply':reply,'task':task}
    async def turn(self,id,text):
        s=self.get(id);e=self.engine
        if e.planning or (e.runner and not e.runner.done()):raise ValueError('A task or conversation turn is active.')
        if is_approval(text):
            s['messages'].append({'role':'user','content':text});s['messages']=s['messages'][-20:];self.save(s)
            if not s['pending']:return {'reply':'There is no pending plan to approve. Tell me what you want to do.','task':None}
            return await self.run_pending(s)
        e.planning=True;e.planner=asyncio.current_task()
        try:
            context={'workspace':'Workspace-relative paths only','windows':[]}
            try:context['windows']=e.tools.windows()[1]
            except ValueError:pass
            if s['pending']:
                task=e.get(s['pending']);context['last_task']={k:task[k] for k in ['status','result','error','log']}
                for item in task['log']:
                    if item['status']=='completed' and item['tool'] in ('folder.create','file.write'):
                        from pathlib import PurePosixPath
                        target=item['target'].replace('\\','/')
                        s['current_folder']=target if item['tool']=='folder.create' else str(PurePosixPath(target).parent)
                        if s['current_folder']=='.':s['current_folder']=''
            context['current_folder']=s.get('current_folder')
            context['workspace_root']=e.tools.inventory()
            if s.get('current_folder'):context['current_folder_contents']=e.tools.inventory(s['current_folder'])
            messages=[{'role':'system','content':SYSTEM+'\nCurrent observations: '+json.dumps(context)[:20000]},*s['messages'][-12:],{'role':'user','content':text}]
            answer=Reply.model_validate_json(await e.model_call(messages,s['model'],reply_schema()))
            self.get(id)
            if answer.steps:
                for step in answer.steps:
                    if step.tool.startswith(('file.','folder.')):e.tools.path(step.target)
            if answer.steps:
                try:e.tools.preflight(Plan(summary=answer.summary or answer.reply,steps=answer.steps))
                except ValueError as conflict:
                    messages.extend([{'role':'assistant','content':answer.model_dump_json()},{'role':'user','content':'Plan validation failed: '+str(conflict)+' Correct the plan using the observations and requested destination/name, or ask for clarification with steps=[]. Do not claim execution.'}])
                    answer=Reply.model_validate_json(await e.model_call(messages,s['model'],reply_schema()))
                    self.get(id)
                    e.tools.preflight(Plan(summary=answer.summary or answer.reply,steps=answer.steps))
            if answer.steps:self.discard(s)
            task=None
            if answer.steps:
                task=e.save_plan(Plan(summary=answer.summary or answer.reply,steps=answer.steps),text,s['model']);s['pending']=task['id']
            s['messages'].extend([{'role':'user','content':text},{'role':'assistant','content':answer.reply}]);s['messages']=s['messages'][-20:];self.save(s)
            if task and all(step.tool in ('folder.create','file.read','windows.list','pc.inspect') or step.tool=='file.write' and step.target.lower().endswith(('.txt','.md','.csv','.json')) for step in answer.steps):
                # Release planning ownership before starting the validated execution lane.
                e.planning=False;e.planner=None
                return await self.run_pending(s)
            if task and task['status']=='review':answer.reply='The plan is ready: '+task['plan']['summary']+'. Say approve or go ahead to run this plan. You can also use the approval button.'
            return {'reply':answer.reply,'task':task}
        finally:e.planning=False;e.planner=None
    async def end(self,id):
        s=self.get(id);s['closed']=True;self.active=None
        # Cancel only this app's single active planning/execution lane.
        await self.engine.stop();self.discard(s);self.save(s);return {'ended':True}
