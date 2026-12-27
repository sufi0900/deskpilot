"""Bounded inventory discovery, preserving actual Chrome positions and identity."""
def find_tabs(state,query='',window_id=None,position=None,offset=0,limit=12):
    if not isinstance(query,str) or len(query)>200 or type(offset) is not int or offset<0 or type(limit) is not int or not 1<=limit<=12:raise ValueError('INVALID_QUERY: Use a bounded query and page of up to twelve tabs.')
    tabs=state.get('tabs',[])
    if window_id is not None:tabs=[t for t in tabs if t.get('windowId')==window_id]
    windows=sorted({t.get('windowId') for t in tabs if type(t.get('windowId')) is int})
    if isinstance(position,str) and position.isdecimal():position=int(position)
    if position is not None:
        if len(windows)>1:
            focused={t['windowId'] for t in tabs if t.get('windowFocused') is True}
            if len(focused)!=1:raise ValueError('TAB_TARGET_AMBIGUOUS: A tab position needs an exact window; inspect the returned window IDs.')
            tabs=[t for t in tabs if t['windowId']==next(iter(focused))]
        if position=='last':tabs=[t for t in tabs if t.get('index') is not None and t.get('window_tab_count')==t['index']+1]
        elif type(position) is int and position>0:tabs=[t for t in tabs if t.get('index')==position-1]
        else:raise ValueError('INVALID_QUERY: Position is a one-based integer or last.')
    terms=query.casefold().split()
    matches=[t for t in tabs if all(word in (t.get('title','')+' '+t.get('url','')).casefold() for word in terms)]
    matches.sort(key=lambda t:(t.get('windowId',0),t.get('index',0),t['id']))
    chosen=preferred_tab(matches,state.get('recent_preferences',[])) if state.get('resolve_duplicates') and query and position is None and offset==0 and not state.get('inventory_truncated') else None
    return {'resolution_note':'A safe primary destination is already resolved. Use resolved_tab_id; do not ask the owner to choose equivalent/recent matches.' if chosen else 'Clarify only if needs_clarification is true.','resolved_tab_id':chosen['id'] if chosen else None,'needs_clarification':len(matches)>1 and not chosen,'tabs':[chosen] if chosen else matches[offset:offset+limit],'match_count':len(matches),'next_offset':offset+limit if offset+limit<len(matches) else None,'window_ids':windows,'inventory_total':state.get('inventory_total',len(state.get('tabs',[]))),'inventory_truncated':state.get('inventory_truncated',False),'available':state.get('available',False),'note':'Position counts actual Chrome tab positions, including unsupported internal pages. Missing/ambiguous targets are not substituted.'}

def resolve_tab(state,**args):
    result=find_tabs(state,**args)
    if result['inventory_truncated']:raise ValueError('TAB_TARGET_AMBIGUOUS: Browser inventory is incomplete; select a known exact tab instead of inferring uniqueness.')
    if result.get('resolved_tab_id') is not None:return result['tabs'][0]
    if result['match_count']!=1:raise ValueError('TAB_TARGET_AMBIGUOUS: No unique tab matches. Use a title/URL, exact window, or observed tab ID.')
    return result['tabs'][0]

def preferred_tab(tabs,preferences=()):
    """One account scope supplied by the caller; never infer across profiles."""
    if not tabs:return None
    for old in sorted(preferences,key=lambda r:r.get('selected_at',0),reverse=True):
        matches=[t for t in tabs if t['id']==old.get('tab_id') and t.get('windowId')==old.get('window_id') and t.get('url_key')==old.get('url_key') and t.get('url_key')]
        if len(matches)==1:return matches[0]
    keys={t.get('url_key') or t.get('url') for t in tabs}
    if len(keys)==1 and next(iter(keys)):
        return sorted(tabs,key=lambda t:(not t.get('active'),t.get('windowId',0),t.get('index',0),t['id']))[0]
    return tabs[0] if len(tabs)==1 else None
