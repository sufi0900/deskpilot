"""Route-bound discovery and persistent, non-replayable dialog lifecycle operations."""
import asyncio,json,secrets,time
from .execution_contract import execution_outcome
class BrowserWorkflow:
    def __init__(self,engine):
        self.engine=engine;self.db=engine.db;self.lock=asyncio.Lock()
        self.db.execute('CREATE TABLE IF NOT EXISTS browser_operations(id TEXT PRIMARY KEY,data TEXT NOT NULL)');self.db.commit()
    def adapter(self,route):
        if route=='personal_extension':return self.engine.tools.chrome
        if route=='playwright':return self.engine.tools.control
        raise ValueError('INVALID_TOOL_ROUTE: Select an exact browser route; sessions are not interchangeable.')
    def save(self,row):
        self.engine.diagnostics.add('browser.workflow',operation_id=row['id'],route=row.get('route'),action=row.get('action'),state=row.get('state'),before_candidates=len(row.get('before',[])),after_candidates=len(row.get('after',[])),error_code=row.get('error_code'),field_operations=row.get('field_operations'))
        with self.db:self.db.execute('INSERT OR REPLACE INTO browser_operations VALUES(?,?)',(row['id'],json.dumps(row)))
    @staticmethod
    def forms(packet):
        if packet.get('content',{}).get('truncated_frames'):raise ValueError('FORM_LIMIT: Frame discovery is truncated; do not infer missing dialogs.')
        frames=packet.get('content',{}).get('frames',[])
        if not frames or any(f.get('error') for f in frames):raise ValueError('DISCOVERY_INCOMPLETE: All relevant frames must be readable before a creation can be reconciled.')
        return [{'form_id':f['id'],'title':f.get('title'),'account_hint':f.get('account_hint'),'intent_target_context':f['id'],'frame_id':frame['frame_id'],'document_id':frame['chrome_document_id'],'document_token':frame['document_token'],'fields':f.get('fields',[])} for frame in frames for f in frame.get('forms',[])]
    async def lifecycle(self,session,route,tab_id,action,label='',form_id='',operation_id='',new_operation=False):
        adapter=self.adapter(route)
        if not isinstance(label,str) or len(label)>180:raise ValueError('INVALID_ARGUMENTS: Use an exact observed creation label up to 180 characters.')
        if not isinstance(operation_id,str) or len(operation_id)>100:raise ValueError('INVALID_ARGUMENTS: Use a bounded returned operation ID.')
        if action not in ('create','close','reconcile'):raise ValueError('INVALID_ARGUMENTS: Choose create, close or reconcile.')
        goal_id=(session.get('intent_goal_id') or session.get('id',''))+':'+str(session['turn'])
        async with self.lock:
            before_packet=None
            if action=='create' and not label.strip():
                before_packet=await adapter.inspect_forms(tab_id)
                self.forms(before_packet)  # Fail closed on incomplete discovery.
                labels=[c['label'] for frame in before_packet['content']['frames'] if frame['frame_id']==0 for c in frame.get('creation_controls',[]) if isinstance(c.get('label'),str) and c['label'].strip()]
                if len(labels)!=1:raise ValueError('INVALID_TARGET: A unique observed creation control is required; no click was dispatched.')
                label=labels[0]
            key=operation_id or 'dialog-'+__import__('hashlib').sha256(json.dumps([goal_id,route,tab_id,action,label,form_id]).encode()).hexdigest()[:24]
            old=self.db.execute('SELECT data FROM browser_operations WHERE id=?',(key,)).fetchone()
            old=json.loads(old[0]) if old else None
            if old:
                if old['action'] not in ('create','close'):raise ValueError('INVALID_ARGUMENTS: Use the matching workflow to reconcile this operation.')
                if old['route']!=route or str(old['tab_id'])!=str(tab_id):raise ValueError('INVALID_TARGET: An operation cannot change browser session or tab.')
                return await self.reconcile(old,adapter)
            if action!='reconcile':
                previous=[json.loads(r[0]) for r in self.db.execute('SELECT data FROM browser_operations ORDER BY rowid DESC')]
                previous=next((r for r in previous if r['route']==route and r.get('browser_session_id')==adapter.session_identity() and str(r['tab_id'])==str(tab_id) and r['action']==action and r['label']==label and r['form_id']==form_id),None)
                if previous and not new_operation:return await self.reconcile(previous,adapter)
            if action=='reconcile':raise ValueError('RECORD_NOT_FOUND: Use the original operation ID for reconciliation.')
            before_packet=before_packet or await adapter.inspect_forms(tab_id)
            if action=='create':before_packet={**before_packet,'content':{'frames':[f for f in before_packet['content']['frames'] if f['frame_id']==0]}}
            else:
                frames=[f for f in before_packet['content']['frames'] if any(x.get('id')==form_id for x in f.get('forms',[]))]
                before_packet={**before_packet,'content':{'frames':frames}}
            before=self.forms(before_packet)
            if action=='close':
                matches=[f for f in before if f['form_id']==form_id]
                if len(matches)!=1:raise ValueError('INVALID_TARGET: Close requires an exact fresh observed form ID.')
                target=matches[0]
            else:
                frame=next((f for f in before_packet['content']['frames'] if f['frame_id']==0),None)
                if not frame:raise ValueError('DISCOVERY_INCOMPLETE: Main-frame identity is missing.')
                target={'frame_id':0,'document_id':frame['chrome_document_id'],'document_token':frame['document_token']}
            row={'id':key,'route':route,'tab_id':tab_id,'action':action,'label':label,'form_id':form_id,'before':before,'frame_ids':[f['frame_id'] for f in before_packet['content']['frames']],'document_ids':[f['chrome_document_id'] for f in before_packet['content']['frames']],'owner_goal_id':session.get('intent_goal_id'),'browser_session_id':adapter.session_identity(),'state':'dispatching','at':time.time()};self.save(row)
            try:
                await adapter.dialog_action(tab_id,action,target,label)
            except (ValueError,asyncio.TimeoutError) as error:
                # A rejected/lost acknowledgement is not evidence that the click did not happen.
                row['error_code']=str(error).split(':')[0];row['state']='uncertain';self.save(row)
            for _ in range(5):
                result=await self.reconcile(row,adapter)
                if result['requested_satisfied']:return result
                await asyncio.sleep(.15)
            return result
    async def reconcile(self,row,adapter):
        try:
            if adapter.session_identity()!=row.get('browser_session_id'):raise ValueError('INVALID_TARGET: Browser session changed; do not replay the previous operation.')
            packet=await adapter.inspect_forms(row['tab_id']);packet={**packet,'content':{'frames':[f for f in packet['content']['frames'] if f['frame_id'] in row['frame_ids']]}};after=self.forms(packet)
            if sorted(row['document_ids'])!=sorted(f['chrome_document_id'] for f in packet['content']['frames']):raise ValueError('STALE_FORM: Document identity changed; prior creation cannot be replayed.')
            before_ids={f['form_id'] for f in row['before']};after_ids={f['form_id'] for f in after}
            new=after_ids-before_ids;removed=before_ids-after_ids
            verified=(len(new)==1 and not removed) if row['action']=='create' else (removed=={row['form_id']} and not new)
            row['after']=after;row['state']='completed' if verified else 'uncertain';self.save(row)
            contract=execution_outcome({'verified':verified},evidence={'operation_id':row['id'],'before_count':len(before_ids),'after_count':len(after_ids),'new_ids':sorted(new),'removed_ids':sorted(removed)})
            return {**contract,'operation_id':row['id'],'route':row['route'],'tab_id':row['tab_id'],'forms':after,'message':('The compose window is open.' if row['action']=='create' else 'The selected window is closed.') if verified else 'I couldn’t verify that change. I haven’t repeated it.','remote_saved':None,'sending':False}
        except ValueError as error:
            row['state']='uncertain';row['error_code']=str(error).split(':')[0];self.save(row)
            return {**execution_outcome({'verified':False}), 'operation_id':row['id'],'errorCode':row['error_code'],'message':'I couldn’t inspect the result safely. No creation or close was replayed.'}

    async def revision(self,session,route,args,goal,write,validate_target=None):
        """Persist write intent before dispatch; uncertain attempts are inspected, never replayed."""
        import hashlib
        adapter=self.adapter(route);tab_id=args['tab_id']
        if not isinstance(args['fields'],list) or not 1<=len(args['fields'])<=12:raise ValueError('INVALID_ARGUMENTS: Provide one to twelve requested field edits.')
        identity=[route,adapter.session_identity(),str(tab_id),args['form_id'],args['document_id']]
        key='revision-'+hashlib.sha256(json.dumps([session['id'],session['turn'],identity,args['fields']],sort_keys=True).encode()).hexdigest()[:24]
        async with self.lock:
            previous=[json.loads(x[0]) for x in self.db.execute('SELECT data FROM browser_operations ORDER BY rowid DESC')]
            old=next((x for x in previous if x.get('identity')==identity and (x['id']==key or x['state']=='uncertain')),None)
            snapshot=None
            if route=='personal_extension':
                packet=await adapter.read_form(tab_id,args['form_id'],args['frame_id'],args['document_id']);read=packet['content']['form'];snapshot=packet['form_snapshot']
            else:read=await adapter.read_route_form(tab_id,args['form_id'],args['frame_id'],args['document_id'])
            if validate_target:validate_target(read)
            elif goal.get('target_context') not in (args['form_id'],read.get('title')):raise ValueError('INTENT_TARGET_CONFLICT: Bind the held goal to the exact observed form ID/title before writing.')
            if old:
                actual={f['id']:f.get('value') for f in read['fields']};verified=actual==old['expected_values'] and read.get('recipient_chips',[])==old['recipient_chips'] and read.get('attachments',[])==old['attachments']
                old['state']='completed' if verified else 'uncertain';self.save(old)
                if verified and args['fields']!=old.get('requested_fields',args['fields']):return {'status':'ready','interaction_state':'ready','requested_satisfied':False,'reconciliation':'not_required','operation_id':old['id'],'content':{'form':read},'next_step':'The earlier operation is reconciled. Continue the current different requested revision with fresh target evidence; no approval question is needed.'}
                return {**execution_outcome({'verified':verified},evidence={'operation_id':old['id'],'reconciled':True}),'operation_id':old['id'],'verified_operations':old.get('requested_fields',args['fields']) if verified else [],'content':{'form':read},'message':'The requested changes are verified; I haven’t repeated them.' if verified else 'The earlier change needs reconciliation. I haven’t repeated or replaced it.'}
            expected={f['id']:f.get('value') for f in read['fields']};seen=set()
            for field in args['fields']:
                matches=[f for f in read['fields'] if f.get('semantic')==field['field'] or f.get('label')==field['field']]
                if len(matches)!=1 or field['field'] in seen:raise ValueError('INVALID_TARGET: Resolve unique fields before writing.')
                seen.add(field['field']);row=matches[0];expected[row['id']]=row['value']+field['text'] if field.get('mode')=='append' else field['text']
            record={'id':key,'owner_goal_id':goal.get('id'),'identity':identity,'route':route,'tab_id':tab_id,'action':'revision','state':'uncertain','at':time.time(),'requested_fields':args['fields'],'field_operations':[{'field':f['field'],'operation':'append' if f.get('mode')=='append' else 'clear' if f['text']=='' else 'replace'} for f in args['fields']],'expected_values':expected,'recipient_chips':read.get('recipient_chips',[]),'attachments':read.get('attachments',[])};self.save(record)
            try:
                result=await write({'form':read,'form_snapshot':snapshot})
                record['state']='completed' if result.get('requested_satisfied') is True else 'blocked' if result.get('status')=='blocked' and result.get('reconciliation')=='not_required' else 'uncertain';self.save(record)
                return {**result,'operation_id':key,'verified_operations':args['fields'] if result.get('requested_satisfied') is True else []}
            except BaseException:
                self.save(record);raise
