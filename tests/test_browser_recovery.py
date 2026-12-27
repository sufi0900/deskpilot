import pytest
from agent.browser_targets import find_tabs,resolve_tab
from agent.tab_host import snapshot
from agent.core import Engine
from agent.live_tools import LiveTools

def state():
 rows=[{'id':i+1,'windowId':1,'index':i,'window_tab_count':240,'windowFocused':True,'active':i==0,'title':('P2 Practice' if i==239 else 'Ordinary '+str(i)),'url':'https://example.invalid/'+str(i)} for i in range(240)]
 return {'available':True,'browser_session_id':'profile','control':True,'tabs':rows}

def test_inventory_beyond_old_limit_and_chrome_positions():
 s=state();assert resolve_tab(s,query='P2 Practice')['id']==240
 assert resolve_tab(s,position='last')['id']==240
 assert resolve_tab(s,position='3')['id']==3
 assert find_tabs(s)['next_offset']==12
 assert find_tabs(s,offset=228)['next_offset'] is None
 s['tabs'].append({**s['tabs'][0],'id':1000,'windowId':2,'index':0,'windowFocused':False})
 assert resolve_tab(s,position='3')['id']==3
 for t in s['tabs']:t['windowFocused']=False
 with pytest.raises(ValueError,match='AMBIGUOUS'):resolve_tab(s,position='last')
 s['inventory_truncated']=True
 with pytest.raises(ValueError,match='incomplete'):resolve_tab(s,query='P2')

def test_native_snapshot_keeps_positions_and_rejects_bad_metadata():
 s=state();s.pop('available');s.update(inventory_total=240,inventory_truncated=False,browser_session_id='11111111-1111-1111-1111-111111111111')
 result=snapshot(s);assert len(result['tabs'])==240 and result['tabs'][-1]['index']==239
 s['tabs'][0]['index']=-1
 with pytest.raises(ValueError,match='position'):snapshot(s)

@pytest.mark.asyncio
async def test_selected_target_survives_content_turn_and_navigation_invalidates(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);s=state();e.tools.browser_tabs=lambda:s;events=[]
 async def run(kind,target,*args):events.append((kind,target));return {'verified':True,'tab_id':int(target),'content':{'tab_selected':True}}
 e.tools.chrome.run=run
 live.bind_browser_tab(s['tabs'][-1])
 sid=live.start(direct=True,structured=False)['id'];assert live.selected_browser_tab()['tab_id']==240;live.input(sid,'Select last tab')
 result=await live.tool(sid,'select','select_browser_target',{'position':'last'})
 assert result['selected_browser_target']['tab_id']==240
 live.input(sid,'Now write the content I explain');assert live.selected_browser_tab()['tab_id']==240
 assert live.observations()['selected_browser_target']['tab_id']==240
 assert len(live.observations()['browser_tabs']['tabs'])==12
 s['tabs'][-1]['url']='https://different.invalid/'
 with pytest.raises(ValueError,match='navigated'):live.selected_browser_tab()
 assert events==[('select','240')]
 await live.end(sid);await e.close()
