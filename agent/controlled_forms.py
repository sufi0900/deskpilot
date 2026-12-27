"""One bounded form workflow; snapshots remain executor-owned."""
import asyncio
from .execution_contract import execution_outcome

class ControlledForms:
    def __init__(self,engine,forms):self.engine=engine;self.forms=forms;self.jobs={};self.lock=asyncio.Lock()
    async def run(self,session,args,validate_target=None):
        key=(args['tab_id'],args.get('form','').strip().casefold())
        async with self.lock:
            previous=self.jobs.get(key)
            if previous and previous['state'] in ('completed','blocked') and session['turn']>previous['turn']:
                self.jobs.pop(key);previous=None
            if previous and previous['state'] in ('blocked','uncertain','completed'):
                return {'status':'blocked','errorCode':'TASK_STOPPED','message':'This operation has already finished or stopped. A new owner instruction is required before another attempt.','interaction_state':previous['state']}
            job={'state':'working','read_attempts':0,'turn':session['turn'],'write_started':False,'args':args.copy(),'goal':session['input']};self.jobs[key]=job
            chrome=self.engine.tools.chrome
            try:
                for attempt in range(2):
                    job['read_attempts']+=1
                    try:
                        resolved=await self.resolve(args)
                        job['resolved']=resolved
                        job['phase']='read'
                        read=await chrome.read_form(args['tab_id'],resolved['form_id'],resolved['frame_id'],resolved['document_id'],observed=resolved['packet']) if resolved.get('packet') is not None and getattr(chrome,'supports_discovery_packet',False) else await chrome.read_form(args['tab_id'],resolved['form_id'],resolved['frame_id'],resolved['document_id']);break
                    except ValueError as error:
                        if attempt or not str(error).startswith(('PAGE_LOADING:','STALE_FORM:')):raise
                        await asyncio.sleep(.4)
                job['adapter_version']=read['content'].get('adapter_version');form=read['content']['form'];changes=[];seen=set()
                if validate_target:validate_target(resolved,form)
                for change in args['fields']:
                    name=change['field'];rows=[f for f in form['fields'] if f.get('semantic')==name or f['label']==name]
                    if len(rows)!=1 or name in seen:raise ValueError('INVALID_TARGET: Field is missing or ambiguous; no changes were made.')
                    seen.add(name);changes.append({'field_id':rows[0]['id'],'text':change['text'],'mode':change.get('mode','replace')})
                # One write only. Existing snapshot checks protect intervening owner edits.
                job['write_started']=True;job['phase']='write_verify'
                result=await self.forms.run(args['tab_id'],read['form_snapshot'],'browser.form.edit',session['input'],changes=changes)
                job['conflict']=result.get('conflict');job['error']=result.get('error') or ''
                if result.get('status')=='failed' and result.get('error') and not result.get('changed_fields'):
                    job['state']='blocked';job['error']=result['error']
                    return {**result,'status':'blocked','interaction_state':'blocked','requested_satisfied':False,'reconciliation':'not_required','message':'The page changed before the edit started. No fields were changed.','read_attempts':job['read_attempts']}
                contract=execution_outcome(result,ready=result.get('submission_ready'),evidence={'task_id':result.get('task',{}).get('id'),'verified':result.get('verified') is True})
                result={**result,**contract}
                job['state']=contract['interaction_state']
                return {**result,'interaction_state':job['state'],'message':'Done—the draft is updated.' if job['state']=='completed' else 'I could only finish part of the update. Please check the result before we continue.','read_attempts':job['read_attempts']}
            except ValueError as error:
                job['state']='uncertain' if job['write_started'] and not str(error).startswith(('FORM_CONFLICT:','INVALID_ARGUMENTS:','INVALID_TARGET:','STALE_FORM:')) else 'blocked';job['error']=str(error)
                return {'status':'blocked','error':str(error),'errorCode':str(error).split(':')[0],'interaction_state':job['state'],'message':'I couldn’t match that draft to the current task, so I left it unchanged.' if str(error).startswith('INTENT_TARGET_CONFLICT:') else 'I couldn’t finish updating the draft. The details are available in Diagnostics.','read_attempts':job['read_attempts']}
            except BaseException:
                job['state']='uncertain' if job['write_started'] else 'blocked'
                raise
            finally:
                self.engine.diagnostics.add('workflow.form',state=job['state'],read_attempts=job['read_attempts'],tab_id=args['tab_id'],phase=job.get('phase','resolve'),adapter_version=job.get('adapter_version'),conflict=job.get('conflict'),fields_requested=len(args['fields']),error_code=job.get('error','').split(':')[0] or None,form_id=job.get('resolved',{}).get('form_id'))
    def resume(self,session,args):
        key=(args['tab_id'],args.get('form','').strip().casefold());job=self.jobs.get(key)
        if not job or session['turn']<=job['turn']:raise ValueError('WAITING_FOR_OWNER: A new owner instruction is required.')
        if job['state']=='uncertain':raise ValueError('RECONCILIATION_REQUIRED: Inspect current fields before proposing a new revision; do not replay this operation.')
        self.jobs.pop(key);return {'status':'ready','note':'New owner turn recorded. Inspect the current target before submitting another revision.'}

    async def reconcile(self,session,args):
        key=(args['tab_id'],args.get('form','').strip().casefold());job=self.jobs.get(key)
        if not job or session['turn']<=job['turn']:raise ValueError('WAITING_FOR_OWNER: A new owner instruction is required to reconcile.')
        resolved=await self.resolve(args)
        read=await self.engine.tools.chrome.read_form(args['tab_id'],resolved['form_id'],resolved['frame_id'],resolved['document_id'])
        job['state']='blocked'
        return {**read,'interaction_state':'waiting_for_owner','message':'Current fields inspected. Ask the owner whether a further revision is needed; do not replay the previous write.'}

    async def resolve(self,args):
        packet=await self.engine.tools.chrome.inspect_forms(args['tab_id'])
        query=args.get('form','').strip().casefold()
        candidates=[(frame,f) for frame in packet.get('content',{}).get('frames',[]) for f in frame.get('forms',[])]
        matches=[(frame,f) for frame,f in candidates if (f.get('id','').casefold()==query or f.get('title','').strip().casefold()==query or any(x.get('semantic')=='subject' and x.get('preview','').strip().casefold()==query for x in f.get('fields',[])))] if query else candidates
        if not matches:raise ValueError('FORM_TARGET_NOT_FOUND: The requested draft is not visible in the permitted tab; no changes were made.')
        if len(matches)!=1:raise ValueError('FORM_TARGET_AMBIGUOUS: I need a more specific draft name before changing anything.')
        frame,form=matches[0]
        return {'form_id':form['id'],'frame_id':frame['frame_id'],'document_id':frame['chrome_document_id'],'packet':packet}
    async def reload_retry(self,session,tab_id):
        matches=[(key,j) for key,j in self.jobs.items() if key[0]==tab_id]
        if not matches:raise ValueError('INVALID_TARGET: No previous form operation exists for this tab.')
        if not matches:raise ValueError('FORM_TARGET_NOT_FOUND: The requested draft is not visible in the permitted tab; no changes were made.')
        if len(matches)!=1:raise ValueError('FORM_TARGET_AMBIGUOUS: More than one stopped form exists on this tab.')
        key,job=matches[0]
        if session['turn']<=job['turn']:raise ValueError('WAITING_FOR_OWNER: A new owner retry instruction is required.')
        if job['state']=='uncertain':raise ValueError('RECONCILIATION_REQUIRED: Inspect the previous write before attempting another.')
        if job['state']=='completed':return {'status':'completed','interaction_state':'completed','message':'That draft was already updated; I haven’t repeated the changes.'}
        ready=await self.engine.tools.chrome.reload_ready(tab_id)
        self.jobs.pop(key)
        result=await self.run({**session,'input':job['goal']},job['args'])
        return {**result,'reload':ready}
