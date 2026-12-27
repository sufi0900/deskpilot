import asyncio,json,time
import pytest
from agent.chrome_control import ChromeControl,atomic_write

@pytest.mark.asyncio
async def test_chrome_verified_result_and_exact_tab_id(tmp_path):
    state={'available':True,'control':True,'tabs':[{'id':1,'windowId':2,'title':'Test','url':'https://example.com','active':True}]}
    c=ChromeControl(tmp_path,lambda:state)
    with pytest.raises(ValueError,match='fresh'):await c.run('select','Test')
    async def respond():
        while not (tmp_path/'chrome-command.json').exists():await asyncio.sleep(.01)
        cmd=json.loads((tmp_path/'chrome-command.json').read_text());atomic_write(tmp_path/'chrome-result.json',{'id':cmd['id'],'ok':True,'verified':True})
    responder=asyncio.create_task(respond());r=await c.run('select','1');await responder;assert r['verified'];assert not (tmp_path/'chrome-command.json').exists()
    state['control']=False
    with pytest.raises(ValueError,match='Enable'):await c.run('select','1')

def test_persistent_native_host_dispatch_and_result(tmp_path):
    import subprocess,sys,struct,shutil,threading,queue
    from pathlib import Path
    (tmp_path/'agent').mkdir();(tmp_path/'data').mkdir()
    for file in ('tab_host.py','chrome_control.py'):shutil.copy(Path(__file__).parents[1]/'agent'/file,tmp_path/'agent'/file)
    origin='chrome-extension://'+'a'*32+'/'
    (tmp_path/'data/tab-host.json').write_text(json.dumps({'allowed_origins':[origin]}))
    proc=subprocess.Popen([sys.executable,str(tmp_path/'agent/tab_host.py'),origin],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    def write(value):
        raw=json.dumps(value).encode();proc.stdin.write(struct.pack('=I',len(raw))+raw);proc.stdin.flush()
    frames=queue.Queue()
    def reader():
        while True:
            h=proc.stdout.read(4)
            if not h:return
            frames.put(json.loads(proc.stdout.read(struct.unpack('=I',h)[0])))
    threading.Thread(target=reader,daemon=True).start()
    try:
        write({'tabs':[],'control':True,'stream':True});assert frames.get(timeout=3)['ok']
        command={'id':'b'*24,'kind':'open','url':'https://example.com','expires':time.time()+10};atomic_write(tmp_path/'data/chrome-command.json',command)
        assert frames.get(timeout=3)['command']['id']==command['id']
        write({'tabs':[],'control':True,'stream':True,'result':{'id':command['id'],'ok':True,'verified':True}});assert frames.get(timeout=3)['ok']
        assert json.loads((tmp_path/'data/chrome-result.json').read_text())['verified']
    finally:
        proc.stdin.close();proc.wait(timeout=3)

@pytest.mark.asyncio
async def test_read_returns_page_content_without_selection(tmp_path):
 state={'available':True,'control':True,'tabs':[{'id':1,'windowId':2,'url':'https://chatgpt.com/c/test','active':False}]}
 c=ChromeControl(tmp_path,lambda:state)
 async def respond():
  while not (tmp_path/'chrome-command.json').exists():await asyncio.sleep(.01)
  cmd=json.loads((tmp_path/'chrome-command.json').read_text());assert cmd['kind']=='read'
  atomic_write(tmp_path/'chrome-result.json',{'id':cmd['id'],'ok':True,'content':{'text':'Actual response','captured_at':'now'}})
 task=asyncio.create_task(respond());result=await c.run('read','1');await task
 assert result['content']['text']=='Actual response'

@pytest.mark.asyncio
async def test_personal_controls_consumed_and_bound_to_observed_tab(tmp_path):
 state={'available':True,'control':True,'tabs':[{'id':1,'windowId':2,'url':'https://chatgpt.com/c/test','active':True}]}
 c=ChromeControl(tmp_path,lambda:state)
 async def answer(content,expected):
  while not (tmp_path/'chrome-command.json').exists():await asyncio.sleep(.01)
  cmd=json.loads((tmp_path/'chrome-command.json').read_text());assert cmd['kind']==expected
  atomic_write(tmp_path/'chrome-result.json',{'id':cmd['id'],'ok':True,'content':content})
 task=asyncio.create_task(answer({'controls':[{'ref':'fresh-ref','editable':True}]},'observe'))
 await c.run('observe','1');await task
 task=asyncio.create_task(answer({'dispatched':True},'fill'))
 result=await c.run('fill','fresh-ref','Hi');await task
 assert result['content']['dispatched']
 with pytest.raises(ValueError,match='expired'):await c.run('click','fresh-ref')
