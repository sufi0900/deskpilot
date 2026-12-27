"""Operation-scoped route advice. Never changes account, tab or replays writes."""
def browser_route(state,tab_id,operation):
    rows=[t for t in state.get('tabs',[]) if t.get('id')==tab_id]
    if len(rows)!=1:raise ValueError('INVALID_TARGET: Refresh observed tabs and choose the exact tab ID.')
    tab=rows[0];cap=tab.get('capabilities',{});action={'read':'read','inspect_forms':'inspect_forms','edit':'patch_form','attach':'artifact_upload'}.get(operation)
    if not action:raise ValueError('INVALID_ARGUMENTS: Unsupported route operation.')
    allowed=cap.get('reading') if operation=='read' else cap.get('interaction')
    usable=state.get('available') and state.get('control') and allowed and action in cap.get('actions',[])
    return {'tab_id':tab_id,'operation':operation,'route':'personal_extension' if usable else None,'available':bool(usable),'adapter_version':cap.get('adapter_version'), 'service_api':{'implemented':False,'connected':False,'required':False},'reason':'Use this exact permitted personal tab; no API connection is required.' if usable else 'Check extension version, connection and website permission. This result does not authorize another account or browser.','fallbacks':[{'route':'playwright','available_for_this_personal_tab':False,'reason':'Implemented separate Playwright adapter; requires its own explicitly selected profile, target and origin permission.'},{'route':'visual_desktop','automatic_fallback':False,'reason':'Independent-browser screenshots and DOM-grounded mouse/keyboard are implemented; personal Windows uses existing UIA controls. Arbitrary personal-browser pixel input is not enabled.'}], 'reconciliation':'After an uncertain write, inspect the current target before changing routes.'}
