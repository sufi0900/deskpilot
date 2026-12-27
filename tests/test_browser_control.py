import pytest
from agent.browser_control import BrowserControl

class Node:
    def __init__(self,tag='input',type='',label='Message'):self.tag=tag;self.type=type;self.label=label;self.value='';self.visible=True;self.clicked=False
    async def is_visible(self):return self.visible
    async def evaluate(self,script):
        if 'e.value' in script:return self.value
        if 'editable:' in script:return {'type':self.type,'editable':False,'tag':self.tag}
        return {'tag':self.tag,'type':self.type,'role':'','label':self.label,'disabled':False}
    async def fill(self,text):self.value=text
    async def click(self):self.clicked=True
    async def press(self,key):self.key=key
class Page:
    url='about:blank'
    def __init__(self):self.nodes=[Node(),Node('button',label='Send'),Node(type='password'),Node(type='file')]
    def is_closed(self):return False
    async def title(self):return 'Practice'
    async def query_selector_all(self,selector):return self.nodes
    def locator(self,selector):return self
    async def inner_text(self):return 'Practice page'
class Context:
    def __init__(self):self.pages=[Page(),Page()]
    async def close(self):self.closed=True

@pytest.mark.asyncio
async def test_browser_observe_fill_click_and_stale_refs(tmp_path):
    b=BrowserControl(tmp_path);b.context=Context()
    tabs=await b.list_tabs();assert len(tabs['tabs'])==2
    obs=await b.observe();assert len(obs['controls'])==3
    ref=obs['controls'][0]['ref'];r=await b.act('fill',ref,'Hi');assert r['verified']
    with pytest.raises(ValueError,match='Stale'):await b.act('click',obs['controls'][1]['ref'])
    ref=r['observations']['controls'][1]['ref'];r=await b.act('click',ref);assert r['dispatched']
    ref=r['observations']['controls'][0]['ref']
    with pytest.raises(ValueError,match='Supported keys'):await b.act('key',ref,'Control+L')
    await b.select(tabs['tabs'][1]['id'])
    with pytest.raises(ValueError,match='Stale'):await b.act('fill',ref,'Bad')
    with pytest.raises(ValueError,match='stale'):await b.select('gone')
    await b.close();assert b.context is None and not b.refs

@pytest.mark.asyncio
async def test_secret_field_changed_after_observation_rejected(tmp_path):
    b=BrowserControl(tmp_path);b.context=Context();obs=await b.observe()
    b.page().nodes[0].type='password'
    with pytest.raises(ValueError,match='Secret'):await b.act('fill',obs['controls'][0]['ref'],'secret')
    await b.close()

@pytest.mark.asyncio
async def test_changed_button_label_cannot_reuse_approval_target(tmp_path):
    b=BrowserControl(tmp_path);b.context=Context();obs=await b.observe()
    b.page().nodes[1].label='Delete account'
    with pytest.raises(ValueError,match='changed since'):await b.act('click',obs['controls'][1]['ref'])
    assert not b.page().nodes[1].clicked
    await b.close()

@pytest.mark.asyncio
async def test_upload_requires_file_control_and_invalidates_refs(tmp_path):
    b=BrowserControl(tmp_path);b.context=Context();obs=await b.observe()
    node=b.page().nodes[3]
    async def files(path):node.uploaded=path
    node.set_input_files=files
    ref=obs['controls'][2]['ref'];file=tmp_path/'sample.txt';file.write_text('example')
    result=await b.act('upload',ref,str(file))
    assert result['attached'] and node.uploaded==str(file)
    with pytest.raises(ValueError,match='Stale'):await b.act('upload',ref,str(file))
    with pytest.raises(ValueError,match='file input'):await b.act('upload',result['observations']['controls'][0]['ref'],str(file))

@pytest.mark.asyncio
async def test_supabase_browser_writes_cannot_bypass_sql_panel(tmp_path):
    b=BrowserControl(tmp_path);b.context=Context();obs=await b.observe();b.page().url='https://supabase.com/dashboard/project/test/sql'
    with pytest.raises(ValueError,match='SQL review'):await b.act('click',obs['controls'][1]['ref'])
    assert not b.page().nodes[1].clicked
