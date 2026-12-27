import tempfile,sys,json,asyncio,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.work_memory import WorkMemory
from agent.chrome_control import ChromeControl
codec=lambda data,decrypt=False:bytes(x^173 for x in data)
with tempfile.TemporaryDirectory() as root:
 m=WorkMemory(root,codec);first=m.save('Roadmap','PRIVATE feature details','Assistant');second=m.save('Roadmap','Improved features','Assistant');assert len(m.search(project='Assistant')['artifacts'])==2;assert m.read(first['id'])['text']=='PRIVATE feature details';assert m.search('Improved')['artifacts'][0]['id']==second['id'];m.close();assert b'PRIVATE' not in (Path(root)/'work-memory.sqlite3').read_bytes();m=WorkMemory(root,codec);assert m.read(second['id'])['project']=='Assistant';m.remove(first['id']);assert len(m.search()['artifacts'])==1;m.close()
async def editors():
 with tempfile.TemporaryDirectory() as root:
  c=ChromeControl(root,lambda:{})
  async def run(kind,target,text=''):
   spec=json.loads(text)
   if kind=='draft':return {'content':{'draft':'Existing draft'}}
   assert kind=='compose' and spec['expected']=='Existing draft';return {'content':{'text':spec['text'],'verified':True}}
  c.run=run
  snap=(await c.read_editor(12,'Body'))['editor_snapshot'];assert (await c.edit_editor(12,snap,'Better'))['content']['text']=='Better'
  try:await c.edit_editor(12,snap,'Repeat');assert False
  except ValueError as e:assert 'STALE_EDITOR' in str(e)
  snap=(await c.read_editor(12,'Body'))['editor_snapshot']
  try:await c.edit_editor(13,snap,'Wrong tab');assert False
  except ValueError:pass
  snap=(await c.read_editor(12,'Body'))['editor_snapshot'];assert (await c.edit_editor(12,snap,'','replace'))['content']['text']==''
asyncio.run(editors());print('Encrypted artifact roundtrip, search, restart, deletion, editor snapshots, wrong-tab rejection and clearing passed.')
from agent.live_tools import LiveTools
from types import SimpleNamespace
async def typed_routes():
 with tempfile.TemporaryDirectory() as root:
  calls=[]
  async def observe(kind,target,text=''):calls.append((kind,target));return {'content':{'controls':[{'label':'Body','editable':True,'has_text':True}]}}
  async def read(tab,label):return {'editor_snapshot':'safe-snapshot','content':{'label':label,'draft':'Feature list'}}
  tools=SimpleNamespace(chrome=SimpleNamespace(run=observe,read_editor=read),browser_tabs=lambda:{'tabs':[{'id':5,'url':'https://mail.google.com','title':'Gmail draft'},{'id':6,'url':'https://mail.google.com','title':'Inbox'}]})
  e=SimpleNamespace(root=Path(root),tools=tools)
  live=LiveTools(e);live.memory.close();live.memory=WorkMemory(root,codec);live.context={'requests':[],'tools':[]};live.active={'id':'test','calls':{}}
  matches=await live.tool('test','inspect','inspect_matching_tabs',{'query':'Gmail'});assert len(matches['matches'])==1
  matches=await live.tool('test','inspect2','inspect_matching_tabs',{'query':'mail.google.com'});assert len(matches['matches'])==2;assert calls[-2:]==[('observe','5'),('observe','6')]
  editor=await live.tool('test','read','read_browser_editor',{'tab_id':5,'label':'Body'});assert editor['editor_snapshot']=='safe-snapshot';assert live.memory.read(editor['saved_artifact']['id'])['text']=='Feature list';live.memory.close()
asyncio.run(typed_routes());print('Typed editor read and matching-tab evidence inspection passed.')

with tempfile.TemporaryDirectory() as root:
 m=WorkMemory(root,codec);context={'requests':['Improve all eight feature descriptions; preserve recipient'], 'tools':[{'name':'edit_browser_editor','status':'failed'}]};m.save_context(context);m.close();m=WorkMemory(root,codec);assert m.load_context()==context;assert b'Improve' not in (Path(root)/'work-context.enc').read_bytes();m.close()
print('Encrypted unfinished-work context survives restart.')
