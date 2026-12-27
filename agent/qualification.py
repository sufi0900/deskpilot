"""Held-out executor curriculum. Provider interpretation remains separately unmeasured."""
import json,secrets,sqlite3,time
from pathlib import Path
from .foundation import Foundation
from .execution_contract import execution_outcome
class Qualification:
    def __init__(self,db):
        self.db=db;db.execute('CREATE TABLE IF NOT EXISTS qualification_reports(id TEXT PRIMARY KEY,data TEXT NOT NULL)');db.commit()
    def run(self):
        cases=json.loads((Path(__file__).resolve().parents[1]/'knowledge'/'qualification-cases.json').read_text());results=[]
        for case in cases:
            db=sqlite3.connect(':memory:');db.execute('CREATE TABLE task_scope(key TEXT PRIMARY KEY,value TEXT)');f=Foundation(db)
            try:
                f.capture('eval',1,case['input']);goal=f.record('eval',1,{'transition':'new','goal':case['input'],'operations':case['operations'],'constraints':['Preserve omitted fields']})['goal'];gid=goal['id']
                if case['kind']=='interruption':
                    f.capture('eval',2,'What time is it?');f.record('eval',2,{'transition':'side_question'});assert f.current()['id']==gid
                if case['kind']=='correction':
                    f.capture('eval',2,'Change the subject to Revised');f.record('eval',2,{'transition':'correction','operations':[{'target':'subject','operation':'replace','value':'Revised'}]})
                if case['kind']=='cancel':
                    f.capture('eval',2,'Stop');f.record('eval',2,{'transition':'cancel'});assert f.current()['status']=='cancelled'
                elif case['kind']=='ambiguity':
                    assert execution_outcome({'status':'blocked'})['requested_satisfied'] is False
                    assert f.current()['id']==gid
                elif case['kind']=='uncertain':assert not execution_outcome({'verified':True,'reconciliation':'required'})['requested_satisfied']
                else:
                    run=f.practice('new');r=f.operate_practice(run['id'],f.current()['operations']);assert r['verified'];assert r['run']['fields']['body']=='Preserve this body'
                    for op in f.current()['operations']:assert r['run']['fields'][op['target']]==op.get('value','')
                    if case['kind']=='restart':
                        f=Foundation(db);assert f.current()['id']==gid
                    if case['kind']=='provider_change':assert f.current()['id']==gid # provider-neutral state, not a remote call
                results.append({'id':case['id'],'kind':case['kind'],'passed':True,'input_variant':case['input_variant']})
            except Exception as e:results.append({'id':case['id'],'kind':case['kind'],'passed':False,'error_type':type(e).__name__})
            finally:db.close()
        report={'id':secrets.token_hex(12),'created_at':time.time(),'kind':'deterministic_executor','passed':sum(r['passed'] for r in results),'total':len(results),'results':results,'provider_evaluation':{'status':'not_run','model':None,'intent_accuracy':None,'tool_selection_accuracy':None,'retrieval_comparison':None},'note':'Supplied structured operations test the executor. Inputs are held-out scenario fixtures, not model predictions. Provider-change checks use provider-neutral storage, not live API sessions.'}
        with self.db:self.db.execute('INSERT INTO qualification_reports VALUES(?,?)',(report['id'],json.dumps(report)))
        return report
    def status(self):return {'reports':[json.loads(r[0]) for r in self.db.execute('SELECT data FROM qualification_reports ORDER BY rowid DESC LIMIT 10')]}
