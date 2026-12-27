import copy
import pytest
from agent.core import Engine
from agent.live_tools import LiveTools

class Chrome:
 supports_discovery_packet=True
 def __init__(self):
  self.forms=[{'id':'form-a','title':'Draft A','fields':[{'id':x,'label':x.title(),'semantic':x,'value':v,'editable':True} for x,v in [('recipient','old@example.invalid'),('subject','Old'),('body','Keep')]]}]
 def session_identity(self):return 'profile-one'
 async def inspect_forms(self,tab):return {'content':{'frames':[{'frame_id':0,'chrome_document_id':'doc-one','document_token':'token','forms':copy.deepcopy(self.forms)}]}}
 async def read_form(self,tab,form_id,frame,doc,observed=None):return {'form_snapshot':form_id,'content':{'form':copy.deepcopy(next(f for f in self.forms if f['id']==form_id))}}

@pytest.mark.asyncio
async def test_public_form_id_title_alias_and_followup_value(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);chrome=Chrome();e.tools.chrome=chrome
 e.tools.browser_tabs=lambda:{'available':True,'control':True,'browser_session_id':'profile-one','tabs':[{'id':7,'windowId':2,'url':'https://example.com/practice','title':'Practice','active':True}]}
 writes=[]
 async def write(tab,snapshot,operation,owner,changes):
  writes.append(copy.deepcopy(changes));form=next(f for f in chrome.forms if f['id']==snapshot)
  for change in changes:next(f for f in form['fields'] if f['id']==change['field_id'])['value']=change['text']
  return {'status':'completed','verified':True,'content':{'form':copy.deepcopy(form)}}
 live.form_tasks.run=write
 sid=live.start(direct=True,structured=True)['id'];live.input(sid,'Set all three fields')
 fields=[{'field':'recipient','text':'sufian@gmail.com'},{'field':'subject','text':'Proposal'},{'field':'body','text':'Offline communication project'}]
 await live.tool(sid,'intent','record_task_intent',{'transition':'new','goal':'Update Draft A','target_context':'form-a','operations':[{'target':x['field'],'operation':'replace','value':x['text']} for x in fields]})
 result=await live.tool(sid,'write','revise_browser_form',{'tab_id':7,'form':'Draft A','fields':fields})
 assert result['requested_satisfied'] and len(writes)==1 and len(writes[0])==3
 assert live.foundation.current()['status']=='completed'
 # A correction changes only the latest explicit recipient; it is not a new compose.
 live.input(sid,'Change recipient to test@example.invalid')
 await live.tool(sid,'correct','record_task_intent',{'transition':'correction','operations':[{'target':'recipient','operation':'replace','value':'test@example.invalid'}]})
 result=await live.tool(sid,'write-next','revise_browser_form',{'tab_id':7,'form':'form-a','fields':[{'field':'recipient','text':'test@example.invalid'}]})
 assert result['requested_satisfied'] and chrome.forms[0]['fields'][0]['value']=='test@example.invalid'
 assert chrome.forms[0]['fields'][1]['value']=='Proposal'
 # A bound goal cannot silently migrate to another document, form, tab or profile.
 goal=live.foundation.current();identity={k:goal['execution_target'][k] for k in ('route','browser_session_id','tab_id','frame_id','document_id','form_id','window_id')}
 for key in ('browser_session_id','window_id','tab_id','document_id','form_id'):
  with pytest.raises(ValueError,match='INTENT_TARGET_CONFLICT'):live.foundation.bind_browser_form(sid,live.active['turn'],{**identity,key:'different'},chrome.forms[0])
 await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_generic_scope_requires_one_selected_form_and_wrong_draft_stays_blocked(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);f=live.foundation
 f.capture('s',1,'Edit the selected Gmail draft')
 f.record('s',1,{'transition':'new','goal':'Edit selected draft','target_context':'Gmail','operations':[{'target':'recipient','operation':'replace','value':'sufian@gmail.com'}]})
 identity={'route':'personal_extension','browser_session_id':'p','tab_id':1,'frame_id':0,'document_id':'d','form_id':'f'};form={'id':'f','title':'New Message'}
 with pytest.raises(ValueError,match='INTENT_TARGET_CONFLICT'):f.bind_browser_form('s',1,identity,form,allow_generic=False)
 assert f.bind_browser_form('s',1,identity,form,allow_generic=True)['execution_target']['form_id']=='f'
 f.capture('s',2,'Update Draft B');f.record('s',2,{'transition':'new','goal':'Update Draft B','target_context':'Draft B'})
 with pytest.raises(ValueError,match='INTENT_TARGET_CONFLICT'):f.bind_browser_form('s',2,identity,{'id':'f','title':'Draft A'})
 await e.close()
