"""Bounded Windows UI Automation on one COM worker; no coordinate guessing."""
import asyncio
import os
import secrets
import time
from concurrent.futures import ThreadPoolExecutor

class DesktopControl:
    def __init__(self,windows):
        self.windows=windows;self.refs={};self.pool=None;self.closed=False
    async def run(self,tool,target,text=''):
        if os.name!='nt':raise ValueError('Desktop control requires an unlocked Windows desktop.')
        if self.closed:raise ValueError('Desktop worker is closed.')
        if self.pool is None:
            def initialize():
                import pythoncom
                pythoncom.CoInitializeEx(pythoncom.COINIT_MULTITHREADED)
            self.pool=ThreadPoolExecutor(max_workers=1,initializer=initialize)
        return await asyncio.get_running_loop().run_in_executor(self.pool,self._run,tool,target,text)
    def _window(self,target):
        _,rows=self.windows()
        matches=[r for r in rows if target==f"hwnd:{r['handle']}:{r['pid']}"]
        if len(matches)!=1:raise ValueError('Window identity expired. Observe fresh windows.')
        return matches[0]
    @staticmethod
    def _signature(control):
        i=control.element_info
        return (tuple(i.runtime_id or []),i.control_type,i.name,i.automation_id)
    @staticmethod
    def _password(control):
        try:return bool(control.element_info.element.CurrentIsPassword)
        except Exception:return True # Unknown edit security must fail closed.
    def _run(self,tool,target,text):
        from pywinauto import Desktop
        if tool=='desktop.observe':
            row=self._window(target)
            if row['minimized']:raise ValueError('Bring the window forward before observing its controls.')
            root=Desktop(backend='uia').window(handle=row['handle']).wrapper_object()
            self.refs={};entries=[];stamp=time.monotonic()
            for control in root.descendants(depth=4)[:500]:
                try:
                    if not control.is_visible() or not control.is_enabled():continue
                    i=control.element_info
                    if i.control_type not in ('Button','Edit','Hyperlink','TabItem','ListItem','TreeItem','MenuItem','CheckBox','ComboBox','RadioButton'):continue
                    if i.control_type=='Edit' and self._password(control):continue
                    ref='win-'+secrets.token_hex(8)
                    signature=self._signature(control)
                    self.refs[ref]=(control,target,signature,stamp)
                    entries.append({'ref':ref,'name':i.name[:300],'type':i.control_type,'can_fill':i.control_type=='Edit'})
                    if len(entries)>=100:break
                except Exception:continue
            return {'window':row,'controls':entries,'note':'Visible accessible controls only. Refs expire after 30 seconds or an action; this is not screen vision.'}
        item=self.refs.get(target)
        self.refs={} # Single-use even when an action fails.
        if not item:raise ValueError('Unknown or used desktop ref. Observe the window again.')
        control,identity,signature,stamp=item
        if time.monotonic()-stamp>30:raise ValueError('Desktop ref expired. Observe again.')
        row=self._window(identity)
        if not row['foreground'] or row['minimized']:raise ValueError('Target window is not foreground. Bring it forward and observe again.')
        if self._signature(control)!=signature or not control.is_visible() or not control.is_enabled():raise ValueError('Desktop control changed. Observe again.')
        if control.element_info.control_type=='Edit' and self._password(control):raise ValueError('Password controls are excluded.')
        if 'gmail' in row['title'].casefold() and (tool=='desktop.click' or tool=='desktop.key' and text not in ('Tab','Escape','ArrowDown','ArrowUp')):
            raise ValueError('SEND_REVIEW_REQUIRED: Use scoped personal-browser form tools for Gmail. Physical clicks/submission shortcuts are blocked during this editing phase.')
        if tool=='desktop.fill':
            if control.element_info.control_type!='Edit':raise ValueError('Fill requires an observed non-password Edit control.')
            control.set_edit_text(text)
            if control.get_value()!=text:raise ValueError('Windows did not confirm the entered text.')
            return {'verified':True,'window':identity,'control':signature[2],'note':'Edit value verified; no submit action performed.'}
        if tool=='desktop.click':
            control.click_input()
            return {'dispatched':True,'window':identity,'note':'Click dispatched. Observe again to verify the intended outcome.'}
        if tool=='desktop.key':
            keys={'Enter':'{ENTER}','Tab':'{TAB}','Escape':'{ESC}','ArrowDown':'{DOWN}','ArrowUp':'{UP}','Ctrl+A':'^a','Ctrl+C':'^c','Ctrl+V':'^v','Ctrl+T':'^t','Ctrl+L':'^l','F5':'{F5}'}
            if text not in keys:raise ValueError('Unsupported desktop key.')
            control.set_focus()
            if not control.element_info.element.CurrentHasKeyboardFocus:raise ValueError('Target control did not receive keyboard focus.')
            if not self._window(identity)['foreground']:raise ValueError('Foreground changed; no key sent.')
            control.type_keys(keys[text],set_foreground=False)
            return {'dispatched':True,'window':identity,'note':'Key dispatched. Observe again to verify the intended outcome.'}
        raise ValueError('Unsupported desktop action.')
    async def close(self):
        self.refs={}
        if self.pool:
            import pythoncom
            await asyncio.get_running_loop().run_in_executor(self.pool,pythoncom.CoUninitialize)
            self.pool.shutdown(wait=False,cancel_futures=True);self.pool=None
