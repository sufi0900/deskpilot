"""F1 task intent and bounded experience storage. No browser or filesystem actions."""
import json,re,secrets,time
from datetime import datetime,timezone

OPS={'create','read','select','replace','append','clear','remove','close','restore','submit'}
def clean(text):
    return re.sub(r'(?:gsk_|sk-proj-|AIza)[A-Za-z0-9_-]+','[redacted]',str(text))[:16000]
class Foundation:
    def __init__(self,db):
        self.db=db;self.chat_id='0'*24
        db.execute('CREATE TABLE IF NOT EXISTS foundation_goals(id TEXT PRIMARY KEY,data TEXT NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS foundation_inputs(session TEXT,turn INTEGER,text TEXT,PRIMARY KEY(session,turn))')
        db.execute('CREATE TABLE IF NOT EXISTS foundation_experiences(id TEXT PRIMARY KEY,data TEXT NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS foundation_practice(id TEXT PRIMARY KEY,data TEXT NOT NULL)')
        db.commit()
    def capture(self,session,turn,text):
        with self.db:self.db.execute('INSERT OR REPLACE INTO foundation_inputs VALUES(?,?,?)',(session,turn,clean(text)))
    def current(self):
        row=self.db.execute("SELECT value FROM task_scope WHERE key='foundation_goal'").fetchone()
        if not row:return None
        goal=self.db.execute('SELECT data FROM foundation_goals WHERE id=?',(row[0],)).fetchone()
        return json.loads(goal[0]) if goal else None
    def record(self,session,turn,args):
        row=self.db.execute('SELECT text FROM foundation_inputs WHERE session=? AND turn=?',(session,turn)).fetchone()
        if not row:raise ValueError('INTENT_SOURCE_REQUIRED: Capture the current owner input first.')
        transition=args['transition'];operations=args.get('operations',[])
        if transition not in ('new','continue','correction','side_question','cancel'):raise ValueError('INVALID_TRANSITION: Choose an advertised intent transition.')
        if goal_id:=args.get('goal_id'):
            if not self.current() or self.current()['id']!=goal_id:raise ValueError('GOAL_CONFLICT: Re-read the current goal before correcting it.')
        if len(operations)>12:raise ValueError('INVALID_ARGUMENTS: At most twelve requested operations.')
        seen=set()
        for op in operations:
            if op['operation'] not in OPS or not op.get('target') or len(op['target'])>500:raise ValueError('INVALID_ARGUMENTS: Unsupported operation or target.')
            if op['target'] in seen:raise ValueError('INVALID_ARGUMENTS: One operation per target in a revision.')
            seen.add(op['target'])
            if op['operation'] in ('replace','append') and 'value' not in op:raise ValueError('INVALID_ARGUMENTS: An edit requires an explicit value.')
            if op['operation']=='clear' and op.get('value','')!='':raise ValueError('INVALID_ARGUMENTS: Clear cannot contain replacement text.')
        goal=self.current()
        if transition=='side_question':
            if operations:raise ValueError('INVALID_ARGUMENTS: A side question cannot change the pending goal.')
            self.experience(goal['id'] if goal else None,'side_question','recorded',None,False)
            return {'goal':goal,'transition':transition,'note':'Pending goal unchanged. No action authorization added.'}
        if transition=='new':
            if not args.get('goal','').strip():raise ValueError('INVALID_ARGUMENTS: A new goal needs its owner-facing description.')
            goal={'chat_id':self.chat_id,'id':secrets.token_hex(12),'original_request':row[0],'goal':clean(args['goal']),'operations':[],'constraints':[],'revisions':[],'status':'pending','created':time.time(),'verified_targets':[],'target_context':args.get('target_context',''),'scope':args.get('target_context',''),'authorization':{'source':'owner_input','session':session,'turn':turn,'expands_tool_permissions':False},'completion_conditions':[],'unresolved_ambiguity':[],'child_actions':[]}
        elif not goal or goal['status']=='cancelled':raise ValueError('NO_ACTIVE_GOAL: Establish the intended new goal explicitly.')
        # Merge by exact target; omitted targets remain unchanged.
        merged={x['target']:x for x in goal['operations']}
        changed={x['target'] for x in operations}
        goal['verified_targets']=[x for x in goal.get('verified_targets',[]) if x not in changed]
        if args.get('target_context') is not None and args['target_context']!=goal.get('target_context',''):
            if transition!='new':
                bound=goal.get('execution_target',{})
                if not bound or str(args['target_context']).strip().casefold() not in {str(bound.get('form_id','')).casefold(),str(bound.get('title','')).casefold()}:raise ValueError('TARGET_SCOPE_CHANGED: Call record_task_intent with transition=new for the newly requested target, preserving only the owner-requested field operations. Do not ask routine approval.')
                goal['target_context']=args['target_context']
        for op in operations:merged[op['target']]={**{k:clean(v) for k,v in op.items()},**({'value':''} if op['operation']=='clear' else {})}
        goal['operations']=list(merged.values())
        for key in ('completion_conditions','unresolved_ambiguity'):
            if key in args:goal[key]=[clean(x) for x in args[key]][:12]
        goal['constraints']=list(dict.fromkeys(goal['constraints']+[clean(x) for x in args.get('constraints',[])]))[-20:]
        goal['revisions']=(goal['revisions']+[{'session':session,'turn':turn,'owner_request':row[0],'transition':transition,'recorded_at':datetime.now(timezone.utc).isoformat()}])[-20:]
        goal['updated']=time.time();goal['status']='cancelled' if transition=='cancel' else 'pending'
        with self.db:
            self.db.execute('INSERT OR REPLACE INTO foundation_goals VALUES(?,?)',(goal['id'],json.dumps(goal)))
            self.db.execute('INSERT OR REPLACE INTO task_scope VALUES(?,?)',('foundation_goal',goal['id']))
        return {'goal':goal,'transition':transition,'note':'Persisted interpretation of owner intent. Not current target evidence, permission expansion or authorization to replay. Sending/removal requires its own exact authorized workflow.'}
    def bind_browser_form(self,session,turn,identity,form,aliases=(),allow_generic=False):
        """Ground textual intent once in fresh identity, never in a guessed label."""
        goal=self.current()
        if not goal or not goal.get('revisions') or goal['revisions'][-1]['session']!=session or goal['revisions'][-1]['turn']!=turn:
            raise ValueError('INTENT_REQUIRED: Record the current owner instruction before binding a form.')
        def norm(value):return str(value or '').strip().casefold()
        keys=('route','browser_session_id','tab_id','frame_id','document_id','form_id')
        target={key:str(identity[key]) for key in keys}
        if identity.get('window_id') is not None:target['window_id']=str(identity['window_id'])
        previous=goal.get('execution_target')
        if previous and any(str(previous.get(key))!=target[key] for key in target):
            raise ValueError('INTENT_TARGET_CONFLICT: The bound form changed. Discover the intended form and record a new goal; do not replay the old edit.')
        context=norm(goal.get('target_context'))
        direct={norm(form.get('id')),norm(form.get('title'))}-{''}
        # Broad aliases are safe only for one freshly discovered form in the selected tab.
        generic={'selected draft','selected form','current draft','current form','selected tab','gmail','gmail compose','compose','email','draft'}
        if not previous and context and context not in direct and not (allow_generic and context in generic|{norm(x) for x in aliases}):
            raise ValueError('INTENT_TARGET_CONFLICT: Record the same requested field operations with target_context equal to the freshly observed form ID/title. Use transition=new only if the owner switched targets; no routine approval is needed.')
        goal['execution_target']={**target,'title':form.get('title','')}
        with self.db:self.db.execute('UPDATE foundation_goals SET data=? WHERE id=?',(json.dumps(goal),goal['id']))
        return goal

    def verify_navigation(self,result):
        goal=self.current()
        if not goal or goal.get('target_context')!='browser_navigation' or result.get('requested_satisfied') is not True:return
        evidence=result.get('evidence',{})
        if evidence.get('tab_active') is not True or evidence.get('window_focused') is not True:return
        goal['status']='completed';goal['verified_targets']=['browser_navigation'];goal['navigation_evidence']=evidence
        with self.db:self.db.execute('UPDATE foundation_goals SET data=? WHERE id=?',(json.dumps(goal),goal['id']))
    def verify_fields(self,result,changes,target_context=''):

        goal=self.current()
        if not goal or goal['status']=='cancelled' or result.get('requested_satisfied') is not True:return
        if goal.get('target_context') and goal['target_context']!=target_context and target_context not in (goal.get('execution_target',{}).get('form_id'),goal.get('execution_target',{}).get('title')):return
        fields=result.get('content',{}).get('form',{}).get('fields',[])
        values={f.get('semantic',f.get('label','')):f.get('value') for f in fields}
        matched=set(goal.get('verified_targets',[]));changed={x['field'] for x in changes}
        for op in goal['operations']:
            if op['operation']=='append' and any(x.get('field')==op['target'] and x.get('mode')=='append' and x.get('text')==op.get('value') for x in result.get('verified_operations',[])):matched.add(op['target'])
            if op['target'] in changed and op['operation'] in ('replace','clear') and op['target'] in values and values[op['target']]==op.get('value',''):
                matched.add(op['target'])
        goal['verified_targets']=sorted(matched)
        if goal['operations'] and all(op['target'] in matched for op in goal['operations']):goal['status']='completed'
        with self.db:self.db.execute('UPDATE foundation_goals SET data=? WHERE id=?',(json.dumps(goal),goal['id']))
    def export(self):
        records={name:[json.loads(r[0]) for r in self.db.execute('SELECT data FROM '+table)] for name,table in [('goals','foundation_goals'),('experiences','foundation_experiences'),('practice','foundation_practice')]}
        records['inputs']=[{'session':r[0],'turn':r[1],'text':r[2]} for r in self.db.execute('SELECT session,turn,text FROM foundation_inputs')]
        return records
    def clear(self):
        with self.db:
            for table in ('foundation_goals','foundation_inputs','foundation_experiences','foundation_practice'):self.db.execute('DELETE FROM '+table)
            self.db.execute("DELETE FROM task_scope WHERE key='foundation_goal'")
        return {'cleared':True,'note':'Foundation records cleared. Existing task history and credentials are separate.'}
    def operate_practice(self,id,changes):
        run=self.practice('read',id)
        if not isinstance(changes,list) or not 1<=len(changes)<=3 or any(not isinstance(op,dict) or not isinstance(op.get('target'),str) or not isinstance(op.get('operation'),str) or not isinstance(op.get('value',''),str) or len(op.get('value',''))>12000 for op in changes):raise ValueError('INVALID_ARGUMENTS: At most three sandbox fields.')
        seen=set();after=dict(run['fields'])
        for op in changes:
            field=op['target'];mode=op['operation']
            if field not in after or field in seen or mode not in ('replace','append','clear'):raise ValueError('INVALID_ARGUMENTS: Use unique sandbox fields and supported operations.')
            seen.add(field)
            if mode=='clear' and op.get('value','')!='':raise ValueError('INVALID_ARGUMENTS: Clear requires an empty value.')
            value=clean(op.get('value',''))
            after[field]='' if mode=='clear' else after[field]+value if mode=='append' else value
        run['fields']=after;run['manual_operations']=changes;run['step']=0
        with self.db:self.db.execute('UPDATE foundation_practice SET data=? WHERE id=?',(json.dumps(run),id))
        saved=self.practice('read',id)
        return {'status':'completed','verified':saved['fields']==after,'simulated':True,'run':saved,'note':'Sandbox field state verified; no real adapter or model competence claim.'}
    def experience(self,goal_id,tool,status,error_code=None,simulated=False):
        record={'chat_id':self.chat_id,'id':secrets.token_hex(12),'goal_id':goal_id,'tool':clean(tool)[:80],'status':clean(status)[:60],'error_code':clean(error_code)[:80] if error_code else None,'simulated':simulated,'at':time.time(),'kind':'observed_outcome','promoted':False}
        with self.db:self.db.execute('INSERT INTO foundation_experiences VALUES(?,?)',(record['id'],json.dumps(record)))
        return record
    def context(self):
        return {'goal':self.current(),'experiences':[g for (data,) in self.db.execute('SELECT data FROM foundation_experiences ORDER BY rowid DESC') if (g:=json.loads(data)).get('chat_id','0'*24)==self.chat_id][:8],'note':'Historical intent/outcomes only. Re-observe live targets. Lessons are not validated skills; promotion and retrieval belong to F2/F3.'}
    def practice(self,action,id=None):
        if action=='new':
            run={'id':secrets.token_hex(12),'step':0,'fields':{'recipient':'sample@example.invalid','subject':'Old subject','body':'Preserve this body'},'goal':None,'checks':[],'simulated':True}
        else:
            row=self.db.execute('SELECT data FROM foundation_practice WHERE id=?',(id,)).fetchone()
            if not row:raise ValueError('PRACTICE_NOT_FOUND: Start a sandbox session.')
            run=json.loads(row[0])
            if action=='read':return run
            if run['step']>=4:return run
            step=run['step']
            if step==0:
                run['goal']={'id':secrets.token_hex(12),'request':'Clear Recipient and set Subject to Proposal; preserve Body','operations':[{'target':'recipient','operation':'clear','value':''},{'target':'subject','operation':'replace','value':'Proposal'}]}
                run['checks'].append('Goal captured; clear and replacement are explicit.')
            elif step==1:
                run['observation']=dict(run['fields']);run['checks'].append('Internal read retained the same goal; no write yet.')
            elif step==2:
                for op in run['goal']['operations']:run['fields'][op['target']]=op['value']
                assert run['fields']=={'recipient':'','subject':'Proposal','body':'Preserve this body'}
                run['document']={'title':run['fields']['subject'],'recipient':run['fields']['recipient'],'body':run['fields']['body'],'simulated':True};run['selected_skill']={'id':'skill-edit','version':1}
                run['checks'].append('The same clear/preserve operations transferred to an isolated temporary document record.')
                run['checks'].append('Requested edits verified; body preserved. Empty recipient does not invalidate the edit.')
            else:
                run['side_question']='A temporary question does not replace the goal.'
                run['goal']['operations'][1]['value']='Revised Proposal';run['fields']['subject']='Revised Proposal'
                if run.get('document'):run['document']['title']='Revised Proposal'
                run['checks'].append('Side question retained the goal; correction changed only Subject.')
            run['step']+=1
            self.experience(run['goal']['id'],'foundation.practice','verified_step',simulated=True)
        with self.db:self.db.execute('INSERT OR REPLACE INTO foundation_practice VALUES(?,?)',(run['id'],json.dumps(run)))
        return run
