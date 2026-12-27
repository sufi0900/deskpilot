"""Dependency-isolated startup regression checks; only SQLite migration executes.

Load the unmodified Engine class AST with constructor dependencies injected.
No model, browser or Windows dependencies are needed for these checks.
"""
import ast,asyncio,json,secrets,sqlite3,tempfile,time,unittest
from pathlib import Path
from unittest.mock import patch

from agent.task_records import sync_task_record,task_record_context
from agent.capabilities import plan_admission,validate_step_binding

ROOT=Path(__file__).resolve().parents[1]
def engine_class():
    namespace=dict(__name__='agent.core',__package__='agent',sync_task_record=sync_task_record,task_record_context=task_record_context,plan_admission=plan_admission,validate_step_binding=validate_step_binding,asyncio=asyncio,json=json,secrets=secrets,sqlite3=sqlite3,time=time,Path=Path,SYSTEM='')
    diagnostic={}
    exec(compile((ROOT/'agent/diagnostics.py').read_text(),str(ROOT/'agent/diagnostics.py'),'exec'),diagnostic)
    namespace['Diagnostics']=diagnostic['Diagnostics']
    tree=ast.parse((ROOT/'agent/core.py').read_text())
    engine=next(n for n in tree.body if isinstance(n,ast.ClassDef) and n.name=='Engine')
    exec(compile(ast.Module(body=[engine],type_ignores=[]),str(ROOT/'agent/core.py'),'exec'),namespace)
    return namespace['Engine']

class Connection(sqlite3.Connection):
    def __init__(self,*a,**kw):
        super().__init__(*a,**kw);self.statements=[];self.set_trace_callback(self.statements.append)

class MigrationTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name)
        self.Engine=engine_class()
    def tearDown(self):self.temp.cleanup()
    def seed(self,count=1000):
        db=sqlite3.connect(self.root/'tasks.sqlite3')
        db.execute('CREATE TABLE tasks(id TEXT PRIMARY KEY,data TEXT)')
        rows=[]
        for i in range(count):
            task={'id':f'{i:024x}','created':i,'prompt':'owner task','plan':{'summary':'saved','steps':[{'tool':'windows.list','target':'','text':''}]},'status':'completed','log':[{'status':'completed','tool':'windows.list','output':{'windows':[]}}],'result':'verified result','error':None}
            rows.append((task['id'],json.dumps(task)))
        db.executemany('INSERT INTO tasks VALUES(?,?)',rows);db.commit();db.close()
    def open(self,factory=Connection):
        connect=sqlite3.connect
        with patch.object(sqlite3,'connect',lambda *a,**kw:connect(*a,factory=factory,**kw)):
            return self.Engine(self.root,tools=object())
    def test_bulk_commit_and_repeat_start_is_read_only_for_tasks(self):
        self.seed();e=self.open()
        self.assertEqual(sum(x.startswith('UPDATE tasks') for x in e.db.statements),1000)
        # Two schema commits plus diagnostics, then one migration commit, not 1000.
        self.assertLessEqual(sum(x=='COMMIT' for x in e.db.statements),4)
        before=e.db.execute('SELECT rowid,id,data FROM tasks ORDER BY rowid').fetchall()
        self.assertEqual([r[1] for r in before],[f'{i:024x}' for i in range(1000)])
        e.focus(f'{42:024x}');e.db.close();e.runtime_lease.close();e=self.open()
        self.assertFalse(any(x.startswith(('UPDATE tasks','INSERT OR REPLACE INTO tasks')) for x in e.db.statements))
        self.assertEqual(e.db.execute('SELECT rowid,id,data FROM tasks ORDER BY rowid').fetchall(),before)
        self.assertEqual(e.active_task()['id'],f'{42:024x}')
        self.assertEqual(e.get(f'{42:024x}')['result'],'verified result');e.db.close();e.runtime_lease.close()
    def test_interrupted_action_preserves_evidence_and_pending_step(self):
        self.seed(1);db=sqlite3.connect(self.root/'tasks.sqlite3')
        task=json.loads(db.execute('SELECT data FROM tasks').fetchone()[0])
        task['status']='running';task['log'][0]['status']='running'
        task['plan']['steps'].append({'tool':'file.read','target':'saved.txt','text':''})
        db.execute('UPDATE tasks SET data=?',(json.dumps(task),));db.commit();db.close()
        e=self.open();t=e.get(task['id'])
        self.assertEqual(t['status'],'interrupted');self.assertEqual(t['reconciliation'],'required')
        self.assertEqual([x['status'] for x in t['requirements']],['uncertain','pending'])
        self.assertEqual(t['log'][0]['output'],{'windows':[]});e.db.close();e.runtime_lease.close()
    def test_failed_bulk_migration_rolls_back_every_row(self):
        self.seed(3);connections=[]
        class Broken(Connection):
            def executemany(self,sql,rows):
                self.execute(sql,rows[0]);raise sqlite3.OperationalError('simulated migration failure')
            def __init__(self,*a,**kw):super().__init__(*a,**kw);connections.append(self)
        with self.assertRaises(sqlite3.OperationalError):self.open(Broken)
        for c in connections:c.close()
        db=sqlite3.connect(self.root/'tasks.sqlite3')
        for row in db.execute('SELECT data FROM tasks'):
            self.assertNotIn('requirements',json.loads(row[0]))
        db.close()

if __name__=='__main__':unittest.main()
