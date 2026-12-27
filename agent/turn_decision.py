"""Per-turn model decision boundary. No execution and no linguistic keyword matcher."""
KINDS={'conversation','capability','clarification','action'}
SAFE_TOOLS={'classify_owner_turn','publish_assistant_text','ask_owner_question','search_task_knowledge','inspect_task_foundation'}
GUIDANCE='First decide what the current owner means. A question about whether you can do something is a capability question, not authorization. Answer it naturally. A concrete request to do it now is an action. If unsure ask one natural clarification. Before any PC/browser/file/private-workspace tool, call classify_owner_turn for this turn. Do not infer authorization from a tool name or an old task. For action cite an exact current-owner excerpt. Then continue the existing target/permission/verification workflow.'

def classify(session,args):
 kind=args['kind'];excerpt=args.get('source_excerpt','').strip()
 if kind not in KINDS:raise ValueError('INVALID_ARGUMENTS: Unsupported turn decision.')
 if kind=='action' and (not excerpt or len(excerpt)>2000 or excerpt not in session['input']):
  raise ValueError('INTENT_SOURCE_REQUIRED: Action requires an exact excerpt from the current owner input.')
 existing=session.get('turn_decision')
 if existing and existing['turn']==session['turn'] and existing['kind']!='action' and kind=='action':
  raise ValueError('TURN_DECISION_CONFLICT: Do not change a question into action within the same owner turn. Ask for clarification and wait.')
 row={'turn':session['turn'],'revision':session['revision'],'kind':kind,'source_excerpt':excerpt if kind=='action' else ''}
 session['turn_decision']=row
 return row

def gate(session,name):
 if not session.get('intent_gate') or name in SAFE_TOOLS:return None
 row=session.get('turn_decision') or {}
 if row.get('turn')!=session['turn'] or row.get('revision')!=session['revision']:
  return {'conversation_gate':True,'status':'decision_required','errorCode':'TURN_INTENT_REQUIRED','next_step':GUIDANCE}
 if row['kind']!='action':
  return {'conversation_gate':True,'status':'conversation_only','errorCode':'TURN_NOT_ACTION','next_step':'The current owner turn is a question or clarification, not an action request. Answer that question naturally in the selected reply language. Do not inspect connected browsers, files or private workspace, create a goal, or narrate a tool failure. Wait for a later explicit action request.'}
 return None
