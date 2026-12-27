"""Labelled report from one exact fresh table row; no invented metric semantics."""
def norm(value):return ' '.join(str(value).split()).casefold()
def table_report(content,query='',excerpts=(),requested=()):
 candidates=[]
 for table in content.get('result_tables',[]):
  headers=table.get('headers',[])
  if not headers:continue
  for row in table.get('rows',[]):
   if not row:continue
   matched=any(norm(cell)==norm(query) for cell in row) if query else any(norm(row[0]) and norm(row[0]) in norm(q) for q in excerpts)
   if matched and len(row)==len(headers):candidates.append((headers,row))
 unique=[]
 for item in candidates:
  if item not in unique:unique.append(item)
 if len(unique)!=1:
  # A category tied directly to the exact query may be reportable even without a table.
  # No numeric score, volume or column label is inferred from this compact text.
  if query:
   import re
   for excerpt in excerpts:
    match=re.fullmatch(re.escape(norm(query))+r'\s*(very hard|super hard|hard|medium|easy|very easy)',norm(excerpt))
    if match:return {'source':'compact_excerpt','message':'For “'+query+'”, the page labels it “'+match.group(1)+'”. I have not verified a numeric difficulty score.','fields':[{'label':'Observed category','value':match.group(1)}],'missing_fields':['Numeric difficulty score'],'complete':False,'query':query}
  return None
 headers,row=unique[0];fields=[{'label':str(k),'value':str(v)} for k,v in zip(headers,row) if str(k).strip()]
 lines=[f['label']+': '+f['value'] for f in fields]
 missing=[label for label in requested if not any(norm(label)==norm(h) for h in headers)]
 message='Here is what the tool returned for “'+str(query or row[0])+'”:\n'+'\n'.join(lines)
 if missing:message+='\nNot verified in this row: '+', '.join(missing)+'.'
 return {'source':'table','speech_message':message if len(message)<=650 else 'For '+str(query or row[0])+', '+'. '.join(f['label']+' is '+f['value'] for f in fields[:4])[:550]+'. Full details are in the chat.','message':message,'fields':fields,'missing_fields':missing,'complete':not missing,'query':query or row[0]}

def owner_query(session,goal=None,explicit=''):
 if explicit:return explicit
 import re
 quoted=re.findall(r'["“]([^"”]{1,300})["”]',session.get('input',''))
 if quoted:return quoted[-1]
 return next((op.get('value','') for op in (goal or {}).get('operations',[]) if 'keyword' in op.get('target','').casefold() and op.get('value')), '')

def observation_report(content,query='',excerpts=(),requested=()):
 result=table_report(content,query,excerpts,requested)
 if result:return result
 if not query:return None
 import re
 text=' '.join(content.get('text','').split())
 pattern=r'no\s+(keyword ideas|results|matches|data)(?:\s+(?:found|available))?\s+(?:for|matching)\s*[“"\u2018\u2019\']?'+re.escape(query)+r'(?:[”"\u2018\u2019\']|(?=\s|[.!?]|$))'
 match=re.search(pattern,text,re.I)
 if not match:return None
 kind=match.group(1).lower()
 message='The tool returned no '+kind+' for “'+query+'”. '+('That search did not provide a difficulty score or search-volume figure.' if kind=='keyword ideas' else 'I do not have matching results to summarise from this page.')
 return {'source':'empty_result','query':query,'fields':[],'complete':True,'missing_fields':[],'message':message,'speech_message':message,'evidence_text':match.group(0),'outcome':'no_results'}
