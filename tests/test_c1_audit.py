import json,sqlite3
from agent.audit import Audit

def test_metadata_privacy_retention_and_clear():
 db=sqlite3.connect(':memory:');a=Audit(db)
 a.add('turn.input',chat_id='chat-a',turn_id=1,text='private',argument_keys=['text','gsk_secret'],model='sk-proj-secret')
 event=a.export()['events'][0]
 assert 'private' not in json.dumps(event) and 'gsk_secret' not in json.dumps(event)
 assert event['chat_id']=='chat-a' and event['turn_id']==1 and 'model' not in event
 for i in range(2005):a.add('tool.outcome',turn_id=i)
 assert len(a.export()['events'])==2000
 assert a.fingerprint('x')==a.fingerprint('x') and a.fingerprint('x')!=Audit(db).fingerprint('x')
 a.clear();assert a.export()['events']==[]
 db.close();a.add('test',turn_id=1);assert a.export()['available'] is False
