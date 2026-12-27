import pytest
from agent.tools import Tools
from agent.contracts import Step
from agent.core import Engine
from agent.live_tools import LiveTools

@pytest.mark.asyncio
async def test_local_media_rename_no_overwrite_and_same_extension(tmp_path):
    t=Tools(tmp_path);file=tmp_path/'screenshot.png';file.write_bytes(b'original')
    t.local_media=lambda target,image_only=False:file
    (tmp_path/'existing.png').write_bytes(b'existing')
    for name in ('existing.png','screenshot.png','../escape.png','new.jpg'):
        with pytest.raises(ValueError):await t.run(Step(tool='pc.rename_media',target=str(file),text=name))
    assert file.read_bytes()==b'original'
    r=await t.run(Step(tool='pc.rename_media',target=str(file),text='Image1.png'));assert r['verified'];assert (tmp_path/'Image1.png').read_bytes()==b'original'

@pytest.mark.asyncio
async def test_image_inspection_requires_review_and_rejects_multiimage_plan(tmp_path):
    e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id']
    r=await live.tool(id,'a','propose_plan',{'summary':'See screenshot','steps':[{'tool':'image.inspect','target':'C:\\test.png'}]})
    assert r['task']['status']=='review'
    with pytest.raises(ValueError,match='one image'):await live.tool(id,'b','propose_plan',{'summary':'Two','steps':[{'tool':'image.inspect','target':'C:\\test.png'}]*2})
    await live.end(id);await e.close()
