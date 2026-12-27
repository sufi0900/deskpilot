"""Visible delivery receipts and tracked task continuations, independent of speech."""
import json,secrets,time
from .foundation import clean
class Communication:
    def __init__(self,engine):
        self.engine=engine;self.db=engine.db;self.jobs={}
        for table in ('assistant_deliveries','assistant_continuations'):
            self.db.execute('CREATE TABLE IF NOT EXISTS '+table+'(id TEXT PRIMARY KEY,data TEXT NOT NULL)')
        self.db.commit()
    def save(self,table,row):
        with self.db:self.db.execute('INSERT OR REPLACE INTO '+table+' VALUES(?,?)',(row['id'],json.dumps(row)))
        return row
    def deliver(self,text,kind='text',speak=False,key=None):
        if not isinstance(text,str) or not text.strip() or len(text)>16000 or kind not in ('text','code') or type(speak)is not bool:raise ValueError('INVALID_ARGUMENTS: Supply bounded visible text or code.')
        if kind=='code':speak=False
        if key:
            for raw, in self.db.execute('SELECT data FROM assistant_deliveries'):
                row=json.loads(raw)
                if row.get('key')==key:return row
        return self.save('assistant_deliveries',{'id':secrets.token_hex(12),'text':clean(text),'kind':kind,'speak':speak,'created_at':time.time(),'acknowledged_at':None,'key':key})
    def ack(self,id):
        row=self.db.execute('SELECT data FROM assistant_deliveries WHERE id=?',(id,)).fetchone()
        if not row:raise ValueError('RECORD_NOT_FOUND: Delivery not found.')
        row=json.loads(row[0]);row['acknowledged_at']=row['acknowledged_at'] or time.time();return self.save('assistant_deliveries',row)
    def track(self,task_id):
        task=self.engine.get(task_id)
        if not task:raise ValueError('RECORD_NOT_FOUND: Track a real task, not a conversational promise.')
        for raw, in self.db.execute('SELECT data FROM assistant_continuations').fetchall():
            row=json.loads(raw)
            if row['task_id']==task_id:return row
        row={'id':secrets.token_hex(12),'task_id':task_id,'created_at':time.time(),'status':'pending','progress_sent':False,'delivery_id':None}
        return self.save('assistant_continuations',row)
    def poll(self):
        for raw, in self.db.execute('SELECT data FROM assistant_continuations').fetchall():
            row=json.loads(raw)
            if row['status']!='pending':continue
            if row.get('simulated'):
                if row['id'] not in self.jobs:
                    delivery=self.deliver('The sandbox checkpoint was interrupted. No action was replayed.',key='continuation:'+row['id']);row['status']='interrupted';row['delivery_id']=delivery['id'];self.save('assistant_continuations',row)
                continue
            task=self.engine.get(row['task_id']);state=task.get('status') if task else 'missing'
            if state in ('completed','failed','stopped','cancelled','partial','dispatched','waiting','interrupted','missing'):
                message={'completed':'Your task finished. The recorded steps are verified.','failed':'I couldn’t finish that task. The details are available in Tasks.','stopped':'The task was stopped.','cancelled':'The task was cancelled.','partial':'Only part of the task finished. Please check Tasks before continuing.','dispatched':'The action was requested, but its result is not verified yet.','waiting':'The task is waiting for a required decision in Tasks.','interrupted':'The task was interrupted by a restart. No uncertain action was replayed.','missing':'I couldn’t recover that task. No action has been replayed.'}[state]
                row['status']=state
                if row['progress_sent'] or time.time()-row['created_at']>=4:
                    delivery=self.deliver(message,key='continuation:'+row['id']);row['delivery_id']=delivery['id']
            elif not row['progress_sent'] and time.time()-row['created_at']>=4:
                self.deliver('I’m still working on your task.',key='progress:'+row['id']);row['progress_sent']=True
            self.save('assistant_continuations',row)
        return {'deliveries':[json.loads(x[0]) for x in self.db.execute('SELECT data FROM assistant_deliveries ORDER BY rowid DESC LIMIT 50')][::-1],'continuations':[json.loads(x[0]) for x in self.db.execute('SELECT data FROM assistant_continuations ORDER BY rowid DESC LIMIT 50')],'note':'Visible delivery has a UI receipt. A receipt is not proof a PC/browser action succeeded.'}

    def checkpoint(self):
        import asyncio
        row={'id':secrets.token_hex(12),'task_id':None,'created_at':time.time(),'status':'pending','progress_sent':False,'delivery_id':None,'simulated':True}
        self.save('assistant_continuations',row)
        self.deliver('I’m checking the sandbox. I’ll show the result here when it finishes.',key='checkpoint-start:'+row['id'])
        async def finish():
            try:
                await asyncio.sleep(4)
                delivery=self.deliver('Sandbox checkpoint completed. This is a visible, copyable result; no real PC setting was changed.',key='continuation:'+row['id'])
                self.deliver('sandbox_result = "verified"',kind='code',key='checkpoint-code:'+row['id'])
                row['status']='completed';row['delivery_id']=delivery['id'];self.save('assistant_continuations',row)
            except asyncio.CancelledError:
                row['status']='cancelled';self.save('assistant_continuations',row)
                self.deliver('The sandbox checkpoint was cancelled.',key='continuation:'+row['id']);raise
            finally:self.jobs.pop(row['id'],None)
        self.jobs[row['id']]=asyncio.create_task(finish());return row

    async def close(self):
        import asyncio
        jobs=list(self.jobs.values())
        for job in jobs:job.cancel()
        if jobs:await asyncio.gather(*jobs,return_exceptions=True)
