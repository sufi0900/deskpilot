import asyncio, ctypes, ipaddress, os, socket, json, time, subprocess
from pathlib import Path
from urllib.parse import urlparse
from ctypes import wintypes as w

def normalise_public_url(url):
    """Accept website names/domains; retain public destination validation."""
    import re
    url=url.strip()
    if url.casefold()=='chatgpt':url='https://chatgpt.com'
    elif '://' not in url and re.fullmatch(r'[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:/[^\s]*)?',url):url='https://'+url
    return url

_VERIFIED_PUBLIC_HOSTS = {}

async def public_url(url,allow_chatgpt=False):
    url=normalise_public_url(url)
    p=urlparse(url)
    if p.scheme not in ('https','http') or not p.hostname or p.username or p.password or p.port not in (None,80,443):
        raise ValueError('Use a public HTTP(S) website without credentials or custom ports.')
    host=p.hostname.lower().rstrip('.')
    if not allow_chatgpt and (host in ('chatgpt.com','chat.openai.com') or host.endswith('.chatgpt.com')):
        raise ValueError('ChatGPT website automation is not included in Phase 1. Use an authorised API integration later.')
    if _VERIFIED_PUBLIC_HOSTS.get(host) is True:
        return url
    addresses=await asyncio.to_thread(socket.getaddrinfo,host,p.port or (443 if p.scheme=='https' else 80),0,socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(x[4][0]).is_global for x in addresses):
        raise ValueError('Local and private-network browser destinations are not enabled in this phase.')
    _VERIFIED_PUBLIC_HOSTS[host]=True
    return url

class Tools:
    def __init__(self,root):
        from .artifacts import Artifacts
        self.artifacts=Artifacts(root)
        self.root=Path(root); self.workspace=self.root/'Workspace';self.workspace.mkdir(parents=True,exist_ok=True)
        self.input_lock=asyncio.Lock();self.browser=None;self.driver=None;self.page=None
        from .browser_control import BrowserControl
        self.control=BrowserControl(root)
        from .chrome_control import ChromeControl
        self.chrome=ChromeControl(root,self.browser_tabs)
        from .desktop_control import DesktopControl
        self.desktop=DesktopControl(self.windows)
        from .file_operations import FileOperations
        from .locations import known_locations
        self.files=FileOperations(root,[self.workspace,*[v for k,v in known_locations().items() if k in ('downloads','documents','pictures','videos','music','desktop','screenshots')]])
        from .chrome_relocation import ChromeRelocation
        self.relocation=ChromeRelocation()
    def path(self,target):
        raw=target.replace('\\','/')
        if not raw or raw.startswith('/') or ':' in raw or any(x in ('..','') for x in raw.split('/')):
            raise ValueError('Use a relative path within the agent workspace, for example Projects/notes.txt.')
        p=self.workspace
        if p.is_symlink() or (hasattr(p,'is_junction') and p.is_junction()):raise ValueError('Workspace must not be a link.')
        for part in raw.split('/'):
            if part in ('.',) or part.rstrip(' .')!=part or any(c in part for c in '<>"|?*'):
                raise ValueError('Invalid Windows filename.')
            if part.split('.')[0].upper() in {'CON','PRN','AUX','NUL',*(f'COM{i}' for i in range(1,10)),*(f'LPT{i}' for i in range(1,10))}:
                raise ValueError('Reserved Windows filename.')
            p=p/part
            if p.is_symlink() or (hasattr(p,'is_junction') and p.is_junction()):raise ValueError('Links are not allowed.')
        resolved=p.resolve()
        if not resolved.is_relative_to(self.workspace.resolve()):raise ValueError('Path escapes workspace.')
        return resolved
    def inventory(self,folder=''):
        base=self.path(folder) if folder else self.workspace
        if not base.is_dir():return {'folder':folder,'entries':[],'missing':True}
        entries=[]
        for child in sorted(base.iterdir(),key=lambda p:p.name.casefold()):
            entries.append({'name':child.name,'type':'link' if child.is_symlink() or child.is_junction() else 'folder' if child.is_dir() else 'file'})
            if len(entries)>=150:break
        return {'folder':folder,'entries':entries,'truncated':len(entries)>=150}
    def preflight(self,plan):
        planned={}
        for step in plan.steps:
            if step.tool=='pc.rename_media':
                p,new=self.prepare_media_rename(step.target,step.text)
                key=str(new).casefold()
                if key in planned:raise ValueError('Two renames have the same destination.')
                planned[key]='rename'
                continue
            if not step.tool.startswith(('file.','folder.')):continue
            p=self.path(step.target);key=str(p).casefold()
            # Windows names are case insensitive, even when tests run on Linux.
            current=self.workspace
            for part in p.relative_to(self.workspace).parts:
                if current.is_dir():
                    match=next((x for x in current.iterdir() if x.name.casefold()==part.casefold()),None)
                    current=match if match else current/part
                else:current=current/part
            if step.tool in ('folder.create','file.write'):
                if current.exists() or key in planned:raise ValueError('Creation conflict: '+step.target+' already exists or is created twice. Choose a new name; existing items will not be overwritten.')
                if step.tool=='file.write' and not p.parent.is_dir() and planned.get(str(p.parent).casefold())!='folder.create':
                    raise ValueError('Missing parent folder for '+step.target+'. Create it earlier in the plan.')
                planned[key]=step.tool
            elif not p.is_file() and planned.get(key)!='file.write':raise ValueError('File does not exist: '+step.target)
    def windows(self):
        if os.name!='nt':raise ValueError('Window tools require an unlocked Windows desktop.')
        u=ctypes.WinDLL('user32',use_last_error=True)
        cb=ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
        u.EnumWindows.argtypes=[cb,w.LPARAM];u.IsWindowVisible.argtypes=[w.HWND]
        u.GetWindowTextLengthW.argtypes=[w.HWND];u.GetWindowTextW.argtypes=[w.HWND,w.LPWSTR,ctypes.c_int]
        u.GetWindowThreadProcessId.argtypes=[w.HWND,ctypes.POINTER(w.DWORD)]
        u.GetForegroundWindow.restype=w.HWND
        foreground=u.GetForegroundWindow()
        u.IsZoomed.argtypes=[w.HWND];u.IsZoomed.restype=w.BOOL
        u.IsIconic.argtypes=[w.HWND];u.ShowWindow.argtypes=[w.HWND,ctypes.c_int]
        u.SetForegroundWindow.argtypes=[w.HWND];u.SetForegroundWindow.restype=w.BOOL
        u.GetClassNameW.argtypes=[w.HWND,w.LPWSTR,ctypes.c_int]
        rows=[]
        def visit(hwnd,_):
            n=u.GetWindowTextLengthW(hwnd)
            if n and u.IsWindowVisible(hwnd):
                title=ctypes.create_unicode_buffer(n+1);u.GetWindowTextW(hwnd,title,n+1)
                pid=w.DWORD();u.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
                cls=ctypes.create_unicode_buffer(256);u.GetClassNameW(hwnd,cls,256)
                rows.append({'class_name':cls.value,'handle':int(hwnd),'pid':pid.value,'title':title.value,'maximized':bool(u.IsZoomed(hwnd)),'minimized':bool(u.IsIconic(hwnd)),'foreground':hwnd==foreground})
            return True
        if not u.EnumWindows(cb(visit),0):raise ValueError('Windows enumeration failed.')
        return u,rows[:100]
    def pc_folder(self,target):
        if os.name!='nt':raise ValueError('PC folder navigation requires Windows.')
        p=Path(target)
        if target.startswith(('\\\\','//')) or not p.is_absolute():raise ValueError('Use an exact absolute local Windows folder path.')
        if any(x.is_symlink() or x.is_junction() for x in [p,*p.parents]):raise ValueError('Folder links are not enabled.')
        if not p.is_dir():raise ValueError('The exact PC folder does not exist.')
        return p
    def browser_tabs(self):
        from .browser_registry import BrowserRegistry
        state=BrowserRegistry(self.root).state()
        if state is not None:return state
        try:
            data=json.loads((self.root/'browser-tabs.json').read_text(encoding='utf-8'))
            age=time.time()-data['updated']
            if age<0 or age>75:return {'available':False,'tabs':[],'note':'Chrome observation is stale. Enable sharing in the Voice Agent Tabs extension.'}
            return {'available':True,'browser_session_id':data.get('browser_session_id'),'control':bool(data.get('control',False)),'age_seconds':round(age,1),'inventory_total':data.get('inventory_total',len(data['tabs'])),'inventory_truncated':data.get('inventory_truncated',False),'tabs':data['tabs'],'note':'Tab identities and per-origin capability packets; no page content or typing observed. Actual permission is checked again at execution.'}
        except (OSError,ValueError,KeyError,TypeError):return {'available':False,'tabs':[],'note':'Install the optional Voice Agent Tabs extension and enable sharing.'}
    async def window_action(self,tool,target):
        u,rows=self.windows()
        # Fresh enumeration rejects stale/reused identities. Exact title fallback remains compatible.
        if target.startswith('hwnd:'):
            parts=target.split(':')
            if len(parts)!=3 or not all(x.isdecimal() for x in parts[1:]):raise ValueError('Use hwnd:HANDLE:PID from fresh observations.')
            matches=[x for x in rows if x['handle']==int(parts[1]) and x['pid']==int(parts[2])]
        else:matches=[x for x in rows if x['title']==target]
        if len(matches)!=1:raise ValueError('Window is missing or ambiguous. Refresh windows and select hwnd:HANDLE:PID.')
        item=matches[0];handle=item['handle']
        if tool=='window.minimize':u.ShowWindow(handle,6)
        elif tool=='window.maximize':u.ShowWindow(handle,3)
        elif tool=='window.restore':u.ShowWindow(handle,9)
        else:
            if item['minimized']:u.ShowWindow(handle,9)
            u.SetForegroundWindow(handle)
        await asyncio.sleep(.15)
        _,fresh=self.windows()
        result=next((x for x in fresh if x['handle']==handle and x['pid']==item['pid']),None)
        verified=bool(result and (result['minimized'] if tool=='window.minimize' else result.get('maximized',False) if tool=='window.maximize' else result['foreground'] if tool=='window.activate' else not result['minimized']))
        if not verified:raise ValueError('Windows did not confirm this action. Focus changes can be blocked; unlock the desktop and retry.')
        return {'verified':True,'window':result}
    async def close_explorers(self, target=None):
        u,rows=self.windows()
        if target is None:
            targets=[r for r in rows if r.get('class_name')=='CabinetWClass']
        else:
            parts=target.split(':')
            if len(parts)!=3 or parts[0]!='hwnd' or not all(x.isdecimal() for x in parts[1:]):raise ValueError('Select hwnd:HANDLE:PID from fresh windows.list.')
            targets=[r for r in rows if r['handle']==int(parts[1]) and r['pid']==int(parts[2])]
            if len(targets)!=1:raise ValueError('Window is missing. Refresh windows.list before closing.')
        u.PostMessageW.argtypes=[w.HWND,w.UINT,w.WPARAM,w.LPARAM];u.PostMessageW.restype=w.BOOL
        sent=[];failed=[];skipped=[]
        for item in targets:
            _,fresh=self.windows()
            if not any(r['handle']==item['handle'] and r['pid']==item['pid'] and r.get('class_name')==item.get('class_name') for r in fresh):skipped.append(item['handle']);continue
            if u.PostMessageW(item['handle'],0x0010,0,0):sent.append(item)
            else:failed.append(item['handle'])
        remaining=sent
        for _ in range(10):
            await asyncio.sleep(.1);_,fresh=self.windows()
            remaining=[r for r in sent if any(x['handle']==r['handle'] and x['pid']==r['pid'] for x in fresh)]
            if not remaining:break
        return {'requested':len(targets),'closed':len(sent)-len(remaining),'remaining':[r['handle'] for r in remaining],'failed':failed,'skipped_changed':skipped,'verified':not remaining and not failed and not skipped,'note':'Graceful window close; no process was killed. Remaining windows may need a dialog handled manually.'}
    def local_media(self,target,image_only=False):
        p=Path(target);self.pc_folder(str(p.parent))
        allowed=('.png','.jpg','.jpeg','.webp') if image_only else ('.mp4','.webm','.mkv','.avi','.mov','.mp3','.wav','.png','.jpg','.jpeg','.webp')
        if p.is_symlink() or p.is_junction() or not p.is_file() or p.suffix.lower() not in allowed:raise ValueError('Choose an exact existing local media file. Links and programs are excluded.')
        return p
    async def start_browser(self):
        if self.browser:return
        from playwright.async_api import async_playwright
        self.driver=await async_playwright().start()
        try:
            self.browser=await self.driver.chromium.launch_persistent_context(str(self.root/'BrowserProfile'),channel='chrome',headless=True)
            async def guard(route):
                try:await public_url(route.request.url);await route.continue_()
                except Exception:await route.abort()
            await self.browser.route('**/*',guard)
            self.page=self.browser.pages[0] if self.browser.pages else await self.browser.new_page()
        except BaseException:
            await self.driver.stop();self.driver=None;raise
    async def close(self):
        await self.desktop.close()
        await self.control.close()
        if self.browser:await self.browser.close()
        if self.driver:await self.driver.stop()
        self.browser=self.driver=self.page=None
    def prepare_media_rename(self,target,name):
        p=self.local_media(target)
        if not name or '/' in name or '\\' in name:raise ValueError('New name must be one filename.')
        if not Path(name).suffix:name+=p.suffix
        self.path(name)
        new=p.with_name(name)
        if new.suffix.lower()!=p.suffix.lower():raise ValueError('Keep the original media extension.')
        if any(x.name.casefold()==name.casefold() for x in p.parent.iterdir()):raise ValueError('Rename conflict: destination already exists. No overwrite is allowed.')
        return p,new
    async def run(self,step):
        if step.tool.startswith(('desktop.','window.')):
            async with self.input_lock:return await self._run(step)
        return await self._run(step)
    async def _run(self,step):
        tool=step.tool
        if tool=='pc.open_settings':
            from .settings_control import open_settings
            return await open_settings(step.target,self.windows)
        if tool=='pc.files.execute':return await self.files.execute(step.target)
        if tool=='pc.chrome_relocate':return await self.relocation.execute()
        if tool.startswith("desktop."):return await self.desktop.run(tool,step.target,step.text)
        if tool=='image.inspect':
            p=self.local_media(step.target,image_only=True)
            if p.stat().st_size>8*1024*1024:raise ValueError('Image inspection limit is 8 MiB.')
            return {'image_path':str(p),'size_bytes':p.stat().st_size,'note':'Validated image for visual inspection. Metadata alone is not image analysis.'}
        if tool=='pc.rename_media':
            p,new=self.prepare_media_rename(step.target,step.text)
            # Windows os.rename refuses an existing destination, including a racing creation.
            p.rename(new)
            if p.exists() or not new.is_file():raise ValueError('Rename verification failed. Inspect the directory before retrying.')
            return {'verified':True,'old_path':str(p),'new_path':str(new)}
        if tool=='audio.volume':
            from .volume import change_volume
            return await asyncio.to_thread(change_volume,step.target)
        if tool=='pc.open_media':
            p=Path(step.target);self.pc_folder(str(p.parent))
            if p.is_symlink() or p.is_junction() or not p.is_file() or p.suffix.lower() not in ('.mp4','.webm','.mkv','.avi','.mov','.mp3','.wav','.png','.jpg','.jpeg'):raise ValueError('Choose an exact existing local video, audio or image file. Programs and links are excluded.')
            os.startfile(str(p))
            return {'launched':True,'path':str(p),'note':'Default media app launch requested; playback is not verified.'}
        if tool=='pc.storage':
            if os.name!='nt':raise ValueError('Storage inspection requires Windows.')
            import shutil
            rows=[]
            for letter in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ':
                drive=letter+':\\'
                if Path(drive).exists():
                    try:
                        usage=shutil.disk_usage(drive);rows.append({'drive':drive,'total_bytes':usage.total,'free_bytes':usage.free,'used_bytes':usage.used})
                    except OSError:pass
            return {'drives':rows,'note':'Capacity only, not a recursive folder-size scan or proof that any file is safe to delete.'}
        if tool=='pc.locations':
            from .locations import known_locations
            return {'locations':known_locations()}
        if tool=='pc.open_known':
            from .locations import known_locations
            locations=known_locations()
            if step.target not in locations:raise ValueError('This known folder is unavailable. Read pc.locations first.')
            from .contracts import Step
            return await self.run(Step(tool='pc.open_folder',target=locations[step.target]))
        if tool=='window.close':return await self.close_explorers(step.target)
        if tool=='window.close_explorers':
            if step.target not in ('','all'):raise ValueError('Explorer closing accepts all only.')
            return await self.close_explorers()
        if tool=='chrome.edit':
            import json
            spec=json.loads(step.text)
            return await self.chrome.edit_editor(step.target,spec.get('snapshot',''),spec.get('text'),spec.get('mode','replace'))
        if tool in ('chrome.act','chrome.compose','chrome.draft','chrome.observe','chrome.click','chrome.fill'):return await self.chrome.run(tool.split('.')[1],step.target,step.text)
        if tool=='chrome.reload':return await self.chrome.run('reload',step.target)
        if tool=='chrome.read':return await self.chrome.read_page(step.target,step.text)
        if tool=='chrome.select':return await self.chrome.run('select',step.target)
        if tool=='chrome.open':return await self.chrome.run('open',step.target)
        if tool=='assistant.start':
            if step.target not in ('background','visible'):raise ValueError('Choose background or visible mode. Stop before changing mode.')
            return await self.control.start(visible=step.target=='visible')
        if tool=='assistant.open':return await self.control.open(step.target)
        if tool=='assistant.tabs':return await self.control.list_tabs()
        if tool=='assistant.select':return await self.control.select(step.target)
        if tool=='sql.status':
            status=self.sql.status();pending=status.get('pending')
            return {'configured':status['configured'],'project':status['project'],'review':{k:pending[k] for k in ('id','file','sha256','status')} if pending else None}
        if tool=='task.checkpoint':
            import secrets
            record={'id':secrets.token_hex(12),'task':step.target,'checklist':step.text[:12000],'at':time.time()}
            with (self.root/'BrowserCheckpoints.jsonl').open('a',encoding='utf-8') as f:f.write(json.dumps(record)+'\n')
            return {'checkpoint_id':record['id'],'saved':True,'note':'Checklist saved locally; completed actions are not replayed automatically.'}
        if tool=='artifact.inspect':
            import hashlib,struct
            p=self.path(step.target)
            if not p.is_file() or p.stat().st_size>50*1024*1024:raise ValueError('Choose a workspace file up to 50 MiB.')
            data=p.read_bytes();result={'file':step.target,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
            if data.startswith(b'\x89PNG\r\n\x1a\n') and len(data)>=24:result.update(format='PNG',width=struct.unpack('>I',data[16:20])[0],height=struct.unpack('>I',data[20:24])[0],note='Header dimensions only; visual clipping/readability not verified.')
            else:result['note']='File metadata only. PDF page count, image contents and clipping have not been verified.'
            return result
        if tool=='sql.prepare':return self.sql.prepare(step.target)
        if tool=='assistant.reload':
            await self.control.page().reload(wait_until='domcontentloaded');return await self.control.observe()
        if tool=='assistant.check_text':
            observed=await self.control.observe();return {'verified':step.text in observed['text'],'expected':step.text,'observations':observed}
        if tool in ('assistant.upload','assistant.download','assistant.check','assistant.select_option'):
            file=self.path(step.text) if tool=='assistant.upload' else None
            if file and (not file.is_file() or file.stat().st_size>50*1024*1024):raise ValueError('Uploads require an existing workspace file up to 50 MiB.')
            if tool=='assistant.download':
                folder=self.path('BrowserDownloads');folder.mkdir(exist_ok=True);file=folder
            return await self.control.act(tool.split('.')[1],step.target,str(file) if file else step.text)
        if tool=='assistant.observe':return await self.control.observe()
        if tool in ('assistant.fill','assistant.click','assistant.key'):return await self.control.act(tool.split('.')[1],step.target,step.text)
        if tool=='folder.create':
            p=self.path(step.target);p.mkdir(parents=True,exist_ok=False)
            return {'verified':p.is_dir(),'path':str(p)}
        if tool=='file.write':
            p=self.path(step.target)
            if not p.parent.is_dir():raise ValueError('Create the parent folder first.')
            with p.open('x',encoding='utf-8') as f:f.write(step.text)
            return {'verified':p.read_text(encoding='utf-8')==step.text,'path':str(p)}
        if tool=='file.read':
            p=self.path(step.target)
            if not p.is_file() or p.stat().st_size>65536:raise ValueError('Read supports UTF-8 files up to 64 KiB.')
            text=p.read_text(encoding='utf-8')
            import hashlib
            result={'path':str(p),'text':text,'sha256':hashlib.sha256(text.encode('utf-8')).hexdigest()}
            # A nonempty text argument explicitly requests exact content verification.
            if step.text:
                result.update(verified=text==step.text,verification='exact_utf8_text',expected_sha256=hashlib.sha256(step.text.encode('utf-8')).hexdigest())
                if not result['verified']:result['error']='Requested file contents did not match the saved file.'
            return result
        if tool=='pc.inspect':
            if os.name!='nt':raise ValueError('PC inspection requires Windows.')
            if step.target.startswith(('\\\\','//')):raise ValueError('Network shares are not included in PC inspection.')
            p=Path(step.target)
            if not p.is_absolute():raise ValueError('PC inspection requires an exact absolute Windows path.')
            for node in [p,*p.parents]:
                if node.is_symlink() or node.is_junction():raise ValueError('Inspection of links is not enabled.')
            if not p.exists():raise ValueError('That exact PC path does not exist.')
            stat=p.stat()
            result={'path':str(p),'type':'folder' if p.is_dir() else 'file','size_bytes':stat.st_size,'modified':stat.st_mtime,'note':'Metadata only. This does not establish that deletion is safe.'}
            if p.is_dir():
                import itertools
                entries=list(itertools.islice(p.iterdir(),151))
                result['entries']=[{'name':x.name,'type':'folder' if x.is_dir() else 'file'} for x in entries[:150]]
                result['truncated']=len(entries)>150
            return result
        if tool=='windows.list':return {'windows':self.windows()[1]}
        if tool in ('window.minimize','window.restore','window.activate','window.maximize'):
            return await self.window_action(tool,step.target)
        if tool=='pc.open_folder':
            p=self.pc_folder(step.target)
            subprocess.Popen([str(Path(os.environ['WINDIR'])/'explorer.exe'),str(p)])
            return {'launched':True,'path':str(p),'note':'Explorer launch requested. Folder display is not verified.'}
        if tool=='app.open':
            if os.name!='nt':raise ValueError('App launch requires Windows.')
            apps={'notepad':Path(os.environ['WINDIR'])/'System32/notepad.exe','calculator':Path(os.environ['WINDIR'])/'System32/calc.exe','explorer':Path(os.environ['WINDIR'])/'explorer.exe'}
            key=step.target.lower().strip()
            if key not in apps:raise ValueError('Supported app names: notepad, calculator, explorer.')
            subprocess.Popen([str(apps[key])])
            return {'launched':True,'app':key,'note':'Process launch requested; app display is not verified.'}
        if tool=='browser.tabs':return self.browser_tabs()
        if tool=='browser.open_visible':
            url=await public_url(step.target,allow_chatgpt=True)
            import webbrowser
            launched=await asyncio.to_thread(webbrowser.open,url,new=2)
            if not launched:raise ValueError('Windows could not launch the default browser.')
            return {'launched':True,'url':url,'note':'Requested a visible tab in the default PC browser. Page load is not verified; no page contents or login are accessed.'}
        if tool=='browser.open':
            url=await public_url(step.target);await self.start_browser()
            response=await self.page.goto(url,wait_until='domcontentloaded',timeout=30000)
            await public_url(self.page.url)
            if response and response.status>=400:raise ValueError(f'Website returned HTTP {response.status}.')
            return {'verified':True,'url':self.page.url,'title':await self.page.title(),'note':'Navigation URL read back after DOM load in the separate agent browser; not verification of any form or remote save.'}
        if tool=='browser.read':
            if not self.page:raise ValueError('Open a public website first.')
            await public_url(self.page.url)
            return {'url':self.page.url,'text':(await self.page.locator('body').inner_text(timeout=15000))[:16000]}
        raise ValueError('Unsupported tool.')
