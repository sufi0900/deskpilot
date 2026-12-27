"""Small per-chat projection of browser search evidence. The action journal remains authoritative."""
import re
from urllib.parse import urlsplit, parse_qs

ENGINES = {'google.com', 'bing.com', 'duckduckgo.com'}


def engine(host):
    return (host or '').removeprefix('www.').removeprefix('html.')


def result_query(address):
    url = urlsplit(address)
    if engine(url.hostname) in ENGINES and url.path in ('/', '/search', '/html', '/html/'):
        return parse_qs(url.query).get('q', [''])[0]
    return ''


def apply_observation(state, out, was_read):
    address = out.get('url', '')
    url = urlsplit(address)
    if engine(url.hostname) != engine(state['host']):
        return 'changed'
    if out.get('submission_status')=='challenge' or out.get('page_state')=='bot_or_verification_gate' or url.path.startswith('/sorry/'):
        return 'challenge'
    if result_query(address) == state['query']:
        return 'results' if out.get('search_results') else 'result_page'
    if was_read and state['stage']=='prepared' and address==state.get('draft_url'):
        return 'prepared'
    return 'changed' if was_read else 'uncertain'


def search_evidence(record):
    """Rebuild one record's search transition, including receipts from earlier releases."""
    state = dict(record.get('bound_search') or {})
    prior = record.get('read_anchor') or {}
    if not state and prior.get('page_ref'):
        ref = prior['page_ref']
        draft = prior.get('search_draft') or {}
        query = draft.get('query') or prior.get('search_query') or ref.get('query')
        if query and engine(ref.get('host')) in ENGINES:
            state = {'query':query,'host':ref['host'],'tab_id':ref['id'],'stage':'prepared' if draft else 'uncertain',
                     'draft_url':draft.get('url'), 'attempted':bool(not draft and prior.get('search_query'))}
    for action in record.get('actions',{}).values():
        kind, args, out = action['kind'], action.get('args',{}), action.get('result',{})
        observed = action['status']=='observed'
        if kind=='key' and args.get('source_task_id') and state:
            state['attempted'] = out.get('key_dispatched',True) is True
            state['stage'] = apply_observation(state,out,False) if observed else 'uncertain'
            if action.get('error_code') in ('FIELD_MISMATCH','TARGET_CHANGED','TAB_NOT_FOUND','SEARCH_FIELD_UNAVAILABLE'):
                state.update(stage='changed',attempted=False)
        elif kind=='inspect_task_page' and state and not args.get('check_outcome'):
            if observed:
                state['stage']=apply_observation(state,out,True)
            elif action.get('error_code') in ('TARGET_CHANGED','TAB_NOT_FOUND'):
                state['stage']='changed'
        elif observed and kind in ('paste_to_tab','open'):
            address = out.get('destination_url') or out.get('url','')
            host = urlsplit(address).hostname
            tab = out.get('target_tab_id') or out.get('tab_id')
            if engine(host) not in ENGINES or not tab:
                continue
            if kind=='paste_to_tab':
                if out.get('verified') is not True or 'search' not in str(args.get('target','search box')).lower():
                    continue
                query = re.sub(r'[\r\n\t]+',' ',str(out.get('pasted_text',''))).strip()
                attempted = args.get('submit_key')=='Enter'
            else:
                query = result_query(args.get('url',''))
                attempted = True
            if not 0<len(query)<=4000:
                continue
            state={'host':host,'tab_id':tab,'query':query,'attempted':attempted,'stage':'prepared'}
            if attempted:
                state['stage']=apply_observation(state,out,False)
            else:
                state['draft_url']=address
    if not state:
        return None
    if state['stage']!='prepared':
        state.pop('draft_url',None)
    return {**state,'task_id':record['id']}
