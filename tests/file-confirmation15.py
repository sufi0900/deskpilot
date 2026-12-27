import asyncio,tempfile,sys
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.file_operations import FileOperations
from agent.live_tools import LiveTools
async def main():
 with tempfile.TemporaryDirectory() as tmp:
  p=Path(tmp);f=p/'test.txt';f.write_text('old');files=FileOperations(p,[p]);e=SimpleNamespace(root=p,tools=SimpleNamespace(files=files),save_plan=lambda plan,*args:{'id':'task','status':'review','plan':plan.model_dump()},get=lambda id:{'status':'completed'})
  live=LiveTools(e);live.active={'id':'s','calls':{},'prepared_files':{},'revision':1,'turn':1,'pending':None,'direct':True,'desktop':False,'input':'Replace text'}
  async def run(s,t):return {'task':{'status':'completed'},'result':await files.execute(t['plan']['steps'][0]['target'])}
  live.run=run
  plan=await live.tool('s','p','prepare_file_action',{'action':'edit_text','source':str(f),'text':'new'})
  try:await live.tool('s','x','execute_file_action',{'plan_id':plan['id'],'confirmed':True});assert False
  except ValueError:pass
  assert f.read_text()=='old';live.active['revision']=2;live.active['turn']=2;live.active['input']='Yes, do that';await live.tool('s','y','execute_file_action',{'plan_id':plan['id'],'confirmed':True});assert f.read_text()=='new'
  try:await live.tool('s','bad','propose_plan',{'summary':'bypass','steps':[{'tool':'pc.files.execute','target':'invented'}]});assert False
  except ValueError:pass
  for tool in ('chrome.fill','chrome.click','chrome.compose','chrome.draft'):
   try:
    await live.tool('s','legacy-'+tool,'propose_plan',{'summary':'old browser route','steps':[{'tool':tool,'target':'invented'}]});assert False
   except ValueError as error:assert 'OBSOLETE_BROWSER_ROUTE' in str(error)
  batch=await live.tool('s','batch-prepare','prepare_file_batch',{'folder':str(p),'items':[{'source':str(f),'destination':str(p/'Project'/f.name)}]})
  result=await live.tool('s','batch-execute','execute_file_action',{'plan_id':batch['id']});assert result['result']['status']=='completed' and (p/'Project'/f.name).read_text()=='new'
  live.memory.close()
 print('Critical action needs new owner turn; generic bypass rejected; natural confirmation executes prepared edit.')
asyncio.run(main())
