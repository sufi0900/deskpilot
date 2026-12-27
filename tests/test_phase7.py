import pytest
from agent.tools import Tools
from agent.contracts import Step,Plan
from agent.core import Engine
from agent.live_tools import LiveTools

@pytest.mark.asyncio
async def test_rename_retains_extension_preflight_and_runs_without_review(tmp_path):
    e=Engine(tmp_path);p=tmp_path/'Bandicam.mp4';p.write_bytes(b'media')
    e.tools.local_media=lambda target,image_only=False:p
    live=LiveTools(e);sid=live.start()['id']
    r=await live.tool(sid,'rename','propose_plan',{'summary':'Rename requested video','steps':[{'tool':'pc.rename_media','target':str(p),'text':'video'}]})
    assert r['task']['status']=='completed'
    assert r['task']['log'][0]['output']['verified']
    assert (tmp_path/'video.mp4').read_bytes()==b'media'
    await live.end(sid);await e.close()

def test_rename_collision_rejected_before_plan(tmp_path):
    t=Tools(tmp_path);p=tmp_path/'old.mp4';p.write_bytes(b'x');(tmp_path/'video.mp4').write_bytes(b'y')
    t.local_media=lambda target,image_only=False:p
    with pytest.raises(ValueError,match='conflict'):t.preflight(Plan(summary='Rename',steps=[Step(tool='pc.rename_media',target=str(p),text='video')]))
    assert p.exists()

@pytest.mark.asyncio
async def test_desktop_permission_enforced_before_saving(tmp_path):
    e=Engine(tmp_path);live=LiveTools(e);sid=live.start()['id']
    with pytest.raises(ValueError,match='Enable Windows'):await live.tool(sid,'a','propose_plan',{'summary':'Read controls','steps':[{'tool':'desktop.observe','target':'hwnd:1:2'}]})
    assert live.active['pending'] is None
    await live.end(sid);await e.close()

def test_desktop_refs_single_use_and_foreground_guard(monkeypatch):
    import sys,types,time
    from agent.desktop_control import DesktopControl
    monkeypatch.setitem(sys.modules,'pywinauto',types.SimpleNamespace(Desktop=object))
    d=DesktopControl(lambda:(None,[{'handle':1,'pid':2,'foreground':False,'minimized':False}]))
    d.refs['ref']=(object(),'hwnd:1:2',(),time.monotonic())
    with pytest.raises(ValueError,match='foreground'):d._run('desktop.click','ref','')
    assert not d.refs
    with pytest.raises(ValueError,match='Unknown'):d._run('desktop.click','ref','')

def test_desktop_expired_ref_blocks_input(monkeypatch):
    import sys,types,time
    from agent.desktop_control import DesktopControl
    monkeypatch.setitem(sys.modules,'pywinauto',types.SimpleNamespace(Desktop=object))
    d=DesktopControl(lambda:(None,[]));d.refs['ref']=(object(),'hwnd:1:2',(),time.monotonic()-31)
    with pytest.raises(ValueError,match='expired'):d._run('desktop.key','ref','Enter')

@pytest.mark.asyncio
async def test_direct_session_click_runs_without_confirmation(tmp_path):
    e=Engine(tmp_path);live=LiveTools(e);sid=live.start(desktop=True,direct=True)['id'];calls=[]
    async def fake_run(step):calls.append(step.tool);return {'dispatched':True}
    e.tools.run=fake_run
    r=await live.tool(sid,'click','propose_plan',{'summary':'Click requested Preview','steps':[{'tool':'desktop.click','target':'fresh-ref'}]})
    assert r['task']['status']=='dispatched'
    assert calls==['desktop.click']
    await live.end(sid);await e.close()
