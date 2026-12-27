from agent.activity_sources import activity_sources

def test_sources_distinguish_inspection_selection_and_actual_read():
 tab={'id':1,'url':'https://example.com/tool?secret=token#private','title':'Tool'}
 rows=activity_sources('inspect_matching_tabs',{'matches':[{'tab':tab,'observation':{'controls':[]}}]},[tab])
 assert rows==[{'url':'https://example.com/tool','title':'Tool','action':'Inspected controls'}]
 assert activity_sources('report_browser_result',{'tab_id':1,'result_observed':True},[tab])[0]['action']=='Read page'
 assert not activity_sources('read_browser_page',{'error':'failed'},[tab])
 assert not activity_sources('navigate_browser',{'selected_tab':tab,'requested_satisfied':False},[tab])
 assert not activity_sources('navigate_browser',{'selected_tab':{**tab,'url':'https://user:secret@example.com'},'requested_satisfied':True},[tab])
