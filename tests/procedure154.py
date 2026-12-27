import tempfile,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.work_memory import WorkMemory
with tempfile.TemporaryDirectory() as tmp:
 codec=lambda data,decrypt=False:data[::-1];memory=WorkMemory(tmp,codec)
 saved=memory.save('Ethernet repair','Inspect problem code then verify adapter.',kind='owner-procedure')
 for i in range(205):memory.save('Recent note '+str(i),'Other work')
 memory.close();memory=WorkMemory(tmp,codec);assert memory.search('Ethernet')['artifacts'][0]['id']==saved['id'];assert memory.read(saved['id'])['kind']=='owner-procedure';memory.remove(saved['id']);assert not memory.search('Ethernet')['artifacts'];memory.close()
print('Taught procedure survives restart and more than 200 later artifacts; deletion removes its index.')
