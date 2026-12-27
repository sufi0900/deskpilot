"""Evidence-gated procedure lifecycle. Stored guidance never authorizes live actions."""
import hashlib,json,secrets,time
from datetime import datetime,timezone
from .foundation import clean
from .knowledge import DEPENDENCIES,tokens

def stamp():return datetime.now(timezone.utc).isoformat()
def fail(message):raise ValueError('INVALID_ARGUMENTS: '+message)
class Learning:
    def __init__(self,db,foundation):
        self.db=db;self.foundation=foundation
        for table in ('learning_candidates','learning_trials','learning_events'):
            db.execute('CREATE TABLE IF NOT EXISTS '+table+'(id TEXT PRIMARY KEY,data TEXT NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS learning_environment(key TEXT PRIMARY KEY,value TEXT NOT NULL)');db.commit()
    def environment(self):
        row=self.db.execute("SELECT value FROM learning_environment WHERE key='sandbox_adapter'").fetchone()
        return {'execution_contract':DEPENDENCIES['execution_contract'],'sandbox_adapter':int(row[0]) if row else 1}
    def _put(self,table,row):
        with self.db:self.db.execute('INSERT OR REPLACE INTO '+table+' VALUES(?,?)',(row['id'],json.dumps(row)))
        return row
    def _get(self,table,id):
        row=self.db.execute('SELECT data FROM '+table+' WHERE id=?',(id,)).fetchone()
        if not row:raise ValueError('RECORD_NOT_FOUND: Select an existing learning record.')
        return json.loads(row[0])
    def event(self,kind,record_id,detail):return self._put('learning_events',{'id':secrets.token_hex(12),'kind':kind,'record_id':record_id,'detail':detail,'at':stamp()})
    def candidate(self,body):
        if not isinstance(body,dict) or set(body)-{'name','source','classification','scope','changes','note'}:fail('Unknown candidate fields.')
        name=body.get('name');source=body.get('source');kind=body.get('classification');scope=body.get('scope')
        if not isinstance(name,str) or not name.strip() or len(name)>160:fail('Supply a short procedure name.')
        if source not in ('demonstrated','self-learned'):fail('Choose demonstrated or self-learned provenance.')
        if kind not in ('code_defect','procedure','environment_fact','unsuitable'):fail('Classify the observation first.')
        if not isinstance(scope,str) or not scope.strip() or len(scope)>100:fail('Supply an explicit environment scope.')
        note=body.get('note','')
        if not isinstance(note,str) or len(note)>2000:fail('Use a bounded observation note, not hidden reasoning.')
        changes=body.get('changes',[])
        if kind=='procedure':self.validate_changes(changes)
        elif changes:fail('Only procedure candidates may include operations.')
        id='learned-'+secrets.token_hex(12)
        row={'id':id,'version':1,'name':clean(name),'source':source,'classification':kind,'scope':scope,'dependencies':self.environment(),'preconditions':['Exact owner scope and current target identity','Fresh observation before every write'],'parameters':['current_target'],'triggers':[clean(name)],'permitted_operations':['clear','replace','append'],'required_tools':['operate_practice_task'],'steps':changes,'success_checks':['Every requested field equals its expected value','All omitted fields remain unchanged','No change outside scope'],'constraints':['Never override standing orders','No permission expansion','Re-observe, resolve, act and verify every reuse'],'evidence':[],'validation_state':'repair_required' if kind=='code_defect' else 'rejected' if kind=='unsuitable' else 'candidate','note':clean(note),'created_at':stamp(),'input_contract':{'scope':'exact','changes':'bounded typed operations'},'output_contract':{'verified':'all requested and preserved fields checked'},'history':[]}
        self._put('learning_candidates',row);self.event('candidate_created',id,{'classification':kind,'source':source});return row
    def validate_changes(self,changes):
        if not isinstance(changes,list) or not 1<=len(changes)<=3:fail('A sandbox procedure requires one to three field operations.')
        seen=set()
        for op in changes:
            if not isinstance(op,dict) or set(op)-{'target','operation','value'} or op.get('target') not in ('recipient','subject','body') or op.get('operation') not in ('clear','replace','append'):fail('Only typed sandbox field operations are supported; no code or policy instructions.')
            if op['target'] in seen:fail('Use one operation per target.')
            seen.add(op['target'])
            if not isinstance(op.get('value',''),str) or len(op.get('value',''))>2000:fail('Use bounded text values.')
            if clean(op.get('value',''))!=op.get('value',''):fail('Do not store credentials in learned procedures.')
            if op['operation']=='clear' and op.get('value','')!='':fail('Clear requires an empty value.')
            if op['operation']!='clear' and 'value' not in op:fail('Provide explicit replacement/append text.')
    def trial(self,id):
        row=self._get('learning_candidates',id)
        if row['classification']!='procedure' or row['scope']!='sandbox:foundation':raise ValueError('VALIDATION_SCOPE_REQUIRED: This validator only certifies the isolated foundation sandbox, never live apps.')
        self.validate_changes(row['steps']);env=self.environment()
        if row['dependencies']!=env and self.db.execute('SELECT 1 FROM procedure_versions WHERE id=? AND version=?',(id,row['version'])).fetchone():row=self.revise(id,row['steps'])
        run=self.foundation.practice('new');before=dict(run['fields']);expected=dict(before)
        for op in row['steps']:expected[op['target']]='' if op['operation']=='clear' else expected[op['target']]+op['value'] if op['operation']=='append' else op['value']
        outcome=self.foundation.operate_practice(run['id'],row['steps']);after=self.foundation.practice('read',run['id'])['fields']
        regression=self.harness()
        trial={'id':secrets.token_hex(12),'candidate_id':id,'version':row['version'],'run_id':run['id'],'environment':env,'passed':outcome['verified'] is True and after==expected and regression['passed'],'evidence':{'before':before,'after':after,'expected':expected,'regression':regression},'at':stamp(),'simulated':True}
        self._put('learning_trials',trial);self.event('trial',id,{'trial_id':trial['id'],'passed':trial['passed']});return trial
    def harness(self):
        # Shared F0/F1 primitives, not a second executor. Every check uses fresh, disposable records.
        from .execution_contract import execution_outcome
        checks={}
        f=self.foundation;run=f.practice('new');r=f.practice('next',run['id']);goal=r['goal']['id'];checks['capture_goal']=bool(goal)
        r=f.practice('next',run['id']);checks['fresh_discovery']=r['observation']==r['fields'];checks['resolve_target']=set(r['observation'])=={'recipient','subject','body'};checks['substep_retains_goal']=r['goal']['id']==goal
        r=f.practice('next',run['id']);checks['verify_postconditions']=r['fields']=={'recipient':'','subject':'Proposal','body':'Preserve this body'}
        checks['success_not_readiness']=execution_outcome({'verified':True},ready=False)['requested_satisfied'] and not execution_outcome({'verified':True},ready=False)['ready_for_next_stage']
        checks['unverified_is_not_success']=not execution_outcome({'status':'completed'})['requested_satisfied']
        checks['uncertain_never_replayed_as_success']=not execution_outcome({'verified':True,'reconciliation':'required'})['requested_satisfied']
        r=f.practice('next',run['id']);checks['correction_preserves_body']=r['fields']['body']=='Preserve this body' and r['goal']['id']==goal and r['fields']['subject']=='Revised Proposal'
        return {'passed':all(checks.values()),'checks':checks,'kind':'deterministic_executor','note':'Nine contract checks; not nine-rule universal adapter certification or model comprehension.'}
    def promote(self,id):
        row=self._get('learning_candidates',id);env=self.environment()
        if row['validation_state']=='validated_for_environment' and row['dependencies']==env:return row
        if row['validation_state'] in ('rejected','repair_required') or row['classification']!='procedure':raise ValueError('PROMOTION_BLOCKED: Defects, facts and rejected data cannot become executable workarounds.')
        trials=[json.loads(x[0]) for x in self.db.execute('SELECT data FROM learning_trials')]
        valid=[t for t in trials if t['candidate_id']==id and t['version']==row['version'] and t['environment']==env and t['passed'] and t['simulated'] is True]
        if len({t['run_id'] for t in valid})<2:raise ValueError('PROMOTION_BLOCKED: Two independent current-version successful trials and shared regression checks are required.')
        row['history'].append({'version':row['version'],'validation_state':row['validation_state'],'at':stamp()});row['validation_state']='validated_for_environment';row['dependencies']=env;row['evidence']=[t['id'] for t in valid];row['validated_at']=stamp()
        raw=json.dumps(row,sort_keys=True);digest=hashlib.sha256(raw.encode()).hexdigest()
        old=self.db.execute('SELECT hash FROM procedure_versions WHERE id=? AND version=?',(id,row['version'])).fetchone()
        if old and old[0]!=digest:raise ValueError('PROCEDURE_VERSION_CONFLICT: Revise before replacing a procedure version.')
        with self.db:self.db.execute('INSERT OR IGNORE INTO procedure_versions VALUES(?,?,?,?)',(id,row['version'],raw,digest))
        self._put('learning_candidates',row);self.event('promoted',id,{'version':row['version'],'scope':row['scope']});return row
    def revise(self,id,changes):
        row=self._get('learning_candidates',id);self.validate_changes(changes)
        row['history'].append({'version':row['version'],'steps':row['steps'],'state':row['validation_state'],'at':stamp()});row['version']+=1;row['steps']=changes;row['evidence']=[];row['validation_state']='candidate';row['dependencies']=self.environment()
        self._put('learning_candidates',row);self.event('revised',id,{'version':row['version']});return row
    def reject(self,id):
        row=self._get('learning_candidates',id);row['validation_state']='rejected';self._put('learning_candidates',row);self.event('rejected',id,{});return row
    def rollback(self,id,version):
        current=self._get('learning_candidates',id)
        old=self.db.execute('SELECT data FROM procedure_versions WHERE id=? AND version=?',(id,version)).fetchone()
        if not old:raise ValueError('RECORD_NOT_FOUND: No retained validated version exists.')
        old=json.loads(old[0]);row=self.revise(id,old['steps']);row['rolled_back_from']=current['version'];row['validation_state']='needs_revalidation';self._put('learning_candidates',row);return row
    def change_sandbox_version(self):
        version=self.environment()['sandbox_adapter']+1
        with self.db:self.db.execute("INSERT OR REPLACE INTO learning_environment VALUES('sandbox_adapter',?)",(str(version),))
        self.event('sandbox_adapter_changed','sandbox',{'version':version});return self.status()
    def reuse(self,id):
        row=next((r for r in self.status()['candidates'] if r['id']==id),None)
        if not row or row['validation_state']!='validated_for_environment' or row['scope']!='sandbox:foundation':raise ValueError('REVALIDATION_REQUIRED: Reuse requires a validated procedure for this exact environment.')
        run=self.foundation.practice('new')
        result=self.foundation.operate_practice(run['id'],row['steps'])
        self.event('sandbox_reuse',id,{'run_id':run['id'],'verified':result['verified']})
        return {**result,'procedure_id':id,'version':row['version'],'note':'Fresh isolated target observed and postconditions checked. No live application was touched.'}
    def observe_sandbox(self,scratch,run_id,changes,outcome):
        # Scratch lives only in the current session; never persist hidden reasoning or each failed attempt.
        if outcome.get('verified') is not True:return None
        self.validate_changes(changes)
        key=hashlib.sha256(json.dumps(changes,sort_keys=True).encode()).hexdigest()
        entry=scratch.setdefault(key,{'run_ids':set(),'changes':changes})
        entry['run_ids'].add(run_id)
        if len(entry['run_ids'])<2:return None
        for row in self.status()['candidates']:
            if row['source']=='self-learned' and row['steps']==changes and row['scope']=='sandbox:foundation':return None
        row=self.candidate({'name':'Repeated verified sandbox procedure','source':'self-learned','classification':'procedure','scope':'sandbox:foundation','changes':changes,'note':'Two distinct verified sandbox observations; candidate only. Promotion still requires independent regression trials.'})
        row['observation_runs']=sorted(entry['run_ids']);self._put('learning_candidates',row);return row
    def lookup(self,query,scope):
        return [r for r in self.status()['candidates'] if r['scope']==scope and r['validation_state']=='validated_for_environment' and tokens(query)&tokens(r['name']+' '+' '.join(x['target'] for x in r['steps']))][:3]
    def status(self):
        env=self.environment();rows=[]
        for raw, in self.db.execute('SELECT data FROM learning_candidates ORDER BY rowid DESC LIMIT 100'):
            row=json.loads(raw)
            if row['validation_state']=='validated_for_environment' and row['dependencies']!=env:row['validation_state']='needs_revalidation'
            rows.append(row)
        return {'environment':env,'candidates':rows,'repair_queue':[r for r in rows if r['classification']=='code_defect'],'trials':[json.loads(x[0]) for x in self.db.execute('SELECT data FROM learning_trials ORDER BY rowid DESC LIMIT 100')],'note':'Validated scope is explicit. Sandbox evidence never qualifies a real website or Windows app. Reuse supplies hints; fresh observation and verification remain mandatory.'}
