import asyncio,tempfile,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.file_operations import FileOperations
async def main():
 with tempfile.TemporaryDirectory() as tmp:
  root=Path(tmp);owner=root/'Downloads';owner.mkdir();data=root/'data';data.mkdir();ops=FileOperations(data,[owner]);(owner/'photo.png').write_bytes(b'image');(owner/'notes.txt').write_text('old');(owner/'nested').mkdir();(owner/'nested/keep.txt').write_text('keep')
  plan=ops.prepare('organize',str(owner));assert len(plan['operations'])==2;result=await ops.execute(plan['id']);assert result['status']=='completed';assert (owner/'Images/photo.png').read_bytes()==b'image';assert (owner/'Documents/notes.txt').read_text()=='old';assert (owner/'nested/keep.txt').exists()
  try:await ops.execute(plan['id']);assert False
  except ValueError:pass
  plan=ops.prepare('copy',str(owner/'Images/photo.png'),str(owner/'copy.png'));await ops.execute(plan['id']);assert (owner/'Images/photo.png').exists()
  plan=ops.prepare('edit_text',str(owner/'Documents/notes.txt'),text='better');assert plan['critical'];await ops.execute(plan['id']);assert (owner/'Documents/notes.txt').read_text()=='better';assert list((owner/'Documents').glob('notes.txt.backup-*'))[0].read_text()=='old'
  plan=ops.prepare('move',str(owner/'copy.png'),str(owner/'target.png'));(owner/'target.png').write_bytes(b'other')
  try:await ops.execute(plan['id']);assert False
  except ValueError:pass
  assert (owner/'target.png').read_bytes()==b'other' and (owner/'copy.png').exists()
  plan=ops.prepare('copy',str(owner/'copy.png'),str(owner/'new.png'));(owner/'copy.png').write_bytes(b'changed')
  try:await ops.execute(plan['id']);assert False
  except ValueError:pass
  for bad in [root/'secret',owner/'../secret']:
   try:ops.inspect(str(bad));assert False
   except ValueError:pass
  (owner/'link').symlink_to(root,target_is_directory=True)
  try:ops.inspect(str(owner/'link'));assert False
  except ValueError:pass
  large=owner/'large.bin';large.write_bytes(b'x'*8*1024*1024);plan=ops.prepare('copy',str(large),str(owner/'partial.bin'));task=asyncio.create_task(ops.execute(plan['id']));await asyncio.sleep(0);task.cancel()
  try:await task
  except asyncio.CancelledError:pass
  assert large.exists() and not (owner/'partial.bin').exists()
 print('Organization, copy verification, backups, conflicts, changed source, traversal/link rejection, no replay and cancellation passed.')
asyncio.run(main())
