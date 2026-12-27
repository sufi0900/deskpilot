from agent.result_report import table_report
from agent.browser_targets import find_tabs,resolve_tab

def test_exact_row_produces_labelled_metrics_without_using_another_keyword():
 c={'result_tables':[{'headers':['Keyword','Difficulty','Volume'],'rows':[['other','Easy','9999'],['ai seo','Hard','100']]}]}
 r=table_report(c,'ai seo',[],['Difficulty']);assert r['complete'];assert 'Difficulty: Hard' in r['message'];assert '9999' not in r['message']
 assert table_report(c,'missing',[]) is None
 c['result_tables'].append({'headers':['Keyword','Difficulty'],'rows':[['ai seo','Easy']]});assert table_report(c,'ai seo',[]) is None

def test_compact_category_does_not_invent_score():
 r=table_report({},'ai seo',['ai seoHard']);assert not r['complete'];assert r['fields'][0]['value']=='hard';assert 'not verified a numeric' in r['message']
 assert table_report({},'other',['ai seoHard']) is None

def test_legacy_tab_discovery_and_resolution_share_safe_default():
 tabs=[{'id':10,'windowId':1,'url':'https://example.com/tool','url_key':'same','title':'Keyword generator'},{'id':14,'windowId':1,'url':'https://example.com/tool','url_key':'same','title':'Keyword generator','active':True}]
 state={'tabs':tabs,'available':True,'resolve_duplicates':True};r=find_tabs(state,query='Keyword');assert r['resolved_tab_id']==14 and not r['needs_clarification'];assert len(r['tabs'])==1;assert resolve_tab(state,query='Keyword')['id']==14
 tabs[1]['url_key']='different';tabs[1]['url']='https://example.com/other';assert find_tabs(state,query='Keyword')['needs_clarification']
 state['inventory_truncated']=True;assert find_tabs(state,query='Keyword')['resolved_tab_id'] is None

import pytest
@pytest.mark.asyncio
async def test_repeated_click_is_not_dispatched_before_reconciliation(tmp_path):
 from agent.core import Engine
 from agent.live_tools import LiveTools
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];l.input(sid,'Research the keyword')
 l.active['last_click_attempt']=[l.active['turn'],10,'Search']
 r=await l.tool(sid,'repeat','click_browser_control',{'tab_id':10,'label':'Search'})
 assert r['errorCode']=='RECONCILIATION_REQUIRED' and not e.active_task()
 await l.end(sid);await e.close()

@pytest.mark.asyncio
async def test_report_reads_fresh_columns_even_if_old_excerpt_format_changed(tmp_path):
 from agent.core import Engine
 from agent.live_tools import LiveTools
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];l.input(sid,'Report difficulty for ai seo')
 async def read(*args):return {'content':{'text':'ai seo\tHard\t100','result_tables':[{'headers':['Keyword','Difficulty','Volume'],'rows':[['ai seo','Hard','100']]}]}}
 e.tools.chrome.run=read
 r=await l.tool(sid,'report','report_browser_result',{'tab_id':10,'query':'ai seo','requested_columns':['Difficulty'],'excerpts':['ai seoHard']})
 assert r['result_complete'] and r['evidence']['kind']=='fresh_table_row';assert 'Difficulty: Hard' in r['message']
 assert r['evidence']['excerpts']==[]
 await l.end(sid);await e.close()

from agent.result_report import observation_report

def test_no_results_is_a_query_bound_report_not_zero_volume_or_footer():
 c={'text':'Singapore 048581 Legal info Privacy Policy Cookie Settings English No keyword ideas for “desktop agent” Sorry, we couldn’t find any ideas for that keyword.'}
 r=observation_report(c,'desktop agent');assert r['complete'] and r['outcome']=='no_results';assert 'no keyword ideas' in r['message'];assert 'Privacy' not in r['message'];assert '048581' not in r['message'];assert 'zero' not in r['message']
 assert observation_report(c,'ai seo') is None

@pytest.mark.asyncio
async def test_wait_reports_empty_query_result_and_does_not_dump_page(tmp_path):
 from agent.core import Engine
 from agent.live_tools import LiveTools
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];l.input(sid,'Try this keyword "desktop agent"')
 async def read(*args):return {'content':{'text':'Privacy policy No keyword ideas for “desktop agent” Sorry, we could not find any ideas.'}}
 e.tools.chrome.run=read
 r=await l.tool(sid,'wait','wait_browser_result',{'tab_id':1,'expected_text':'No keyword ideas','timeout_seconds':1})
 assert r['result_complete'] and r['report']['outcome']=='no_results';assert 'Privacy' not in r['message'];assert r['speech_text']==r['message']
 await l.end(sid);await e.close()

@pytest.mark.asyncio
async def test_ready_page_without_result_is_explicitly_incomplete(tmp_path):
 from agent.core import Engine
 from agent.live_tools import LiveTools
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];l.input(sid,'Research "desktop agent"')
 async def read(*args):return {'content':{'text':'Ready Search Privacy Policy Cookie Settings'}}
 e.tools.chrome.run=read
 r=await l.tool(sid,'ready','wait_browser_result',{'tab_id':1,'expected_text':'Ready','timeout_seconds':1})
 assert r['condition_met'] and not r['result_complete'] and not r['result_observed'];assert 'Privacy' not in r['message'];assert r['next_step']
 await l.end(sid);await e.close()
