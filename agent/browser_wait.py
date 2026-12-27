"""Bounded read-only polling. Never repeat the initiating write."""
import asyncio,time

def human_handoff(content):
 uncertain=content.get('human_verification',{}).get('verification_state')=='unknown'
 message=('A human-verification control is visible, and I cannot confirm whether its check is complete. Please check it in your browser, then tell me to continue.' if uncertain else 'This page is asking for human verification. Please complete the check in your browser, then tell me to continue. I have not submitted the request again.')
 return {'status':'waiting','interaction_state':'waiting_for_owner','verified':False,'condition_met':False,'errorCode':'HUMAN_VERIFICATION_REQUIRED','message':message,'question':'Please complete the human-verification check in your browser, then tell me to continue.','next_step':'Wait for the owner. On continuation, read the same page again before any action; do not click or solve the challenge.'}

async def wait_for_observation(read, *, expected_text='', timeout_seconds=30, interval=.6):
 if not isinstance(expected_text,str) or len(expected_text)>300:raise ValueError('INVALID_ARGUMENTS: Use a short result text condition.')
 if type(timeout_seconds) not in (int,float) or not 1<=timeout_seconds<=60:raise ValueError('INVALID_ARGUMENTS: Wait deadline must be 1–60 seconds.')
 deadline=time.monotonic()+timeout_seconds;attempts=0;last=None;last_reason='no_observation';last_excerpt=''
 while True:
  remaining=deadline-time.monotonic()
  if remaining<=0:break
  try:last=await asyncio.wait_for(read(),remaining)
  except asyncio.TimeoutError:break
  except ValueError as error:
   if not str(error).startswith(('PAGE_LOADING:','EMPTY_PAGE_TEXT:')):raise
   last=None
  attempts+=1
  content=(last or {}).get('content',{})
  text=content.get('text','');last_excerpt=text[-1800:];loading=content.get('ready_state')=='loading' or content.get('loading') is True
  if content.get('human_verification',{}).get('present') and not (expected_text and expected_text.casefold() in text.casefold()):return {**human_handoff(content),'attempts':attempts,'diagnostics':{'challenge':content['human_verification']}}
  last_reason='loading' if loading else 'empty_text' if not text else 'condition_not_found' if expected_text and expected_text.casefold() not in text.casefold() else 'ready'
  if not loading and text and (not expected_text or expected_text.casefold() in text.casefold()):
   return {'status':'observed','condition_met':True,'verified':True,'attempts':attempts,'content':content,'note':'Fresh observation only. This does not prove an upload, send or unrelated action completed.'}
  await asyncio.sleep(min(interval,max(0,deadline-time.monotonic())))
 return {'status':'uncertain','condition_met':False,'verified':False,'attempts':attempts,'errorCode':'RESULT_WAIT_TIMEOUT','message':'I waited, but could not confirm the result from the page. I have not submitted the request again.','reconciliation':'required','diagnostics':{'reason':last_reason,'expected_text':expected_text,'attempts':attempts,'last_page_excerpt':last_excerpt,'note':'Excerpt may omit relevant content. A failed condition match does not establish that no result exists.'},'next_step':'Inspect the current page. If the requested result is already present, use report_browser_result with exact visible excerpts; do not resubmit.'}

def normalize_url_value(value):
 import re
 from urllib.parse import urlsplit
 if not isinstance(value,str):raise ValueError('INVALID_ARGUMENTS: URL must be text.')
 text=value.strip();match=re.fullmatch(r'\[[^\]]*\]\((https?://[^\s]+)\)',text)
 if match:text=match.group(1)
 if text.startswith('<') and text.endswith('>'):text=text[1:-1]
 if not text.startswith(('https://','http://')):text='https://'+text
 try:u=urlsplit(text);port=u.port
 except ValueError:raise ValueError('INVALID_URL: Provide the website address without surrounding instructions.')
 if u.scheme not in ('https','http') or not u.hostname or '.' not in u.hostname or u.username or u.password or any(c.isspace() for c in text):raise ValueError('INVALID_URL: Provide a complete website address.')
 return text
