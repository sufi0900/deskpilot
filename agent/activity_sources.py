"""Activity metadata from completed tool observations; never fabricated browsing history."""
from urllib.parse import urlsplit,urlunsplit

def activity_sources(name,result,tabs):
 rows=[]
 def add(tab,action):
  try:
   u=urlsplit(tab.get('url',''))
   if u.scheme not in ('http','https') or not u.hostname or u.username or u.password:return
   url=urlunsplit((u.scheme,u.netloc,u.path[:200],'',''))
  except (ValueError,TypeError):return
  row={'url':url,'title':str(tab.get('title') or u.hostname)[:140],'action':action}
  if row not in rows:rows.append(row)
 if name=='inspect_matching_tabs':
  for match in result.get('matches',[]):
   if not match.get('error') and match.get('observation') and not match['observation'].get('error'):add(match['tab'],'Inspected controls')
 if name=='navigate_browser' and result.get('requested_satisfied'):add(result.get('selected_tab',{}),'Selected tab')
 if name=='report_browser_result' and result.get('result_observed') or name=='wait_browser_result' and result.get('condition_met'):
  for tab in tabs:
   if tab['id']==result.get('tab_id'):add(tab,'Read page')
 for item in result.get('task',{}).get('log',[]):
  output=item.get('output',{})
  if item.get('tool')=='chrome.read' and item.get('status')=='completed' and output.get('verified'):
   for tab in tabs:
    if tab['id']==output.get('tab_id'):add(tab,'Read page')
 return rows[:12]
