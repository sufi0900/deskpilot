import asyncio,tempfile,sys
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.file_operations import FileOperations
from agent.live_tools import LiveTools
async def main():
 with tempfile.TemporaryDirectory() as tmp:
  root=Path(tmp);a=root/'a.zip';b=root/'b.zip';a.write_bytes(b'a');b.write_bytes(b'b');files=FileOperations(root,[root]);engine=SimpleNamespace(root=root,tools=SimpleNamespace(files=files),save_plan=lambda plan,*args:{'id':'t','plan':plan.model_dump()})
  live=LiveTools(engine);live.active={'id':'s','calls':{},'revision':1,'turn':1,'prepared_files':{},'pending':None,'desktop':False,'direct':True,'input':'Yes recycle this batch'};calls=[]
  def shell(paths):calls.append(paths);[p.unlink() for p in paths]
  files.recycle_paths=shell
  async def run(s,t):return await files.execute(t['plan']['steps'][0]['target'])
  live.run=run
  plan=await live.tool('s','prepare','prepare_recycle_batch',{'paths':[str(a),str(b)]})
  try:await live.tool('s','early','execute_file_action',{'plan_id':plan['id'],'confirmed':True});assert False
  except ValueError:pass
  assert a.exists() and b.exists();live.active['revision']=2;live.active['turn']=2;result=await live.tool('s','execute','execute_file_action',{'plan_id':plan['id'],'confirmed':True});assert result['status']=='completed' and len(calls)==1
  try:await live.tool('s','image','prepare_image_batch',{'folder':str(root),'items':[{'source':str(root/'unknown.png'),'name':'Any'}]});assert False
  except ValueError as e:assert 'IMAGE_INSPECTION_REQUIRED' in str(e)
  live.memory.close()
 print('Whole recycle batch requires one new confirmation; executes once; uninspected image naming rejected.')
asyncio.run(main())
