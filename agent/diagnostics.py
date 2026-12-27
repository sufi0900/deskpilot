import json,time
class Diagnostics:
    def __init__(self,db):
        from agent.audit import Audit
        self.audit=Audit(db)
        self.db=db;db.execute('CREATE TABLE IF NOT EXISTS diagnostics(id INTEGER PRIMARY KEY, data TEXT)');db.commit()
    def add(self,kind,**values):
        record={'at':time.time(),'stage':kind,**values}
        print('[PC Voice Agent] '+json.dumps(record),flush=True)
        self.db.execute('INSERT INTO diagnostics(data) VALUES(?)',(json.dumps({'at':time.time(),'kind':kind,**values}),));self.db.execute('DELETE FROM diagnostics WHERE id NOT IN (SELECT id FROM diagnostics ORDER BY id DESC LIMIT 300)');self.db.commit()
    def export(self):
        import platform
        from .tool_policy import REGISTRY
        return {'c1_audit':self.audit.export(),'environment':{'python':platform.python_version(),'platform':platform.system(),'registry_version':REGISTRY['version']},'version':2,'events':[json.loads(x[0]) for x in self.db.execute('SELECT data FROM diagnostics ORDER BY id')]}

# Audit metadata has a separate bounded table and never includes raw source values.
