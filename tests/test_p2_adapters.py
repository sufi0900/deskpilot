import asyncio,json,copy,types
from pathlib import Path
import pytest
from agent.chrome_control import ChromeControl
from agent.core import Engine
from agent.form_tasks import FormTasks
from agent.server import create_app
from agent.settings_control import open_settings
from fastapi.testclient import TestClient

FORM={'id':'form-a','title':'Draft A','fields':[{'id':'to','label':'Recipient','value':'first@example.invalid','required':True,'editable':True,'type':'email'},{'id':'subject','label':'Subject','value':'Old','required':True,'editable':True,'type':'text'},{'id':'body','label':'Body','value':'Keep original','required':True,'editable':True,'type':'textarea'}],'recipient_chips':[],'attachments':[],'missing_fields':[],'ready':True,'uploading':False}

@pytest.mark.asyncio
async def test_form_snapshot_bound_to_document_and_fields(tmp_path):
 c=ChromeControl(tmp_path,lambda:{})
 commands=[]
 async def run(kind,target,text=''):
  commands.append((kind,target,json.loads(text or '{}')))
  if kind=='forms':return {'content':{'frames':[{'frame_id':0,'chrome_document_id':'doc','document_token':'token','forms':[FORM]}]}}
  if kind=='form_read':return {'tab_id':3,'content':{'form':copy.deepcopy(FORM)}}
  return {'content':{'status':'completed','verified':True,'form':FORM}}
 c.run=run
 result=await c.read_form(3,'form-a',0,'doc');token=result['form_snapshot']
 with pytest.raises(ValueError,match='STALE_FORM'):c.form_snapshot(4,token)
 with pytest.raises(ValueError,match='INVALID_ARGUMENTS'):await c.patch_form(3,token,[{'field_id':'unknown','text':'wrong'}])
 assert token in c.forms
 result=await c.patch_form(3,token,[{'field_id':'body','text':'\nMore detail','mode':'append'}])
 spec=commands[-1][2]
 assert spec['expected']['fields'][2]['value']=='Keep original' and spec['changes'][0]['value']=='Keep original\nMore detail'
 assert spec['chrome_document_id']=='doc' and spec['form_id']=='form-a'
 assert result['verified']
 with pytest.raises(ValueError,match='STALE_FORM'):await c.patch_form(3,token,[{'field_id':'body','text':'again'}])

@pytest.mark.asyncio
async def test_verified_edit_separate_from_submission_readiness(tmp_path):
 e=Engine(tmp_path);forms=FormTasks(e);c=e.tools.chrome
 old={'tab_id':'3','at':__import__('time').time(),'spec':{'expected':copy.deepcopy(FORM),'form_id':'form-a','frame_id':0,'chrome_document_id':'doc','document_token':'token'}}
 c.forms['a'*24]=old
 async def patch(*args):
  after=copy.deepcopy(FORM);after['fields'][1]['value']='';after['missing_fields']=['subject'];after['ready']=False
  return {'status':'completed','verified':True,'content':{'form':after}}
 c.patch_form=patch
 result=await forms.run(3,'a'*24,'browser.form.edit','Improve body',changes=[{'field_id':'body','text':'Revised'}])
 assert result['status']=='completed' and result['task']['status']=='completed' and result['unmet_fields']==[]
 assert result['submission_missing_fields']==['subject'] and result['submission_ready'] is False
 assert e.active_task()['form_target']['form_id']=='form-a'
 tid=result['task']['id'];await e.close();e=Engine(tmp_path)
 assert e.active_task()['id']==tid and e.get(tid)['form_before']['fields'][2]['value']=='Keep original'
 await e.close()

@pytest.mark.asyncio
async def test_failed_form_write_requires_reconciliation(tmp_path):
 e=Engine(tmp_path);forms=FormTasks(e);c=e.tools.chrome
 c.forms['a'*24]={'tab_id':'3','at':__import__('time').time(),'spec':{'expected':FORM,'form_id':'form-a','frame_id':0,'chrome_document_id':'doc','document_token':'token'}}
 async def patch(*args):raise ValueError('PAGE_UNAVAILABLE: Tab changed after dispatch.')
 c.patch_form=patch
 with pytest.raises(ValueError):await forms.run(3,'a'*24,'browser.form.edit',changes=[])
 assert e.active_task()['reconciliation']=='required'
 assert e.active_task()['log'][0]['status']=='uncertain'
 await e.close()

@pytest.mark.asyncio
async def test_device_manager_verified_pid_and_os_error(tmp_path):
 folder=tmp_path/'System32';folder.mkdir();(folder/'mmc.exe').touch();(folder/'devmgmt.msc').touch()
 process=types.SimpleNamespace(pid=7,poll=lambda:None,returncode=None)
 result=await open_settings('device_manager',lambda:(None,[{'pid':7,'handle':9,'title':'Device Manager'}]),launch=lambda args:process,system=tmp_path)
 assert result['verified'] is True and result['windows'][0]['handle']==9
 def deny(args):raise OSError(5,'denied')
 with pytest.raises(ValueError,match='OS code 5'):await open_settings('device_manager',lambda:(None,[]),launch=deny,system=tmp_path)
 async def wait(_):pass
 result=await open_settings('device_manager',lambda:(None,[]),launch=lambda args:process,system=tmp_path,wait=wait)
 assert result['status']=='dispatched' and 'verified' not in result

@pytest.mark.asyncio
async def test_partial_file_batch_exposes_atomic_journal_and_remaining(tmp_path):
 from agent.file_operations import FileOperations
 files=FileOperations(tmp_path,[tmp_path]);base=tmp_path/'files';base.mkdir()
 for name in ('a.zip','b.zip'):(base/name).write_bytes(b'zip contents')
 plan=files.prepare_batch(str(base),[{'source':str(base/n),'destination':str(base/'Project'/n)} for n in ('a.zip','b.zip')])
 # Cause a racing destination only after the first move, using the event-loop yield.
 async def race():
  while (base/'a.zip').exists():await asyncio.sleep(0)
  (base/'Project/b.zip').write_bytes(b'owner file')
 racing=asyncio.create_task(race())
 with pytest.raises(ValueError,match='FILE_PARTIAL'):await files.execute(plan['id'])
 await racing
 journal=files.inspect_journal(plan['id']);assert journal['status']=='partial'
 assert journal['completed_count']==1 and journal['remaining_count']==1
 assert (base/'Project/b.zip').read_bytes()==b'owner file' and (base/'b.zip').exists()

@pytest.mark.asyncio
async def test_physical_input_has_one_owner(tmp_path):
 from agent.tools import Tools
 from agent.contracts import Step
 tools=Tools(tmp_path);active=0;maximum=0
 async def execute(step):
  nonlocal active,maximum
  active+=1;maximum=max(maximum,active);await asyncio.sleep(.01);active-=1
 tools._run=execute
 await asyncio.gather(tools.run(Step(tool='window.activate',target='one')),tools.run(Step(tool='desktop.click',target='two')))
 assert maximum==1;await tools.close()

def test_practice_fixture_is_inert_and_nonce_scoped(tmp_path):
 with TestClient(create_app(tmp_path,token='test')) as c:
  h={'X-Agent-Token':'test'}
  assert c.post('/practice/browser').status_code==401
  fixture=c.post('/practice/browser',headers=h).json()
  response=c.get('/practice/'+fixture['id']);assert response.status_code==200
  assert 'Draft A' in response.text and 'Draft B' in response.text
  assert "form-action 'none'" in response.headers['Content-Security-Policy']
  assert c.get('/practice/'+'f'*24).status_code==401
  assert c.post('/practice/browser/edit',headers=h,json={'id':fixture['id'],'tab_id':1,'form_snapshot':'wrong'}).status_code==422
