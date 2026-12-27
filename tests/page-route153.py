import asyncio,tempfile,sys,json
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.live_tools import LiveTools
from agent.chrome_control import ChromeControl
async def main():
 with tempfile.TemporaryDirectory() as tmp:
  e=SimpleNamespace(root=Path(tmp),tools=SimpleNamespace());live=LiveTools(e);live.active={'id':'s','calls':{}}
  plans=[]
  async def save_run(id,cid,name,args):pass
  # Capture the actual Plan passed to engine, then stop before unrelated runner logic.
  def save(plan,*args):plans.append(plan);raise RuntimeError('captured')
  e.save_plan=save
  live.active.update({'desktop':False})
  try:await live.tool('s','read','read_browser_page',{'tab_id':42,'scope':'latest_assistant'})
  except RuntimeError as exc:assert str(exc)=='captured'
  assert plans[0].steps[0].tool=='chrome.read';assert json.loads(plans[0].steps[0].text)['scope']=='latest_assistant'
  for wrong in ('workspace_state','reload_browser_tab','read_browser_page'):
   try:await live.tool('s','wrong-'+wrong,'propose_plan',{'summary':'bad routing','steps':[{'tool':wrong,'target':'42'}]});assert False
   except ValueError as exc:assert 'INVALID_TOOL_ROUTE' in str(exc)
  assert len(plans)==1;live.memory.close()
  chrome=ChromeControl(tmp,lambda:{});calls=[]
  async def run(kind,target,text):
   calls.append((kind,target,text))
   if len(calls)==1:raise ValueError('PAGE_LOADING: waiting')
   return {'ok':True}
  chrome.run=run;assert (await chrome.read_page('42','scope'))['ok'];assert len(calls)==2 and calls[-1]==('read','42','scope')
 print('Typed page route preserves scope; nested tool names rejected before actions; loading retry bounded to one without reload.')
asyncio.run(main())
