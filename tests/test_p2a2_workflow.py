import types
import pytest
from agent.controlled_forms import ControlledForms
from agent.chrome_control import ChromeControl

ARGS={'tab_id':7,'form':'Draft A','fields':[{'field':'recipient','text':'test@example.invalid'},{'field':'subject','text':'New subject'},{'field':'body','text':'New body'}]}
SESSION={'turn':1,'input':'Update all three fields in Draft A'}
@pytest.mark.asyncio
async def test_discovery_read_three_fields_without_model_ids_and_verify():
 events=[]
 async def inspect(tab):
  events.append('discover');return {'content':{'frames':[{'frame_id':2,'chrome_document_id':'fresh-doc','forms':[{'id':'fresh-form','title':'Draft A'},{'id':'other-form','title':'Draft B'}]}]}}
 async def read(*ids):
  events.append('read');assert ids==(7,'fresh-form',2,'fresh-doc')
  return {'form_snapshot':'server-token','content':{'form':{'fields':[{'id':x,'label':x,'semantic':x} for x in ('recipient','subject','body')]}}}
 async def write(tab,token,op,goal,**kw):
  events.append('write');assert token=='server-token';assert len(kw['changes'])==3
  assert [x['field_id'] for x in kw['changes']]==['recipient','subject','body']
  return {'status':'completed','verified':True}
 chrome=types.SimpleNamespace(inspect_forms=inspect,read_form=read)
 c=ControlledForms(types.SimpleNamespace(tools=types.SimpleNamespace(chrome=chrome),diagnostics=types.SimpleNamespace(add=lambda *a,**k:None)),types.SimpleNamespace(run=write))
 result=await c.run(SESSION,ARGS);assert result['status']=='completed' and events==['discover','read','write']
@pytest.mark.asyncio
async def test_stale_before_write_rediscovers_once():
 calls=[]
 async def inspect(tab):return {'content':{'frames':[{'frame_id':0,'chrome_document_id':'new','forms':[{'id':'form','title':'Draft A'}]}]}}
 async def read(*args):
  calls.append('read')
  if len(calls)==1:raise ValueError('STALE_FORM: Old document')
  return {'form_snapshot':'new','content':{'form':{'fields':[{'id':'body','label':'Body','semantic':'body'}]}}}
 async def write(*a,**kw):calls.append('write');return {'status':'completed','verified':True}
 c=ControlledForms(types.SimpleNamespace(tools=types.SimpleNamespace(chrome=types.SimpleNamespace(inspect_forms=inspect,read_form=read)),diagnostics=types.SimpleNamespace(add=lambda *a,**k:None)),types.SimpleNamespace(run=write))
 r=await c.run(SESSION,{**ARGS,'fields':[ARGS['fields'][2]]});assert r['status']=='completed' and calls==['read','read','write']
@pytest.mark.asyncio
async def test_ambiguous_form_never_writes():
 async def inspect(tab):return {'content':{'frames':[{'frame_id':0,'chrome_document_id':'doc','forms':[{'id':'one','title':'Draft A'},{'id':'two','title':'Draft A'}]}]}}
 c=ControlledForms(types.SimpleNamespace(tools=types.SimpleNamespace(chrome=types.SimpleNamespace(inspect_forms=inspect)),diagnostics=types.SimpleNamespace(add=lambda *a,**k:None)),None)
 r=await c.run(SESSION,ARGS);assert r['errorCode']=='FORM_TARGET_AMBIGUOUS' and r['status']=='blocked'
@pytest.mark.asyncio
async def test_reload_waits_for_new_complete_document(tmp_path):
 c=ChromeControl(tmp_path,lambda:{'tabs':[{'id':7,'url':'https://example.invalid/'}]});events=[]
 async def run(kind,*args):
  events.append(kind)
  if kind=='reload':return {'status':'dispatched'}
  return {'content':{'ready':True,'document_id':'old' if len(events)==1 else 'new'}}
 c.run=run;r=await c.reload_ready(7);assert r['verified'] and events==['ready','reload','ready']
@pytest.mark.asyncio
async def test_reload_retry_finishes_original_goal():
 events=[]
 c=ControlledForms(types.SimpleNamespace(tools=types.SimpleNamespace(chrome=types.SimpleNamespace()),diagnostics=None),None)
 key=(7,'draft a');c.jobs[key]={'turn':1,'state':'blocked','args':ARGS,'goal':'Original three-field request'}
 async def reload(tab):events.append('reload-ready');return {'verified':True}
 async def run(session,args):events.append('edit');assert session['input']=='Original three-field request' and args==ARGS;return {'status':'completed','message':'Done'}
 c.engine.tools.chrome.reload_ready=reload;c.run=run
 r=await c.reload_retry({**SESSION,'turn':2,'input':'Reload and try again'},7);assert r['status']=='completed' and events==['reload-ready','edit']
