"""Phase 2 durable observation, multi-tab orchestration, cross-tab clipboard, and browser-to-disk controller."""
import asyncio
import json
import secrets
import time
from urllib.parse import parse_qs, urlsplit
import re
from .receipt_links import readable_receipt, display_link
from .chat_outcome import conversation_path
from .action_outcome import recorded_output, check_output
from .search_memory import search_evidence

VERSION = 'phase2-0.44.3'
PRIVATE_TARGET_RE = re.compile(r'password|passcode|otp|token|secret|cvv|cvc|credit\s*card|iban|routing|ssn|tax', re.I)
SUPPORTED_KINDS = (
    'open','open_tabs','observe','tabs','scroll','select_tab','close_tab','go_back',
    'click','fill','key','copy_from_tab','paste_to_tab','chatgpt_prompt','inspect_task_page','inspect_output','compare_tabs',
    'download','upload','save_to_disk','read_from_disk','export_data'
)

def task_focus(record):
    """Small, per-chat view derived from the durable action journal, including old records."""
    if not record:
        return None
    focus = {'task_id':record['id'], 'goal':record['goal'][:350], 'status':record['status'], 'steps':[]}
    focus.update(record.get('read_anchor',{}))
    for act in record['actions'].values():
        kind = act['kind']
        focus['steps'].append({'kind':kind,'status':act['status']})
        act_args = act.get('args',{}) if isinstance(act.get('args'),dict) else {}
        if act_args.get('url'):
            focus['last_attempted_url'] = str(act_args['url'])
            focus['last_attempted_kind'] = kind
        elif isinstance(act_args.get('urls'),list) and act_args['urls']:
            focus['last_attempted_url'] = str(act_args['urls'][0])
            focus['last_attempted_kind'] = kind
        if kind == 'chatgpt_prompt':
            args = act.get('args',{})
            out = act.get('result') or act.get('dispatch_checkpoint',{})
            state = out.get('submission_status','uncertain')
            if act['status']!='observed':
                # Legacy records already distinguish a lookup failure before any input.
                action_error = act.get('error_code')
                if action_error is None and act is list(record['actions'].values())[-1]:
                    action_error = record.get('error_code')
                state = 'not_sent' if action_error in ('COMPOSER_UNAVAILABLE','COMPOSER_AMBIGUOUS','DRAFT_CONFLICT','DRAFT_CHANGED','TAB_NOT_FOUND','AMBIGUOUS_TAB') else 'uncertain'
            focus['delivery'] = {'site':'ChatGPT','requested_send':args.get('submit') is True,
                                 'text':str(args.get('text') or out.get('pasted_text') or record.get('bound_draft_text',''))[:4000],
                                 'state':state}
            if args.get('draft_task_id'):
                focus['delivery']['draft_task_id']=args['draft_task_id']
            if (act['status']=='observed' and not args.get('submit') and out.get('verified') is True
                    and state=='not_requested' and out.get('target_tab_id') and out.get('pasted_text')
                    and urlsplit(out.get('destination_url','')).hostname in ('chatgpt.com','www.chatgpt.com')):
                focus['delivery']['draft_ref']={'id':out['target_tab_id'],'url':out['destination_url'],
                                                'document':out.get('draft_document')}
            anchor = out.get('send_anchor')
            if not anchor and out.get('url'):
                path=conversation_path(out['url'])
                if path and path!='/':
                    anchor={'thread_path':path}
            if anchor and out.get('target_tab_id'):
                focus['delivery']['anchor']=anchor
                focus['page_ref']={'id':out['target_tab_id'],'host':'chatgpt.com','title':'ChatGPT','gate':False}
            focus['delivery']['reply_state']=out.get('reply_state','unknown')
            if out.get('reply_text'):
                focus['delivery']['last_reply']=out['reply_text'][:1100]
        if act['status'] != 'observed':
            continue
        out = act.get('result',{})
        tab_id = out.get('target_tab_id') or out.get('tab_id')
        host = urlsplit(out.get('destination_url') or out.get('url') or '').hostname
        if tab_id and host:
            focus['page_ref'] = {'id':tab_id,'host':host,'title':host if str(out.get('title','')).startswith(('http://','https://')) else str(out.get('title',''))[:150],
                                 'gate':out.get('submission_status')=='challenge' or out.get('page_state')=='bot_or_verification_gate' or '/sorry/' in str(out.get('url',''))}
            if focus['page_ref']['gate'] or out.get('page_state')=='signed_out_login_wall':
                focus['human_step']=True
            else:
                focus.pop('human_step',None)
            address=urlsplit(out.get('url',''))
            if host.removeprefix('www.') in ('google.com','bing.com','duckduckgo.com'):
                term=parse_qs(address.query).get('q',[''])[0]
                if term and not address.path.startswith('/sorry/'):
                    focus['page_ref']['query']=term[:4000]
        if kind=='inspect_task_page' and out.get('checked_delivery') and focus.get('delivery'):
            delivery=focus['delivery'].copy()
            if out['submission_status']!='unconfirmed' or delivery['state']!='confirmed':
                delivery['state']=out['submission_status']
            delivery.update(anchor=out['send_anchor'],reply_state=out['reply_state'])
            if out.get('reply_text'):
                delivery['last_reply']=out['reply_text'][:1100]
            focus['delivery']=delivery
        if kind == 'key' and out.get('checked_query'):
            focus.pop('search_draft', None)
            focus['search_query'] = out['checked_query']
            focus['transfer'] = {'host':host,'submission':out.get('submission_status','unconfirmed')}
        if kind in ('inspect_task_page','key') and out.get('checked_query') and 'page_ref' in focus:
            focus['page_ref']['query'] = out['checked_query']
        if kind=='inspect_task_page' and 'page_ref' in focus and not focus['page_ref']['gate'] and out.get('page_state')!='signed_out_login_wall':
            focus.pop('human_step', None)
            if out.get('search_results') and (not out.get('checked_query') or parse_qs(urlsplit(out.get('url','')).query).get('q')==[out['checked_query']]):
                focus.pop('search_draft', None)
                if 'transfer' in focus:
                    focus['transfer']={**focus['transfer'],'submission':'confirmed'}
        if kind == 'close_tab':
            focus.pop('human_step', None)
            if not out.get('tabs'):
                focus.pop('page_ref', None)
        if kind == 'open':
            url = urlsplit(act.get('args',{}).get('url',''))
            if url.scheme=='https' and url.hostname in ('www.google.com','google.com') and url.path=='/search':
                query = parse_qs(url.query).get('q',[''])[0]
                if 0<len(query)<=4000:
                    focus['search_query'] = query
                    focus['transfer'] = {'host':url.hostname,'submission':'challenge' if '/sorry/' in out.get('url','') else 'navigation'}
        if kind == 'open_tabs':
            focus['opened_hosts'] = [urlsplit(t.get('url','')).hostname for t in out.get('opened_tabs',[])][:8]
        if kind == 'copy_from_tab' and '/sorry/' not in str(out.get('url','')):
            focus['copied'] = {'task_id':record['id'],'host':urlsplit(out.get('url','')).hostname,'rank':(out.get('source_story') or {}).get('rank'),
                               'text':str(out.get('copied_text',''))[:240]}
        if kind in ('paste_to_tab','chatgpt_prompt') and out.get('verified'):
            target = urlsplit(out.get('destination_url') or out.get('url',''))
            focus['transfer'] = {'host':target.hostname, 'submission':out.get('submission_status','unknown')}
            value = out.get('pasted_text','')
            args = act.get('args',{})
            if target.hostname in ('google.com','www.google.com','www.bing.com','bing.com','duckduckgo.com','www.duckduckgo.com') and 'search' in str(args.get('target','')).lower() and 0<len(value)<=4000:
                if args.get('submit_key')=='Enter':
                    focus['search_query'] = value
                elif kind=='paste_to_tab' and out.get('submission_status')=='not_requested' and tab_id:
                    focus['search_draft'] = {'query':re.sub(r'[\r\n\t]+',' ',value).strip(),'url':out.get('destination_url') or out.get('url'),'tab_id':tab_id}
    output=recorded_output(record)
    if output:
        focus['output_name']=output.get('filename') or output['path']
    focus['steps'] = focus['steps'][-8:]
    return focus


class TaskController:
    def __init__(self, engine):
        self.engine, self.db = engine, engine.db
        self.lock, self.workers = asyncio.Lock(), {}
        self.db.execute('CREATE TABLE IF NOT EXISTS controller_tasks(id TEXT PRIMARY KEY, chat TEXT, data TEXT)')
        self.db.execute('CREATE TABLE IF NOT EXISTS controller_search_focus(chat TEXT PRIMARY KEY, seq INTEGER NOT NULL, data TEXT)')
        self.db.execute('CREATE TABLE IF NOT EXISTS controller_composer_focus(chat TEXT PRIMARY KEY, seq INTEGER NOT NULL, task_id TEXT)')
        for _, raw in self.db.execute('SELECT id,data FROM controller_tasks').fetchall():
            r = json.loads(raw)
            if r['status'] == 'running':
                r['status'] = 'interrupted'
                for a in r['actions'].values():
                    if a['status'] == 'dispatched': a['status'] = 'uncertain'
                self.event(r, 'Restart interrupted this task; no actions replayed')
                self.save(r)
        self.db.commit()

    def event(self, r, label, **details):
        now = time.time()
        prior_state = details.get('state') if details.get('state') in ('failed','cancelled') else 'failed' if r['status']=='failed' else 'cancelled' if r['status'] in ('cancelled','interrupted') else 'completed'
        for e in r['events']:
            if e.get('state') == 'running': e['state'] = prior_state
        r['events'].append({'label': label, 'at': now, 'at_seconds': round(now-r['created_at'],1), 'state': 'completed', **details})

    def phase(self, tid, chat, stage):
        r = self.get(tid,chat)
        if r['status'] != 'running': return {'active':False}
        labels = {'planning':'Choosing the next browser action', 'summarizing':'Selecting key points from the page', 'checking':'Checking the collected page information'}
        if stage not in labels: raise ValueError('INVALID_PHASE')
        r['model_used']=True
        if not r['events'] or r['events'][-1]['label'] != labels[stage]:
            self.event(r,labels[stage],state='running');self.save(r)
        return {'active':True}


    def save(self, r):
        r['updated_at'] = time.time()
        # UPDATE preserves row ordering, unlike INSERT OR REPLACE.
        with self.db:
            self.db.execute('INSERT INTO controller_tasks VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', (r['id'], r['chat_id'], json.dumps(r)))
            if self.has_composer(r):
                self.db.execute('INSERT INTO controller_composer_focus SELECT chat,rowid,id FROM controller_tasks WHERE id=? '
                                'ON CONFLICT(chat) DO UPDATE SET seq=excluded.seq,task_id=excluded.task_id '
                                'WHERE excluded.seq>=controller_composer_focus.seq',(r['id'],))

            projection=search_evidence(r)
            if projection:
                seq=self.db.execute('SELECT rowid FROM controller_tasks WHERE id=?',(r['id'],)).fetchone()[0]
                self.db.execute('INSERT INTO controller_search_focus VALUES(?,?,?) ON CONFLICT(chat) DO UPDATE SET seq=excluded.seq,data=excluded.data WHERE excluded.seq>=controller_search_focus.seq',
                                (r['chat_id'],seq,json.dumps(projection)))

    @staticmethod
    def has_composer(record):
        return bool(record.get('read_anchor',{}).get('delivery') or any(
            a['kind']=='chatgpt_prompt' for a in record['actions'].values()))

    def latest_composer(self, chat):
        row=self.db.execute('SELECT task_id FROM controller_composer_focus WHERE chat=?',(chat,)).fetchone()
        if row:
            record=self.get(row[0],chat) if row[0] else None
        else:
            # Build the pointer once for existing installations, even past the recent-page window.
            record=None
            for seq,raw in self.db.execute('SELECT rowid,data FROM controller_tasks WHERE chat=? ORDER BY rowid DESC',(chat,)):
                candidate=json.loads(raw)
                if self.has_composer(candidate):
                    record=candidate
                    break
            with self.db:
                self.db.execute('INSERT OR IGNORE INTO controller_composer_focus VALUES(?,?,?)',
                                (chat,seq if record else 0,record['id'] if record else None))
        if record:
            actions={k:a for k,a in record['actions'].items() if a['kind']=='chatgpt_prompt' or a.get('args',{}).get('check_outcome')}
            focus=task_focus({**record,'actions':actions})
            return {k:focus[k] for k in ('task_id','delivery','page_ref') if k in focus}

    def latest_search(self, chat):
        row=self.db.execute('SELECT data FROM controller_search_focus WHERE chat=?',(chat,)).fetchone()
        if row:
            return json.loads(row[0]) if row[0] else None
        # Lazily index pre-upgrade history once, including drafts older than the page window.
        found=None
        seq=0
        for seq,raw in self.db.execute('SELECT rowid,data FROM controller_tasks WHERE chat=? ORDER BY rowid DESC',(chat,)):
            found=search_evidence(json.loads(raw))
            if found:
                break
        with self.db:
            self.db.execute('INSERT OR IGNORE INTO controller_search_focus VALUES(?,?,?)',(chat,seq if found else 0,json.dumps(found) if found else None))
        return found

    def get(self, tid, chat):
        row = self.db.execute('SELECT data FROM controller_tasks WHERE id=? AND chat=?', (tid, chat)).fetchone()
        if not row: raise ValueError('TASK_NOT_FOUND')
        return json.loads(row[0])

    def latest(self, chat):
        row = self.db.execute('SELECT data FROM controller_tasks WHERE chat=? ORDER BY rowid DESC LIMIT 1', (chat,)).fetchone()
        return json.loads(row[0]) if row else None

    def start(self, chat, goal, request_id=None, provider=None, model=None, max_actions=None):
        if not isinstance(chat, str) or not chat or len(chat) > 200: raise ValueError('INVALID_CHAT')
        if not isinstance(goal, str) or not goal.strip() or len(goal) > 6000: raise ValueError('INVALID_GOAL')
        if request_id is not None and (not isinstance(request_id, str) or not request_id or len(request_id)>200): raise ValueError('INVALID_REQUEST_ID')
        rows = [json.loads(row[0]) for row in self.db.execute('SELECT data FROM controller_tasks WHERE chat=?', (chat,))]
        for r in rows:
            if request_id and r.get('request_id') == request_id:
                if r['goal'] != goal: raise ValueError('REQUEST_ID_CONFLICT')
                return {**r, 'reused': True}
        if any(r['status'] == 'running' for r in rows): raise ValueError('TASK_ALREADY_RUNNING')
        r = {'id': secrets.token_hex(16), 'chat_id': chat, 'request_id': request_id, 'goal': goal,
             'model_used':False,'provider': provider, 'model': model, 'max_actions': max_actions,
             'status': 'running', 'events': [], 'actions': {}, 'artifacts': [], 'created_at': time.time()}
        self.event(r, 'Preparing your browser request',state='running')
        self.save(r)
        return r

    def progress(self, chat):
        r = self.latest(chat)
        if not r: return {'active': False, 'steps': []}
        return {'created_at':r['created_at'], 'updated_at':r['updated_at'], 'task_id': r['id'], 'status': r['status'], 'active': r['status']=='running',
                'provider': r.get('provider'), 'model': r.get('model'), 'steps': r['events'][-8:],
                'current_highlight': r['events'][-1]['label'] if r['events'] else r['status']}

    async def act(self, tid, chat, aid, kind, args, purpose=None):
        async with self.lock:
            r = self.get(tid, chat)
            if not isinstance(aid,str) or not aid or len(aid)>200: raise ValueError('INVALID_ACTION_ID')
            if aid in r['actions']: raise ValueError('ACTION_ALREADY_DISPATCHED: no replay')
            if r['status'] != 'running': raise ValueError('TASK_NOT_RUNNING')
            max_actions = r.get('max_actions')
            if isinstance(max_actions, int) and max_actions > 0 and len(r['actions']) >= max_actions:
                raise ValueError('ACTION_BUDGET_EXHAUSTED')
            if kind not in SUPPORTED_KINDS: raise ValueError('UNSUPPORTED_TOOL')
            if not isinstance(args,dict): raise ValueError('INVALID_ARGS')
            if kind in ('click','fill','upload','download') and not (str(args.get('ref','')).strip() or str(args.get('target','')).strip() or str(args.get('file_path','')).strip() or str(args.get('url','')).strip()):
                raise ValueError('UNSUPPORTED_TOOL: action requires a target, ref, url, or file_path')
            if kind in ('click','fill','paste_to_tab') and PRIVATE_TARGET_RE.search(str(args.get('target',''))+' '+str(args.get('ref',''))):
                raise ValueError('RESTRICTED_CONTROL: Secret, password, and payment fields cannot be controlled.')
            if kind == 'open':
                u = urlsplit(str(args.get('url','')))
                if u.scheme not in ('http','https') or not u.hostname or u.username or u.password: raise ValueError('INVALID_URL')
            elif kind == 'open_tabs':
                urls = args.get('urls')
                if not isinstance(urls,list) or not urls: raise ValueError('INVALID_URL')
                for raw_u in urls:
                    u = urlsplit(str(raw_u))
                    if u.scheme not in ('http','https') or not u.hostname or u.username or u.password: raise ValueError('INVALID_URL')
            elif kind == 'scroll':
                if str(args.get('direction','down')).lower() not in ('down','up','bottom','top'): raise ValueError('INVALID_SCROLL_DIRECTION')
            elif kind == 'select_tab':
                if not str(args.get('tab_id','')).strip(): raise ValueError('INVALID_TAB_ID')
            elif kind == 'fill':
                fill_text = args.get('text')
                if not isinstance(fill_text,str) or not fill_text.strip() or len(fill_text)>4000: raise ValueError('INVALID_FILL_TEXT')
            elif kind == 'key':
                key_name = str(args.get('key') or args.get('text') or '')
                if key_name not in ('Enter','Tab','Escape','ArrowDown','ArrowUp'): raise ValueError('INVALID_KEY')
            runner = getattr(self.engine,'runner',None)
            if runner and not runner.done(): raise ValueError('REVIEWED_TASK_RUNNING')
            bound_key = kind=='key' and bool(args.get('source_task_id'))
            submit_draft=None
            if kind=='chatgpt_prompt' and 'draft_task_id' in args:
                previous=self.latest_composer(chat)
                delivery=(previous or {}).get('delivery',{})
                submit_draft=delivery.get('draft_ref')
                if (not submit_draft or previous['task_id']!=args['draft_task_id'] or args.get('submit') is not True
                        or 'text' in args or 'copy_task_id' in args or delivery['state']!='not_requested'):
                    r.update(status='failed',error_code='DRAFT_CHANGED')
                    self.save(r)
                    raise ValueError('DRAFT_CHANGED: No matching prepared message.')
                r['bound_draft_text']=delivery['text']
            if kind=='inspect_task_page' or bound_key:
                previous = task_focus(self.get(args.get('source_task_id',''),chat))
                if bound_key or args.get('check_search') is True:
                    search=self.latest_search(chat)
                    if not search or search['task_id']!=args['source_task_id'] or (bound_key and search['stage']!='prepared'):
                        r.update(status='failed',error_code='TARGET_CHANGED')
                        self.save(r)
                        raise ValueError('TARGET_CHANGED: The recorded search is no longer the active draft.')
                    r['bound_search']=search
                    previous['page_ref']={'id':search['tab_id'],'host':search['host'],'query':search['query'],'gate':search['stage']=='challenge'}
                    previous['search_query']=search['query']
                    if search['stage']=='prepared':
                        previous['search_draft']={'tab_id':search['tab_id'],'query':search['query'],'url':search['draft_url']}
                ref = previous.get('page_ref')
                if not ref:
                    raise ValueError('TAB_NOT_FOUND: No recorded page for this task.')
                if bound_key and (key_name!='Enter' or not previous.get('search_draft') or previous['search_draft']['tab_id']!=ref['id']):
                    raise ValueError('TARGET_CHANGED: No verified search draft for this key.')
                r['read_anchor'] = {k:previous[k] for k in ('page_ref','search_query','copied','transfer','human_step','search_draft') if k in previous}
                if kind=='inspect_task_page' and args.get('check_outcome') is True and previous.get('delivery',{}).get('requested_send'):
                    r['read_anchor']['delivery']=previous['delivery']
                if bound_key:
                    # The dispatch can become uncertain after Enter. Never replay from this record.
                    r['read_anchor']['search_query']=previous['search_draft']['query']
                    r['read_anchor'].pop('search_draft')
            if kind=='inspect_output':
                output=recorded_output(self.get(args.get('source_task_id',''),chat))
                if not output:
                    raise ValueError('TARGET_CHANGED: No unique recorded file.')
                r['output_to_check']=output
            r['actions'][aid] = {'status':'dispatched','kind':kind,'args':args}
            resource = urlsplit(str(args.get('url',''))).hostname or 'the current page'
            scroll_dir = str(args.get('direction','down')).lower()
            target_desc = str(args.get('target') or args.get('ref') or args.get('file_path') or 'control').strip()[:60]
            key_desc = str(args.get('key') or args.get('text') or 'key').strip()[:20]
            label = {
                'open':'Opening '+resource,
                'open_tabs':f"Opening {len(args.get('urls',[]))} browser tabs",
                'observe':'Reading the current page',
                'tabs':'Checking open browser tabs',
                'scroll':'Scrolling '+scroll_dir+' on the page',
                'select_tab':'Switching browser tab',
                'close_tab':'Closing browser tab',
                'go_back':'Navigating back to the previous page',
                'click':'Clicking '+target_desc,
                'fill':'Typing into '+target_desc,
                'key':'Pressing '+key_desc,
                'copy_from_tab':'Copying content from browser tab',
                'paste_to_tab':'Pasting clipboard content into '+target_desc,
                'chatgpt_prompt':'Writing to the ChatGPT composer',
                'inspect_task_page':'Checking the referenced tab again',
                'inspect_output':'Checking the file from the previous task',
                'compare_tabs':'Comparing open browser tabs',
                'download':'Downloading file from page to PC hard drive',
                'upload':'Uploading local file from PC hard drive to tab',
                'save_to_disk':'Saving content to PC hard drive',
                'read_from_disk':'Reading local file from PC hard drive',
                'export_data':'Exporting structured table/list to PC hard drive'
            }[kind]
            self.event(r,label,action_id=aid,state='running')
            # Model-supplied purpose is an intention, never a completion claim.
            if isinstance(purpose,str) and len(purpose)<=120 and not re.search(r'(saved|downloaded|uploaded|completed|finished|sent|success|[<>\n])',purpose,re.I):
                r['events'][-1]['purpose']=purpose

            self.save(r)
            self.workers[tid] = asyncio.current_task()
            try:
                c = self.engine.tools.control
                if kind!='inspect_output':
                    c.bind_chat_profile(chat)
                # start must run even for open: it switches an existing profile safely.
                if kind=='inspect_task_page' or bound_key or submit_draft:
                    if not c.context or (c._launched_profile and c._launched_profile!=c.active_profile):
                        raise ValueError('TAB_NOT_FOUND: The original browser session is not open.')
                elif kind not in ('inspect_output','save_to_disk','read_from_disk') or args.get('tab_id') or args.get('paste_to_target') or args.get('launch_in_app'):
                    await asyncio.wait_for(c.start(visible=True), 45)
                if kind=='open': operation = c.open(args['url'],visible=True)
                elif kind=='open_tabs': operation = c.open_tabs(args['urls'],visible=True)
                elif kind=='observe': operation = c.observe()
                elif kind=='tabs': operation = c.list_tabs()
                elif kind=='scroll': operation = c.scroll(args.get('direction','down'),args.get('amount'))
                elif kind=='select_tab': operation = c.select(str(args['tab_id']).strip())
                elif kind=='close_tab': operation = c.close_tab(args.get('tab_id'))
                elif kind=='go_back': operation = c.go_back()
                elif kind=='copy_from_tab': operation = c.copy_from_tab(args.get('tab_id'),args.get('target',''),args.get('slot','default'))
                elif kind=='paste_to_tab':
                    bound_copy={}
                    if 'source_action_id' in args:
                        source=r['actions'].get(args['source_action_id'],{})
                        value=source.get('result',{}).get('copied_text')
                        if (source.get('kind')!='copy_from_tab' or source.get('status')!='observed' or
                                not isinstance(value,str) or not value.strip() or not args.get('tab_id')):
                            raise ValueError('TARGET_CHANGED: The transfer has no verified source or destination.')
                        bound_copy['copied_text']=value
                    operation=c.paste_to_tab(args.get('tab_id'),args.get('target','search box'),args.get('ref',''),
                                             args.get('slot','default'),args.get('submit_key',''),**bound_copy)
                elif kind=='chatgpt_prompt':
                    value = r['bound_draft_text'] if submit_draft else args.get('text')
                    if value is None:
                        source_record = self.get(args['copy_task_id'],chat) if args.get('copy_task_id') else r
                        copied = next((a.get('result',{}) for a in reversed(list(source_record['actions'].values()))
                                       if a['kind']=='copy_from_tab' and a['status']=='observed'), {})
                        value = copied.get('copied_text')
                    # Only an agent-created draft in this same chat, tab and document can be replaced.
                    prior_draft = None
                    for (raw_record,) in self.db.execute('SELECT data FROM controller_tasks WHERE chat=? AND id!=? ORDER BY rowid DESC LIMIT 1',(chat,tid)):
                        for action in reversed(list(json.loads(raw_record)['actions'].values())):
                            out_draft = action.get('result',{})
                            if out_draft.get('action_performed')=='chatgpt_prompt' and out_draft.get('submission_status')=='not_requested':
                                prior_draft = out_draft
                                break
                    def checkpoint(evidence):
                        journal=self.get(tid,chat)
                        if journal['status']!='running':
                            raise asyncio.CancelledError()
                        journal['actions'][aid]['dispatch_checkpoint']=evidence
                        self.save(journal)
                    operation = c.chatgpt_prompt(value, submit=args.get('submit') is True, replace_draft=prior_draft,before_dispatch=checkpoint,
                                                 **({'submit_draft':submit_draft} if submit_draft else {}))
                elif bound_key:
                    operation = c.submit_recorded_search(ref,previous['search_draft'])
                elif kind=='inspect_task_page':
                    delivery=r['read_anchor'].get('delivery')
                    if delivery:
                        if not delivery.get('anchor'):
                            raise ValueError('TARGET_CHANGED: Missing original conversation evidence.')
                        operation=c.inspect_delivery(ref,delivery)
                    else:
                        operation=c.inspect_recorded_tab(ref,ref.get('query') or previous.get('search_query',''))
                elif kind=='inspect_output': operation = asyncio.to_thread(check_output,output)
                elif kind=='compare_tabs': operation = c.compare_tabs(args.get('tab_ids'))
                elif kind=='download': operation = c.download_from_tab(args.get('tab_id'),args.get('target',''),args.get('ref',''),args.get('url',''),args.get('save_dir',''))
                elif kind=='upload': operation = c.upload_to_tab(args.get('tab_id'),args.get('target',''),args.get('ref',''),args.get('file_path',''))
                elif kind=='save_to_disk': operation = c.save_to_disk(args.get('file_path',''),args.get('content',''),bool(args.get('from_clipboard',False)),args.get('tab_id'),args.get('save_dir',''),bool(args.get('append',False)))
                elif kind=='read_from_disk': operation = c.read_from_disk(args.get('file_path',''),bool(args.get('copy_to_clipboard',True)),args.get('paste_to_target',''),args.get('tab_id'),args.get('save_dir',''),bool(args.get('launch_in_app',False)))
                elif kind=='export_data': operation = c.export_table_or_list_to_disk(args.get('tab_id'),args.get('file_path',''),args.get('format','csv'),args.get('target',''),args.get('save_dir',''))
                elif kind in ('click','fill','key'):
                    if hasattr(c,'interact'):
                        operation = c.interact(kind,ref=str(args.get('ref','')).strip(),target=str(args.get('target','')).strip(),text=str(args.get('text','')),key=str(args.get('key') or args.get('text') or ''))
                    else:
                        operation = c.act(kind,str(args.get('ref') or args.get('target') or ''),str(args.get('text') or args.get('key') or ''))
                out = await asyncio.wait_for(operation, 45)
                if not isinstance(out,dict): raise ValueError('INVALID_OBSERVATION')
                if kind in ('open','open_tabs','observe','scroll','select_tab','go_back','click','fill','key','copy_from_tab','paste_to_tab','chatgpt_prompt','inspect_task_page','compare_tabs','download','upload') and not isinstance(out.get('url'),str): raise ValueError('INVALID_OBSERVATION')
                r = self.get(tid,chat)
                if r['status'] != 'running': raise asyncio.CancelledError()
                r['actions'][aid].update(status='observed',result=out)
                if isinstance(out.get('artifact'),dict) and out['artifact'].get('verified'):
                    r.setdefault('artifacts',[]).append(out['artifact'])
                done_label = (
                    ('Opened '+(urlsplit(out.get('url','')).hostname or 'the page')) if kind=='open'
                    else f"Opened {len(out.get('opened_tabs',[]))} browser tabs" if kind=='open_tabs'
                    else 'Page text captured' if kind=='observe'
                    else 'Rechecked the original saved file' if kind=='inspect_output'
                    else 'Browser tabs listed' if kind=='tabs'
                    else ('Scrolled '+scroll_dir+' and captured visible page text') if kind=='scroll'
                    else 'Switched browser tab and captured page text' if kind=='select_tab'
                    else 'Closed browser tab' if kind=='close_tab'
                    else 'Navigated back and captured page text' if kind=='go_back'
                    else ('Clicked '+target_desc+' and captured page state') if kind=='click'
                    else ('Entered text into '+target_desc) if kind=='fill'
                    else ('Pressed '+key_desc+' and captured page state') if kind=='key'
                    else 'Copied content to cross-tab clipboard' if kind=='copy_from_tab'
                    else ('Pasted clipboard content into '+target_desc) if kind=='paste_to_tab'
                    else 'Checked the ChatGPT composer' if kind=='chatgpt_prompt'
                    else 'Rechecked the recorded tab' if kind=='inspect_task_page'
                    else 'Compared open browser tabs' if kind=='compare_tabs'
                    else ('Downloaded file to '+str(out.get('downloaded_file','disk'))) if kind=='download'
                    else ('Uploaded file '+str(out.get('uploaded_file','from disk'))) if kind=='upload'
                    else ('Saved file to '+str(out.get('saved_file','disk'))) if kind=='save_to_disk'
                    else ('Exported structured data to '+str(out.get('exported_file','disk'))) if kind=='export_data'
                    else ('Read file from '+str(out.get('read_file','disk')))
                )
                self.event(r,done_label,action_id=aid)
                self.save(r)
                return out
            except BaseException as e:
                r = self.get(tid,chat)
                r['actions'][aid]['status'] = 'uncertain'
                has_observed = any(a.get('status')=='observed' for a in r['actions'].values())
                r['status'] = 'cancelled' if isinstance(e,asyncio.CancelledError) else ('running' if has_observed else 'failed')
                raw = str(e)
                code = 'PAGE_TIMEOUT' if isinstance(e,asyncio.TimeoutError) or 'Timeout' in type(e).__name__ else 'ADDRESS_NOT_FOUND' if 'ERR_NAME_NOT_RESOLVED' in raw or 'getaddrinfo' in raw else 'BROWSER_ACTION_FAILED'
                for known in ('COMPOSER_UNAVAILABLE','COMPOSER_AMBIGUOUS','DRAFT_CONFLICT','DRAFT_CHANGED','RANK_UNAVAILABLE','AMBIGUOUS_TAB','TARGET_CHANGED','SEARCH_FIELD_UNAVAILABLE','FIELD_MISMATCH','TAB_NOT_FOUND'):
                    if raw.startswith(known + ':'):
                        code = known
                        break
                r['actions'][aid]['error_code'] = code
                r['error_code'] = code
                r['reason'] = 'The browser could not finish this action.'
                self.event(r,'Browser action stopped',state='cancelled' if isinstance(e,asyncio.CancelledError) else 'failed')
                self.save(r)
                if isinstance(e,asyncio.CancelledError): raise
                raise ValueError(code+': Browser action failed; no successful result was recorded.') from e
            finally:
                self.workers.pop(tid,None)

    def finish(self, tid, chat, status, reason='', points=None, summary=None):
        r = self.get(tid,chat)
        if r['status']=='running':
            if status not in ('observed','partial','blocked','cancelled','failed','budget_exhausted'): raise ValueError('INVALID_TERMINAL_STATUS')
            if status=='observed' and not any(a['status']=='observed' for a in r['actions'].values()): raise ValueError('NO_OBSERVATION_EVIDENCE')
            r['status'], r['reason'] = status, str(reason)[:300]
            self.event(r,status.replace('_',' ').capitalize())
            self.save(r)
        if reason and r['status']!='cancelled': r['reason']=str(reason)[:300]
        if points and r['status'] in ('observed','partial'):
            texts = [a['result'].get('text','') for a in r['actions'].values() if a['status']=='observed']
            # Only exact, short page passages can be shown as selected key points.
            r['points'] = [p for p in points[:3] if isinstance(p,str) and 12<=len(p)<=260 and any(p in text for text in texts)]
        if isinstance(summary,str) and r['status'] in ('observed','partial','failed'):
            clean_summary = readable_receipt(summary.strip())[:6500]
            has_verified_artifacts = bool(r.get('artifacts'))
            if len(clean_summary)>=12 and (has_verified_artifacts or not re.search(r'\b(i downloaded|i uploaded|saved to [cd]:|created the file)\b',clean_summary,re.I)):
                r['summary'] = clean_summary
        self.save(r)
        return self.receipt(r)

    def receipt(self, r, file_query=False):
        if not r:
            return {'receipt_version':VERSION,'status':'unverified','executed':False,'requested_satisfied':False,'assistant_reply':"I don't have a recorded browser task in this chat yet. Tell me which page you want to open or read."}
        observations = [a['result'] for a in r['actions'].values() if a['status']=='observed']
        # Collapse repeated snapshots; the full action history is retained for diagnostics.
        unique = {}
        for o in observations: unique[(o.get('url'),o.get('text'),str(o.get('tabs','')),str(o.get('viewport','')),str(o.get('action_performed','')),str(o.get('copied_text','')),str(o.get('pasted_text','')))] = o
        pages = list(unique.values())
        latest = pages[-1] if pages else {}
        state = r['status']
        code = r.get('error_code','')
        artifacts = r.get('artifacts') if isinstance(r.get('artifacts'),list) else []
        if file_query:
            if artifacts:
                lines = [f"- **{a.get('filename') or a.get('path')}** (`{a.get('path')}`, {a.get('bytes',0)} bytes, SHA-256: `{str(a.get('sha256',''))[:16]}…`)" for a in artifacts]
                reply = "Here are the verified files recorded for this request:\n\n" + "\n".join(lines)
            else:
                reply = "I haven't saved a file for this request. Opening or reading a page doesn't download it."
        elif code in ('COMPOSER_UNAVAILABLE','COMPOSER_AMBIGUOUS','DRAFT_CONFLICT','DRAFT_CHANGED','RANK_UNAVAILABLE','AMBIGUOUS_TAB','TARGET_CHANGED','SEARCH_FIELD_UNAVAILABLE','FIELD_MISMATCH','TAB_NOT_FOUND'):
            reply = {'COMPOSER_AMBIGUOUS':'I found multiple possible message boxes in ChatGPT. I left them untouched.',
                     'COMPOSER_UNAVAILABLE':'I found the ChatGPT tab, but could not identify one editable message box. I did not send a message.',
                     'DRAFT_CONFLICT':'The ChatGPT tab already has a different draft in its message box. I left it there.',
                     'DRAFT_CHANGED':'The ChatGPT message box no longer matches the draft I prepared. I left it as it was and didn’t send anything.',
                     'RANK_UNAVAILABLE':'I could not verify the requested item on the loaded page. I stopped before pasting.',
                     'AMBIGUOUS_TAB':'Several tabs match that destination. Which tab number should I use?',
                     'TARGET_CHANGED':'The recorded tab is now on a different page. I could not verify the original target.',
                     'SEARCH_FIELD_UNAVAILABLE':'I could not identify a single editable search box in that tab.',
                     'FIELD_MISMATCH':'I could not verify the requested text in the field.',
                     'TAB_NOT_FOUND':'I could not find the requested tab in the assistant browser.'}[code]
        elif state=='blocked':
            reply = "I couldn’t match that instruction to an available action. Which step should I carry out?"
        elif state=='cancelled': reply = 'Stopped. I will wait for your next instruction.'
        elif state=='interrupted': reply = 'The previous attempt was interrupted when the backend restarted. I have not restarted it.'
        elif state=='running': reply = 'I am still working on your browser request.'
        elif state in ('failed','budget_exhausted') and not pages:
            reply = "I couldn't open or read the page. " + ('The address could not be found. Please check its spelling.' if code=='ADDRESS_NOT_FOUND' else 'The browser took too long to respond.' if code=='PAGE_TIMEOUT' else 'The browser or selected model did not return a usable result. Please check Diagnostics for the error details.')
        elif state=='partial' and not pages and r.get('summary'):
            reply = r['summary']
        elif pages:
            title = str(latest.get('title') or urlsplit(latest.get('url','')).hostname or 'the page').replace('\n',' ')[:180]
            summary = str(r.get('summary') or '').strip()
            if summary:
                reply = summary
            else:
                reply = 'I opened '+title+'.' if latest.get('url') else 'I checked the open browser tabs.'
                if state in ('partial','failed','budget_exhausted'): reply += ' I captured page text, but could not finish the rest of the request.'
            points = r.get('points',[])
            if points:
                reply += '\n\nKey passages from the page:\n\n'+'\n'.join('> '+p.replace('\n',' ')+'\n' for p in points)
            elif not summary and latest.get('text'):
                excerpt = str(latest['text'])[:650].replace('\n',' ')
                reply += '\n\nHere is a short excerpt:\n\n> '+excerpt+('…' if len(latest['text'])>650 else '')
            elif not summary and latest.get('tabs'):
                reply += '\n\n'+'\n'.join('- '+str(t.get('title') or t.get('url',''))[:180] for t in latest['tabs'][:12])
            if latest.get('text_truncated') and not summary: reply += '\n\nThis is part of the loaded page text; I have not read the entire page.'
            cited_actions = {'copy_from_tab','paste_to_tab','chatgpt_prompt','key','inspect_task_page','save_to_disk','read_from_disk','export_data'}
            source_url = latest.get('url','')
            if (source_url and source_url!='about:blank' and latest.get('page_state')!='bot_or_verification_gate' and '/sorry/' not in source_url
                    and source_url not in reply and source_url.rstrip('/') not in reply and not any(a['kind'] in cited_actions for a in r['actions'].values())):
                reply += '\n\n'+display_link(source_url,'Open the source page')
        else: reply = "I couldn't collect useful page text for this request. Please specify a page address."
        previous_reply=r.get('read_anchor',{}).get('delivery',{}).get('last_reply')
        if not file_query and code in ('TAB_NOT_FOUND','TARGET_CHANGED') and previous_reply:
            excerpt=previous_reply[:650] + ('…' if len(previous_reply)>650 else '')
            quoted=re.sub(r'([\\`*_\[\]<>#|])',r'\\\1',excerpt)
            reply+=' The last reply I saw there was:\n\n'+ '\n'.join('> '+line for line in quoted.splitlines())
        reply = readable_receipt(reply)
        return {'receipt_version':VERSION,'task_id':r['id'],'status':state,'executed':bool(observations),
                'requested_satisfied':False,'provider':r.get('provider'),'model':r.get('model'),'artifacts':artifacts,
                'model_used':r.get('model_used',True),'error_code':code or None,'assistant_reply':reply}

    def context(self, chat, query=''):
        terms = set(re.findall(r'[^\W_]{3,}',str(query).casefold())) - {'the','and','you','can','explain','further','this','that','what','why','please','open','click','tap','link','links','result','results','website','websites','serp','summary','tell','see','how','many','are','listed','list','tools','tool','items','item','sections','section','articles','article','products','product','options','option','provide','give','share','show','those','these','page','from','for','with','url','urls','mean','first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'}
        current_focus=None
        pages=[];seen=set();fallback_page=None;serp_page=None;all_artifacts=[];latest_clipboard='';tab_memory=[]
        for row in self.db.execute('SELECT data FROM controller_tasks WHERE chat=? ORDER BY rowid DESC LIMIT 20',(chat,)).fetchall():
            r=json.loads(row[0])
            if current_focus is None and (r['actions'] or r.get('reason')!='An instruction in the sequence could not be resolved.'):
                current_focus=task_focus(r)
            if isinstance(r.get('artifacts'),list):
                for art in r['artifacts']:
                    if art not in all_artifacts:all_artifacts.append(art)
            for action in reversed(list(r['actions'].values())):
                out=action.get('result',{});url=out.get('url')
                if not latest_clipboard and out.get('copied_text'):
                    latest_clipboard=str(out['copied_text'])[:600]
                if not tab_memory and isinstance(out.get('tab_memory'),list) and out['tab_memory']:
                    tab_memory=out['tab_memory'][:10]
                if action['status']!='observed' or not url or url in seen:continue
                safe_url = urlsplit(url)
                if safe_url.hostname in ('google.com','www.google.com') and safe_url.path.startswith('/sorry/'):
                    if len(pages)<2:
                        pages.append({'url':'https://www.google.com/sorry/','title':'Google verification','text':'Google asked for human verification.','page_state':'bot_or_verification_gate','captured_at':r.get('updated_at')})
                    seen.add(url)
                    continue
                seen.add(url);text=str(out.get('text',''));lowered=text.casefold()
                positions=[lowered.find(t) for t in terms if lowered.find(t)>=0]
                at=min(positions) if positions else 0;start=max(0,at-300);excerpt=text[start:start+1800]
                raw_headings=out.get('headings') if isinstance(out.get('headings'),list) else []
                if not raw_headings and text:
                    numbered=re.findall(r'(?:^|\n)\s*(\d{1,2}[.)]\s+[^\n]{3,120})',text)
                    raw_headings=[{'level':'h2','title':h.strip()} for h in numbered[:20]]
                page_entry={'url':url,'title':str(out.get('title',''))[:180],'captured_at':r.get('updated_at'),
                            'text':excerpt,'text_scope':out.get('text_scope','loaded document'),
                            'text_truncated':bool(out.get('text_truncated')) or len(excerpt)<len(text),'offset':start,
                            **({'page_state':out['page_state']} if isinstance(out.get('page_state'),str) and out.get('page_state') else {}),
                            **({'viewport':out['viewport']} if isinstance(out.get('viewport'),dict) else {}),
                            **({'controls':out['controls'][:25]} if isinstance(out.get('controls'),list) and out.get('controls') else {}),
                            **({'headings':raw_headings[:25]} if raw_headings else {}),
                            **({'links':out['links'][:20]} if isinstance(out.get('links'),list) and out.get('links') else {})}
                if serp_page is None and re.search(r'(?:google\.com/search|duckduckgo\.com|bing\.com/search)',url,re.I) and isinstance(out.get('links'),list) and out.get('links'):
                    serp_page=page_entry
                if fallback_page is None and not re.search(r'^https?://(?:www\.)?example\.(?:com|org|net)/?$',url,re.I):
                    fallback_page=page_entry
                title_terms=set(re.findall(r'[^\W_]{3,}',str(out.get('title','')).casefold()))
                if len(terms)>2 and len(positions)<1 and not (terms & title_terms):continue
                if len(pages)<2:
                    pages.append(page_entry)
        if not pages and fallback_page is not None:
            pages.append(fallback_page)
        if serp_page is not None and all(p.get('url')!=serp_page.get('url') for p in pages):
            pages.append(serp_page)
        # The page-evidence window need not bound the lifetime of an unresolved task.
        if current_focus is None:
            for (raw,) in self.db.execute('SELECT data FROM controller_tasks WHERE chat=? ORDER BY rowid DESC LIMIT -1 OFFSET 20',(chat,)):
                record=json.loads(raw)
                if record['actions'] or record.get('reason')!='An instruction in the sequence could not be resolved.':
                    current_focus=task_focus(record)
                    break
        return {'pages':pages,'fresh':False,'last_task':current_focus,'last_search':self.latest_search(chat),'last_composer':self.latest_composer(chat),**({'tab_memory':tab_memory} if tab_memory else {}),**({'clipboard_text':latest_clipboard} if latest_clipboard else {}),**({'artifacts':all_artifacts[:8]} if all_artifacts else {})}

    def status(self, chat, tid=None, file_query=False, retry=False):
        r = self.get(tid,chat) if tid else self.latest(chat)
        receipt = self.receipt(r,file_query)
        receipt['recorded_executed'] = receipt['executed']; receipt['executed'] = False
        if r and retry and r['status']=='blocked':
            receipt['assistant_reply']='The previous instruction did not produce a runnable plan. I have not launched another attempt.'
        elif r and not file_query:
            labels = {'observed':'I finished collecting the available page information.', 'partial':'I collected some page information, but the full request is unfinished.', 'running':'I am still working on your browser request.', 'failed':'The last attempt could not finish.', 'blocked':'I couldn’t resolve the last instruction into steps I could run.', 'cancelled':'The last attempt was stopped.', 'interrupted':'The last attempt was interrupted by a restart.', 'budget_exhausted':'I stopped after reaching the action limit.'}
            receipt['assistant_reply'] = labels.get(r['status'],'The last attempt is unfinished.')+' This is the recorded status; I have not run it again.'
        return receipt

    async def cancel(self, chat):
        cancelled = False
        for row in self.db.execute('SELECT data FROM controller_tasks WHERE chat=?',(chat,)).fetchall():
            r = json.loads(row[0])
            if r['status']=='running':
                cancelled = True
                self.finish(r['id'],chat,'cancelled')
                worker = self.workers.get(r['id'])
                if worker: worker.cancel()
        return {'cancelled':cancelled}
