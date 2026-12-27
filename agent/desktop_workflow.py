"""Resolve, observe and verify an authorized native edit within one input lane."""
from .execution_contract import execution_outcome

async def fill_window(tools,window_hint,field_hint,text):
    async with tools.input_lock:
        _,rows=tools.windows()
        hint=window_hint.strip().casefold()
        exact=[r for r in rows if window_hint==f"hwnd:{r['handle']}:{r['pid']}" or r['title'].casefold()==hint]
        matches=exact or [r for r in rows if hint and hint in r['title'].casefold()]
        if not matches:raise ValueError('WINDOW_NOT_FOUND: The requested window is not open.')
        if len(matches)!=1:raise ValueError('WINDOW_AMBIGUOUS: More than one window matches; choose its exact identity.')
        row=matches[0];identity=f"hwnd:{row['handle']}:{row['pid']}"
        await tools.window_action('window.activate',identity)
        observed=await tools.desktop.run('desktop.observe',identity)
        controls=[c for c in observed['controls'] if c.get('can_fill')]
        if field_hint:controls=[c for c in controls if c['name'].casefold()==field_hint.strip().casefold()]
        if len(controls)!=1:raise ValueError('CONTROL_AMBIGUOUS: Choose an exact editable control from the current window.')
        result=await tools.desktop.run('desktop.fill',controls[0]['ref'],text)
        contract=execution_outcome(result,evidence={'window':identity,'control':result.get('control'),'verified':result.get('verified') is True})
        return {**result,**contract,'message':'Done—the text is updated in the selected window.' if contract['requested_satisfied'] else 'The text change could not be verified. Inspect the window before retrying.'}
