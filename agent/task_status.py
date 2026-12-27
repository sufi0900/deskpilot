"""Read-only progress questions: historical evidence, never resumption authorization."""
import re

def is_status_question(text):
 text=str(text).casefold().strip()
 # A mixed request that explicitly resumes/changes work must go through normal intent handling.
 if re.search(r'(?:^|[.!?]\s*|\b(?:now|then|and|please)\s+)(?:continue|resume|retry|proceed|open|close|click|type|enter|delete|fill|edit)\b|جاری رکھ|دوبارہ کرو',text):return False
 return bool(re.search(r"\b(what happened|kya hua|what(?:’s|'s| is).{0,12}(?:progress|status)|any (?:updates?|progress)|task status|work status|where (?:are we|did we get)|how far|have you finished|did you (?:continue|retry|finish)|are (?:we|you) done|is it (?:done|finished)|how is (?:the )?(?:work|task)|(?:kaam|kam).{0,25}(?:kahan|kahaan|kaha).{0,12}tak|(?:kahan|kahaan).{0,10}tak.{0,15}(?:pahun|pohn|ponch))\b|کام کہاں تک|کہاں تک پہنچ|کیا ہوا|کام کتنا",text))

def status_report(live):
 s=live.active or {};task=live.engine.active_task();goal=live.foundation.current()
 brief=live.task_brief.latest() or {};last=brief.get('last_outcome') or s.get('brief_outcome') or (s.get('previous_task_brief') or {}).get('last_outcome') or {}
 if last.get('result_complete') and last.get('message'):return {'status':'observed','status_only':True,'verified':False,'message':'The latest result was read and reported: '+last['message']+' This is saved status, not a new screen check.','progress':{'result_complete':True,'blocker':None}}
 completed=[]
 if task:
  completed=[x.get('tool','step') for x in task.get('log',[]) if x.get('status')=='completed' and x.get('output',{}).get('verified') is True]
 code=last.get('errorCode') or (task or {}).get('error_code')
 error=str(last.get('message') or (task or {}).get('error') or '')
 if 'Enable personal tab control' in error:code='PERMISSION_REQUIRED'
 reasons={'PERMISSION_REQUIRED':'Browser interaction is not enabled for the selected connection or website. Enable it in the extension, then ask me to continue.','BROWSER_DISCONNECTED':'The selected browser connection is unavailable. Reconnect that extension before continuing.','PAGE_UNAVAILABLE':'The page or browser connection changed before I could confirm the action.','HUMAN_VERIFICATION_REQUIRED':'The page is waiting for a human-verification check. Please complete it in the browser.','RESULT_WAIT_TIMEOUT':'The result was not confirmed before the wait deadline. It needs a fresh page read, not another submission.','RESULT_NOT_GROUNDED':'The result text did not match a fresh page read, so it was not safe to report.'}
 title=goal.get('goal') if goal else (task or {}).get('plan',{}).get('summary')
 if not title:return {'status':'observed','status_only':True,'verified':False,'message':'I do not have a recorded active task in this conversation yet. I have not started or changed anything in response to your status question.','progress':{'goal':None,'completed_steps':[],'blocker':code}}
 message='The recorded task is: '+str(title)[:240]+'. '
 if task:message+='The latest saved execution record is '+str(task.get('plan',{}).get('summary','an execution attempt'))[:180]+'. '
 if completed:message+=str(len(completed))+' step(s) in that execution record have verified results. '
 else:message+='I do not have a verified execution step to report yet. '
 if code:message+=reasons.get(code,'The last attempt stopped with an execution error; its details are in Tasks. ' + (error[:250] if error and not re.search(r'(gsk_|sk-proj-|AIza)',error) else ''))
 elif (task or {}).get('status')=='completed':message+='The saved execution task is marked completed; this is recorded status, not a new check of the screen.'
 elif (goal or {}).get('status')=='completed':message+='The held goal was previously marked completed. This is recorded status, not a new screen check.'
 else:message+='The task is still pending; I have not resumed it or changed anything for this status question.'
 return {'status':'observed','status_only':True,'verified':False,'message':message,'progress':{'goal':title,'task_status':(task or {}).get('status'),'goal_status':(goal or {}).get('status'),'completed_steps':completed,'blocker':code},'note':'Historical recorded progress only; no action, permission or fresh verification.'}
