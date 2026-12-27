import asyncio,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.file_operations import FileOperations
async def main():
 with tempfile.TemporaryDirectory() as tmp:
  root=Path(tmp);files=root/'Screenshots';files.mkdir();data=root/'data';data.mkdir();ops=FileOperations(data,[files])
  for name,text in [('Archive.zip','same'),('Archive (1).zip','same'),('Archive (2).zip','different'),('Phase-2.zip','same'),('Screenshot (1).png','image1'),('Screenshot (2).png','image2')]:(files/name).write_text(text)
  dup=await ops.inspect_numbered_duplicates(str(files));assert len(dup['groups'])==1;assert dup['groups'][0]['keep']==str(files/'Archive.zip');assert dup['groups'][0]['copies']==[str(files/'Archive (1).zip')];assert (files/'Archive (2).zip').exists()
  calls=[]
  def simulated_shell(paths):calls.append(paths);[p.unlink() for p in paths]
  ops.recycle_paths=simulated_shell
  plan=ops.prepare_recycle_batch([str(files/'Archive (1).zip'),str(files/'Archive (2).zip')]);assert plan['critical'];result=await ops.execute(plan['id']);assert len(calls)==1 and len(calls[0])==2 and len(result['completed'])==2;assert (files/'Archive.zip').exists()
  (files/'System Screens').mkdir();(files/'System Screens/Settings.png').write_text('preserve')
  plan=ops.prepare_image_batch(str(files),[{'source':str(files/'Screenshot (1).png'),'name':'Settings','category':'System Screens'},{'source':str(files/'Screenshot (2).png'),'name':'Settings','category':'System Screens'}]);result=await ops.execute(plan['id']);assert len(result['completed'])==2;assert (files/'System Screens/Settings (2).png').read_text()=='image1';assert (files/'System Screens/Settings (3).png').read_text()=='image2';assert (files/'System Screens/Settings.png').read_text()=='preserve'
  page=ops.inspect(str(files),0,2);assert page['next_offset']==2 and len(page['files'])==2
  p=files/'unsafe.png';p.write_text('image')
  for name in ['../escape','CON','oops/other','Settings.']:
   try:ops.prepare_image_batch(str(files),[{'source':str(p),'name':name}]);assert False
   except ValueError:pass
 print('Numbered copy hashing, distinct-version preservation, single shell batch, image collision names, category creation, pagination and invalid-name rejection passed.')
asyncio.run(main())
