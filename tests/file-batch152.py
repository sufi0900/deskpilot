import asyncio,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.file_operations import FileOperations
async def main():
 with tempfile.TemporaryDirectory() as tmp:
  root=Path(tmp);folder=root/'Archives';folder.mkdir();data=root/'data';data.mkdir();f=FileOperations(data,[folder]);existing=folder/'PC Assistant';existing.mkdir();(existing/'keep.zip').write_bytes(b'keep')
  names=['PC-Assistant-Phase-1.zip','PC-Assistant-Phase-2.zip','Bizoveya-v1.zip'];items=[]
  for name in names:
   (folder/name).write_bytes(name.encode());items.append({'source':str(folder/name),'destination':str(folder/('PC Assistant' if name.startswith('PC') else 'Bizoveya')/name)})
  try:f.prepare_batch(str(folder),items+[items[0]]);assert False
  except ValueError:pass
  assert all((folder/name).exists() for name in names)
  plan=f.prepare_batch(str(folder),items);assert plan['total']==3 and not plan['critical'];result=await f.execute(plan['id']);assert result['total']==3 and len(result['completed'])==3
  assert not list(folder.glob('*.zip'));assert (existing/'keep.zip').read_bytes()==b'keep'
  for item in items:assert Path(item['destination']).read_bytes()==Path(item['source']).name.encode()
  try:await f.execute(plan['id']);assert False
  except ValueError:pass
  src=folder/'conflict.zip';src.write_bytes(b'new');dest=existing/src.name;dest.write_bytes(b'old')
  try:f.prepare_batch(str(folder),[{'source':str(src),'destination':str(dest)}]);assert False
  except ValueError as e:assert 'FILE_DESTINATION_CONFLICT' in str(e)
  assert src.read_bytes()==b'new' and dest.read_bytes()==b'old'
  for bad in [root/'outside.zip',folder/'renamed.zip',existing/'other-name.zip']:
   try:f.prepare_batch(str(folder),[{'source':str(src),'destination':str(bad)}]);assert False
   except ValueError:pass
  x=folder/'changed.zip';x.write_bytes(b'original');plan=f.prepare_batch(str(folder),[{'source':str(x),'destination':str(existing/x.name)}]);x.write_bytes(b'changed')
  try:await f.execute(plan['id']);assert False
  except ValueError:pass
  assert x.exists() and not (existing/x.name).exists()
 print('Batch grouping: multiple projects, existing folders, preserved versions, conflict/duplicate mapping rejection, changed source and no replay passed.')
asyncio.run(main())
