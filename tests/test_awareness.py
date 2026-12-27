import json,time
import pytest
from agent.tools import Tools
from agent.contracts import Step
from agent.tab_host import snapshot

@pytest.mark.asyncio
async def test_window_identity_duplicate_and_verification(tmp_path):
    t=Tools(tmp_path)
    rows=[{'handle':100,'pid':3,'title':'Same','minimized':False,'foreground':False},{'handle':101,'pid':4,'title':'Same','minimized':False,'foreground':False}]
    class User:
        def ShowWindow(self,h,action):next(x for x in rows if x['handle']==h)['minimized']=action==6
        def SetForegroundWindow(self,h):
            for x in rows:x['foreground']=x['handle']==h
    t.windows=lambda:(User(),rows)
    with pytest.raises(ValueError,match='ambiguous'):await t.run(Step(tool='window.activate',target='Same'))
    with pytest.raises(ValueError,match='missing'):await t.run(Step(tool='window.activate',target='hwnd:100:9'))
    r=await t.run(Step(tool='window.activate',target='hwnd:100:3'));assert r['verified'] and r['window']['foreground']
    r=await t.run(Step(tool='window.minimize',target='hwnd:100:3'));assert r['window']['minimized']
    r=await t.run(Step(tool='window.restore',target='hwnd:100:3'));assert not r['window']['minimized']
    class Blocked(User):
        def SetForegroundWindow(self,h):pass
    rows[0]['foreground']=False;t.windows=lambda:(Blocked(),rows)
    with pytest.raises(ValueError,match='did not confirm'):await t.run(Step(tool='window.activate',target='hwnd:100:3'))

def test_tab_snapshot_privacy_validation_staleness(tmp_path):
    t=Tools(tmp_path);assert not t.browser_tabs()['available']
    data=snapshot({'tabs':[{'id':1,'windowId':2,'title':'Test','url':'https://example.com/a?token=secret#private','active':True}]})
    assert data['tabs'][0]['url']=='https://example.com/a'
    (tmp_path/'browser-tabs.json').write_text(json.dumps(data));assert t.browser_tabs()['available']
    data['updated']=time.time()-90;(tmp_path/'browser-tabs.json').write_text(json.dumps(data));assert not t.browser_tabs()['available']
    for msg in [{'tabs':[],'command':'shell'},{'tabs':[{'id':1}]}]:
        with pytest.raises(ValueError):snapshot(msg)
    (tmp_path/'browser-tabs.json').write_text(json.dumps(snapshot({'tabs':[]})));assert t.browser_tabs()['tabs']==[]

@pytest.mark.asyncio
async def test_navigation_is_auto_executed_and_no_replay(tmp_path):
    from agent.core import Engine
    from agent.live_tools import LiveTools
    e=Engine(tmp_path);calls=[]
    async def run(step):calls.append(step.tool);return {'launched':True,'path':'C:\\'}
    e.tools.run=run
    live=LiveTools(e);id=live.start()['id']
    args={'summary':'Open folder','steps':[{'tool':'pc.open_folder','target':'C:\\'}]}
    r=await live.tool(id,'a','propose_plan',args);assert r['task']['status']=='dispatched'
    await live.tool(id,'a','propose_plan',args);assert calls==['pc.open_folder']
    await live.end(id);await e.close()

def test_native_host_framing_origin_and_atomic_snapshot(tmp_path):
    import subprocess,sys,struct,shutil
    from pathlib import Path
    (tmp_path/'agent').mkdir();(tmp_path/'data').mkdir()
    shutil.copy(Path(__file__).parents[1]/'agent/chrome_control.py',tmp_path/'agent/chrome_control.py')
    script=tmp_path/'agent/tab_host.py';shutil.copy(Path(__file__).parents[1]/'agent/tab_host.py',script)
    origin='chrome-extension://'+'a'*32+'/'
    (tmp_path/'data/tab-host.json').write_text(json.dumps({'allowed_origins':[origin]}))
    raw=json.dumps({'tabs':[]}).encode();frame=struct.pack('=I',len(raw))+raw
    r=subprocess.run([sys.executable,str(script),origin],input=frame,capture_output=True)
    assert r.returncode==0 and json.loads(r.stdout[4:])=={'ok':True}
    assert struct.unpack('=I',r.stdout[:4])[0]==len(r.stdout)-4
    assert json.loads((tmp_path/'data/browser-tabs.json').read_text())['tabs']==[]
    r=subprocess.run([sys.executable,str(script),'chrome-extension://wrong/'],input=frame,capture_output=True);assert not r.stdout
    r=subprocess.run([sys.executable,str(script),origin],input=struct.pack('=I',400000),capture_output=True);assert not r.stdout

@pytest.mark.asyncio
async def test_activation_preserves_maximized_size_and_maximize_verifies(tmp_path):
    t=Tools(tmp_path);row={'handle':5,'pid':6,'title':'Browser','minimized':False,'maximized':True,'foreground':False};calls=[]
    class User:
        def ShowWindow(self,h,mode):
            calls.append(mode);row['minimized']=mode==6
            if mode in (3,9):row['maximized']=mode==3
        def SetForegroundWindow(self,h):row['foreground']=True
    t.windows=lambda:(User(),[row])
    await t.window_action('window.activate','hwnd:5:6');assert not calls and row['maximized']
    row['maximized']=False;await t.window_action('window.maximize','hwnd:5:6');assert calls==[3] and row['maximized']
