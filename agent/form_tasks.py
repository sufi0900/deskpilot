"""Scoped form edits with persistent field requirements in the existing task ledger."""
import asyncio,secrets,time

class FormTasks:
    def __init__(self,engine):self.engine=engine;self.lock=asyncio.Lock()
    def begin(self,old,request,kind):
        form=old['spec']['expected'];now=time.time()
        t={'id':secrets.token_hex(12),'created':now,'prompt':request,'model':'form-adapter','plan':{'summary':kind+': '+form['title'],'steps':[]},'status':'running','log':[],'result':'','error':None,'checkpoint':0,'reconciliation':'not_required','requirements':[{'id':secrets.token_hex(12),'target_id':f['id'],'label':f['label'],'tool':kind,'target':f['label'],'status':'pending','required':f['required']} for f in form['fields']], 'form_target':{k:old['spec'][k] for k in ('form_id','frame_id','chrome_document_id','document_token')},'tab_id':old['tab_id'],'form_before':form}
        parent=self.engine.active_task()
        if parent and parent.get('status') not in ('completed','cancelled','failed','unsupported'):
            t.update(kind='subtask',parent_goal_id=parent['id'])
        else:t['kind']='goal'
        self.engine.store(t)
        if t['kind']=='goal':self.engine.focus(t['id'])
        return t
    async def run(self,tab_id,snapshot,operation,request='',**kwargs):
        async with self.lock:
            chrome=self.engine.tools.chrome;old=chrome.form_snapshot(tab_id,snapshot)
            task=self.begin(old,request,operation);action_id=secrets.token_hex(12)
            item={'tool':operation,'action_id':action_id,'task_id':task['id'],'status':'running','target':old['spec']['form_id'],'at':time.time()};task['log'].append(item);self.engine.store(task)
            self.engine.diagnostics.add('form.started',task_id=task['id'],action_id=action_id,tab_id=tab_id,form_id=old['spec']['form_id'])
            try:
                if operation=='browser.form.edit':result=await chrome.patch_form(tab_id,snapshot,kwargs['changes'])
                elif operation=='browser.form.attach':
                    artifact=self.engine.tools.artifacts.inspect(kwargs['artifact_id'])['artifact']
                    result=await chrome.upload_form_artifact(tab_id,snapshot,kwargs['field_id'],artifact)
                elif operation=='browser.form.click':result=await chrome.click_form(tab_id,snapshot,kwargs['label'])
                else:raise ValueError('INVALID_ARGUMENTS: Unsupported form operation.')
                content=result.get('content',{});task['form_after']=content.get('form');item['output']=result
                status=result.get('status','failed');item['status']=status
                task['status']=status
                after=content.get('form',{});missing=after.get('missing_fields',[])
                if operation=='browser.form.edit' and result.get('verified') is True:
                    # Editing success is independent of submission readiness. Empty
                    # required fields can be the owner's explicitly requested outcome.
                    for req in task['requirements']:req['status']='completed'
                    task['submission_ready']=after.get('ready',False)
                    task['submission_missing_fields']=missing
                else:
                    for req in task['requirements']:req['status']='uncertain' if status in ('partial','dispatched') else status
                task['checkpoint']=0
                for req in task['requirements']:
                    if req['status']!='completed':break
                    task['checkpoint']+=1
                task['reconciliation']='required' if status in ('partial','dispatched') else 'not_required'
                task['conflict']=content.get('conflict')
                if content.get('error'):task['error']=content['error']
                task['result']='Fields verified; message remains unsent.' if task['status']=='completed' else 'Partial or dispatched result. Check unmet fields and retained evidence; message remains unsent.'
                task['error']=content.get('error')
                self.engine.store(task)
                return {**result,'status':task['status'],'task':task,'unmet_fields':[] if result.get('verified') else missing,'submission_missing_fields':missing,'submission_ready':after.get('ready',False),'error':content.get('error'),'errorCode':str(content.get('error','')).split(':')[0] or None,'conflict':content.get('conflict'),'changed_fields':content.get('changed_fields',[]),'note':'Field editing and attachment dispatch never send a message. DOM retention is not remote save confirmation.'}
            except BaseException as exc:
                task['status']='interrupted' if isinstance(exc,asyncio.CancelledError) else 'failed'
                task['error']=str(exc) or 'Form operation interrupted; inspect current values before retrying.'
                task['reconciliation']='required';item['status']='uncertain'
                for req in task['requirements']:req['status']='uncertain'
                self.engine.store(task);raise
            finally:
                self.engine.diagnostics.add('form.result',task_id=task['id'],action_id=action_id,status=task['status'],reconciliation=task['reconciliation'])
