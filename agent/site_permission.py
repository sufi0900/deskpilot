"""Exact-origin interaction consent; browser host grants remain Chrome controlled."""
import re,secrets,time,json
from urllib.parse import urlsplit

def target(live,tab_id):
 state=live.engine.tools.browser_tabs();tabs=[t for t in state.get('tabs',[]) if t['id']==tab_id]
 if not state.get('available') or len(tabs)!=1:raise ValueError('INVALID_TARGET: Select the connected browser and exact tab first.')
 if not state.get('control'):raise ValueError('BROWSER_CONTROL_REQUIRED: Enable tab control in this extension before website interaction.')
 tab=tabs[0];u=urlsplit(tab['url'])
 if u.scheme not in ('http','https') or not u.hostname or u.username or u.password:raise ValueError('INVALID_TARGET: A normal website is required.')
 return state,tab,u.scheme+'://'+u.netloc

def request(live,s,tab_id):
 state,tab,origin=target(live,tab_id)
 if tab.get('capabilities',{}).get('reading') is False:return {'status':'blocked','errorCode':'HOST_PERMISSION_REQUIRED','message':'Chrome has not granted access to this website. Please allow site access in the extension, then I can request interaction.'}
 if tab.get('capabilities',{}).get('interaction'):return {'status':'observed','permission_only':True,'message':'Interaction is already enabled for '+origin+'.','next_step':'Inspect the requested control and continue the held task. This is not proof the task is complete.'}
 if tab.get('capabilities',{}).get('permission_protocol')!=1:
  s['site_permission_blocker']={'tab_id':tab_id,'connection':state.get('connection_id')}
  return {'status':'blocked','errorCode':'ADAPTER_UPDATE_REQUIRED','message':'The connected browser extension cannot accept website approval from chat yet. Reload the updated PC Voice Agent Tabs extension in this browser profile, then refresh its connection. No permission changed.','extension_version':tab.get('capabilities',{}).get('adapter_version'),'required_permission_protocol':1}
 goal=live.foundation.current() or {}
 row={'id':'owner-'+secrets.token_hex(12),'turn':s['turn'],'session':s['id'],'chat':live.chat_scope.id,'connection':state.get('connection_id'),'browser_session':state.get('browser_session_id'),'tab_id':tab_id,'window_id':tab['windowId'],'origin':origin,'goal_id':goal.get('id'),'expires':time.time()+180}
 s['site_consent']=row;s['waiting_turn']=s['turn']
 live.engine.diagnostics.audit.add('permission.requested',chat_id=live.chat_scope.id,session_id=s['id'],turn_id=s['turn'],request_id=row['id'],status='waiting',context_fingerprint=live.engine.diagnostics.audit.fingerprint({'origin':origin,'connection':row['connection']}))
 return {'status':'waiting','interaction_state':'waiting_for_owner','permission_only':True,'permission_request_id':row['id'],'question':'May I enable interaction for '+origin+' in '+(state.get('profile_label') or 'the selected browser profile')+'?','next_step':'Ask this one exact-site consent question in the selected reply language and wait for a new owner turn. Do not approve it yourself. After clear contextual permission classify that new turn as action, then call confirm_site_interaction with this request ID. No website action has happened.'}

async def confirm(live,s,request_id):
 row=s.get('site_consent')
 if not row or row['id']!=request_id or row['expires']<time.time() or row['session']!=s['id'] or row['chat']!=live.chat_scope.id:raise ValueError('PERMISSION_REQUIRED: This permission request is missing or expired.')
 if s['turn']!=row['turn']+1:raise ValueError('PERMISSION_REQUIRED: Permission needs a separate immediate owner response; ask again after unrelated discussion.')
 decision=s.get('site_consent_decision') or {}
 if (decision.get('request_id'),decision.get('revision'),decision.get('turn'))==(row['id'],s['revision'],s['turn']):
  intent=decision['intent']
 else:
  # Conservative offline fallback; the normal desktop path uses a separate semantic interpreter.
  text=re.sub(r'[^\w\s]','',s['input'].strip().casefold()).strip()
  positive={'yes','yes please','yes allow it','allow it','enable it','haan','han','ha','ji','ji haan','han ji','haan ji','theek hai kar do','ji kar do','haan kar do','han kar do','haan ji kar do','han ji kar do','ہاں','جی','جی ہاں','ہاں جی','جی کر دیں','ٹھیک ہے کر دو','ہاں جی کر دو'}
  intent='approve' if text in positive else 'reject' if text in {'no','no thanks','deny','cancel','nahi','nahin','نہیں'} else 'unclear'
 if intent=='reject':
  s.pop('site_consent',None);s.pop('site_consent_decision',None);return {'status':'observed','permission_only':True,'message':'I have left interaction disabled for '+row['origin']+'.'}
 if intent!='approve':
  row['turn']=s['turn'];row['expires']=time.time()+180;s['waiting_turn']=s['turn'];s.pop('site_consent_decision',None)
  return {'status':'waiting','interaction_state':'waiting_for_owner','permission_only':True,'question':'Would you like me to enable interaction for '+row['origin']+'?','next_step':'The response was unclear. Ask one natural clarification; do not demand fixed words or grant access.'}
 state,tab,origin=target(live,row['tab_id']);goal=live.foundation.current() or {}
 if (state.get('connection_id'),state.get('browser_session_id'),tab['windowId'],origin,goal.get('id'))!=(row['connection'],row['browser_session'],row['window_id'],row['origin'],row['goal_id']):raise ValueError('INVALID_TARGET: Website, profile or held goal changed. Ask again for the current target.')
 # Consume before dispatch: an uncertain grant must not be silently repeated.
 s.pop('site_consent',None);s.pop('site_consent_decision',None)
 live.engine.diagnostics.audit.add('permission.approved',chat_id=live.chat_scope.id,session_id=s['id'],turn_id=s['turn'],request_id=row['id'],status='approved')
 result=await live.engine.tools.chrome.run('interaction_permission',str(row['tab_id']),json.dumps({'origin':origin,'enabled':True,'approval_id':row['id']}))
 content=result.get('content',{})
 if result.get('verified') is not True or content.get('origin')!=origin or content.get('interaction') is not True:raise ValueError('VERIFICATION_FAILED: The extension did not confirm this website permission.')
 live.engine.diagnostics.audit.add('permission.verified',chat_id=live.chat_scope.id,session_id=s['id'],turn_id=s['turn'],request_id=row['id'],status='enabled')
 return {'status':'observed','permission_only':True,'message':'Interaction is now enabled for '+origin+'.','evidence':{'kind':'extension_permission','origin':origin},'next_step':'Continue the original held task from a fresh control inspection. Permission approval does not mean a message was sent or the task completed; do not create a new goal from yes.'}

def approval_context(live,id):
 s=live.get(id);row=s.get('site_consent') or {}
 eligible=bool(row and row.get('expires',0)>=time.time() and row.get('session')==id and row.get('chat')==live.chat_scope.id and s['turn']==row['turn']+1)
 return {'eligible':eligible,'task_id':row.get('id'),'revision':s['revision'],'turn':s['turn'],'input':s['input'],'request':'Enable interaction only for the exact pending website. Permission does not send a message or complete the original task.','plan':{'origin':row.get('origin'),'connection':row.get('connection'),'tab_id':row.get('tab_id')}}

def record_decision(live,id,body):
 s=live.get(id);context=approval_context(live,id)
 if not context['eligible'] or body.get('request_id')!=context['task_id'] or body.get('revision')!=context['revision'] or body.get('intent') not in ('approve','reject','unclear'):raise ValueError('PERMISSION_REQUIRED: The owner response or pending website changed. No permission changed.')
 s['site_consent_decision']={'request_id':context['task_id'],'revision':context['revision'],'turn':s['turn'],'intent':body['intent']}
 return {'recorded':True}

def compatibility_blocker(live,s,name,args):
 row=s.get('site_permission_blocker')
 if not row or name not in ('fill_browser_field','click_browser_control','reload_browser_tab','close_browser_tab','revise_browser_form','reload_and_retry_form') or args.get('tab_id')!=row['tab_id']:return None
 state=live.engine.tools.browser_tabs()
 if state.get('connection_id')!=row['connection']:return None
 tab=next((t for t in state.get('tabs',[]) if t['id']==row['tab_id']),None)
 if tab and tab.get('capabilities',{}).get('permission_protocol')==1:
  s.pop('site_permission_blocker',None);return None
 return {'status':'blocked','errorCode':'ADAPTER_UPDATE_REQUIRED','message':'This browser connection still cannot accept interaction approval from chat. Reload the updated PC Voice Agent Tabs extension in this profile and refresh its connection. Reloading the website will not enable interaction. No new website action was attempted.','next_step':'Explain this actual blocker naturally in the selected language. Do not reload the website, try another control, or claim work is ongoing. Continue only after the extension advertises the permission protocol.'}
