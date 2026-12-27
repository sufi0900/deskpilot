import asyncio,json,secrets,time,os,tempfile
from pathlib import Path

def atomic_write(path,data):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(dir=path.parent,suffix='.tmp')
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as f:json.dump(data,f)
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)

class ChromeControl:
    supports_discovery_packet=True
    def __init__(self,root,tabs):self.root=Path(root);self.tabs=tabs;self.lock=asyncio.Lock();self.refs={};self.editors={};self.forms={}
    def check_connection(self,state=None):
        state=state if state is not None else self.tabs()
        identity=(state.get('connection_id'),state.get('browser_session_id'))
        if getattr(self,'connection_identity',identity)!=identity:self.refs.clear();self.editors.clear();self.forms.clear()
        self.connection_identity=identity
    async def run(self,kind,target,text="",*,bound=None):

        async with self.lock:
            if bound:
                from .browser_registry import BrowserRegistry
                profile,expected=bound
                state=next((p for p in BrowserRegistry(self.root).connections() if p['available'] and p['connection_id']==profile['connection_id'] and p['browser_session_id']==profile['browser_session_id']),{})
                if not any(t['id']==expected['id'] and t['windowId']==expected['windowId'] and t.get('url_key')==expected.get('url_key') and t['url']==expected['url'] for t in state.get('tabs',[])):
                    raise ValueError('Tab changed during lookup. Inspect it again.')
            else:
                state=self.tabs();self.check_connection(state)
            if not state.get('available'):raise ValueError('BROWSER_DISCONNECTED: The selected extension connection is unavailable.')
            if not state.get('control') and kind not in ('read','observe','draft','forms','form_read','ready','discover'):raise ValueError('INVALID_TARGET: Select the intended browser profile first.' if state.get('requires_browser_selection') else 'BROWSER_CONTROL_REQUIRED: Enable tab control in the selected extension.')
            folder=self.root
            if state.get('connection_id'):
                from .browser_registry import valid_id
                if not valid_id(state['connection_id']):raise ValueError('INVALID_TARGET: Invalid browser connection.')
                folder=self.root/'browser-connections'/state['connection_id']
            command={'connection_id':state.get('connection_id'),'browser_session_id':state.get('browser_session_id'),'id':secrets.token_hex(12),'kind':kind,'expires':time.time()+20}
            if kind=='discover':command['text']=text
            elif kind in ('click','fill'):
                observed=self.refs.pop(target,None)
                if not observed or time.time()-observed['at']>30:raise ValueError('Control expired. Use chrome.observe on a fresh tab ID.')
                command.update(tab=observed['tab'],ref=target,text=text)
                self.refs={k:v for k,v in self.refs.items() if v['tab']['id']!=observed['tab']['id']}
            elif kind in ('capture','select','read','observe','compose','draft','act','reload','close','forms','form_read','form_patch','form_upload','form_click','form_create','form_close','ready','interaction_permission'):
                matches=[x for x in state['tabs'] if str(x['id'])==target]
                if len(matches)!=1:raise ValueError('Select a fresh personal Chrome tab ID, not a window title.')
                command['tab']=matches[0]
                if kind in ('forms','form_read','form_patch','form_upload','form_click','form_create','form_close','ready'):
                    cap=matches[0].get('capabilities',{})
                    if not cap.get('adapter_version') or 'inspect_forms' not in cap.get('actions',[]) and cap.get('interaction'):
                        raise ValueError('ADAPTER_UPDATE_REQUIRED: Reload PC Voice Agent Tabs at chrome://extensions; then refresh its connection. The connected extension does not advertise scoped forms.')
                    if kind in ('forms','form_read','ready') and not cap.get('reading',cap.get('interaction',False)):raise ValueError('HOST_PERMISSION_REQUIRED: Chrome site access is required for reading.')
                    if kind not in ('forms','form_read','ready') and not cap.get('interaction'):
                        raise ValueError('PERMISSION_REQUIRED: Enable interaction for this website in the extension popup. API setup is not required.')
                if kind in ('select','compose','draft','act','reload','read','forms','form_read','form_patch','form_upload','form_click','form_create','form_close','ready','interaction_permission'):command['text']=text
            elif kind=='open':
                from .tools import public_url
                command['url']=await public_url(target,allow_chatgpt=True)
                # Use the observed selected tab's Chrome window only when unambiguous.
                spec=json.loads(text) if text else {}
                if spec.get('window_id') is not None:
                    if not any(x['windowId']==spec['window_id'] for x in state['tabs']):raise ValueError('INVALID_TARGET: Choose an observed Chrome window ID.')
                    command['windowId']=spec['window_id']
                active=[x for x in state['tabs'] if x['active']]
                if 'windowId' not in command:
                    if len(active)==1:command['windowId']=active[0]['windowId']
                    elif len({x['windowId'] for x in state['tabs']})>1:raise ValueError('TAB_TARGET_AMBIGUOUS: Choose the exact observed window for the new tab.')
            else:raise ValueError('Unknown Chrome command.')
            if len(json.dumps(command).encode())>900000:raise ValueError('FORM_LIMIT: This command exceeds the native bridge size limit. No action dispatched.')
            path=folder/'chrome-command.json';atomic_write(path,command)
            try:
                while time.time()<command['expires']:
                    try:
                        result=json.loads((folder/'chrome-result.json').read_text())
                        if result.get('id')==command['id']:
                            if not result.get('ok'):
                                message=result.get('error','Chrome action failed')
                                if 'Unknown navigation command' in message:message='ADAPTER_UPDATE_REQUIRED: The connected extension rejected this command. Reload the updated extension and refresh its connection.'
                                raise ValueError(message)
                            if kind=='observe':
                                self.refs={k:v for k,v in self.refs.items() if time.time()-v['at']<30 and v['tab']['id']!=command['tab']['id']}
                                for row in result.get('content',{}).get('controls',[]):self.refs[row['ref']]={'tab':command['tab'],'at':time.time()}
                            if kind in ('reload','act','click'):return {**result,'status':'dispatched','next_step':'Action dispatched once. Use wait_browser_result with the expected page text; do not click again while results load.'}
                            if kind in ('read','observe','click','fill','compose','draft','act','reload','close','forms','form_read','form_patch','form_upload','form_click','form_create','form_close','ready','interaction_permission'):return result
                            return {**result,'note':'Chrome confirmed tab creation/selection. This does not verify page load, message delivery or upload.'}
                    except (OSError,json.JSONDecodeError):pass
                    await asyncio.sleep(.15)
                raise ValueError('Chrome command timed out. Reload the extension and enable tab control.')
            finally:
                try:
                    if json.loads(path.read_text()).get('id')==command['id']:path.unlink()
                except (OSError,ValueError):pass

    async def read_page(self,target,text=''):
        from .browser_wait import wait_for_observation
        result=await wait_for_observation(lambda:self.run('read',target,text),timeout_seconds=20)
        if result.get('condition_met'):return result
        raise ValueError('RESULT_WAIT_TIMEOUT: Page text did not become readable within 20 seconds. No action was replayed.')

    async def read_editor(self,tab_id,label):
        if not isinstance(label,str) or not label.strip():raise ValueError('INVALID_TARGET: Exact editor label required.')
        result=await self.run('draft',str(tab_id),json.dumps({'label':label}))
        content=result.get('content',{})
        if not isinstance(content.get('draft'),str):raise ValueError('NO_SCRIPT_RESULT: Draft reader returned no editor text. Reload extension 0.14.1.')
        snapshot=secrets.token_hex(12);self.editors={k:v for k,v in self.editors.items() if time.time()-v['at']<600}
        tab=next((t for t in self.tabs().get('tabs',[]) if str(t['id'])==str(tab_id)),{})
        self.editors[snapshot]={'tab':str(tab_id),'label':label,'text':content['draft'],'url':tab.get('url'),'at':time.time()}
        result['editor_snapshot']=snapshot
        return result
    async def edit_editor(self,tab_id,snapshot,text,mode='replace',validate_url=False):
        if not isinstance(snapshot,str):raise ValueError('STALE_EDITOR: Read this editor again.')
        self.check_connection()
        old=self.editors.pop(snapshot,None)
        if not old or old['tab']!=str(tab_id) or time.time()-old['at']>600:raise ValueError('STALE_EDITOR: Read this editor again before editing.')
        current=next((t for t in self.tabs().get('tabs',[]) if str(t['id'])==str(tab_id)),{})
        if old.get('url') and current.get('url')!=old['url']:raise ValueError('STALE_EDITOR: Tab navigated. Read this editor again.')
        if not isinstance(text,str) or len(text)>16000 or mode not in ('replace','append'):raise ValueError('INVALID_TARGET: Invalid text or edit mode.')
        value=old['text']+text if mode=='append' else text
        if len(value)>16000:raise ValueError('INVALID_TARGET: Editor limit is 16000 characters.')
        result=await self.run('compose',str(tab_id),json.dumps({'label':old['label'],'text':value,'expected':old['text'],**({'validate_url':True} if validate_url else {})}))
        return result

    async def inspect_forms(self,tab_id):
        for attempt in range(2):
            packet=await self.run('forms',str(tab_id),'{}')
            frames=packet.get('content',{}).get('frames',[])
            errors=[f.get('error') for f in frames if f.get('error')]
            if frames and len(errors)==len(frames):
                if not attempt and all(str(e).startswith('PAGE_LOADING:') for e in errors):
                    await asyncio.sleep(.4);continue
                raise ValueError(str(errors[0]))
            if not frames:raise ValueError('NO_SCRIPT_RESULT: No permitted frame returned form discovery. Check the extension connection.')
            return packet

    async def read_form(self,tab_id,form_id,frame_id=0,document_id='',observed=None):
        if not isinstance(form_id,str) or not form_id:raise ValueError('INVALID_TARGET: Use an observed form_id.')
        spec={'form_id':form_id,'frame_id':frame_id,'chrome_document_id':document_id}
        # The discovery packet carries both the Chrome document ID and adapter token.
        if observed is None:observed=await self.inspect_forms(tab_id)
        frames=observed.get('content',{}).get('frames',[])
        matches=[f for f in frames if f.get('frame_id')==frame_id and f.get('chrome_document_id')==document_id and any(x['id']==form_id for x in f.get('forms',[]))]
        if len(matches)!=1:raise ValueError('STALE_FORM: Form/document is missing. Inspect this tab again; do not choose a different draft silently.')
        spec['document_token']=matches[0]['document_token']
        result=await self.run('form_read',str(tab_id),json.dumps(spec))
        content=result.get('content',{});form=content.get('form')
        version=content.get('adapter_version')
        if version and (not __import__('re').fullmatch(r'\d+\.\d+\.\d+',version) or tuple(map(int,version.split('.'))) < (0,24,1)):raise ValueError('ADAPTER_UPDATE_REQUIRED: Reload the updated PC Voice Agent Tabs extension once; the running page adapter is '+str(version)+'. No edit attempted.')
        if not form or not isinstance(form.get('fields'),list):raise ValueError('NO_SCRIPT_RESULT: Form reader returned no complete field state.')
        snapshot=secrets.token_hex(12)
        self.forms={k:v for k,v in self.forms.items() if time.time()-v['at']<600}
        self.forms[snapshot]={'tab_id':str(tab_id),'at':time.time(),'spec':{**spec,'expected':form},'content':content}
        return {**result,'form_snapshot':snapshot,'status':'completed','verified':True}

    def form_snapshot(self,tab_id,snapshot,consume=False):
        self.check_connection()
        old=self.forms.get(snapshot)
        if not old or old['tab_id']!=str(tab_id) or time.time()-old['at']>600:raise ValueError('STALE_FORM: Read the exact form again before editing.')
        if consume:self.forms.pop(snapshot,None)
        return old

    async def patch_form(self,tab_id,snapshot,changes):
        old=self.form_snapshot(tab_id,snapshot)
        if not isinstance(changes,list) or not 1<=len(changes)<=12:raise ValueError('INVALID_ARGUMENTS: Provide one to twelve field edits.')
        seen=set();patch=[]
        for change in changes:
            field_id=change.get('field_id');row=next((f for f in old['spec']['expected']['fields'] if f['id']==field_id),None)
            if not row or not row['editable'] or field_id in seen or not isinstance(change.get('text'),str) or len(change['text'])>16000:raise ValueError('INVALID_ARGUMENTS: Unknown, repeated, readonly or oversized field.')
            seen.add(field_id)
            value=str(row['value'])+change['text'] if change.get('mode','replace')=='append' else change['text']
            if change.get('mode','replace') not in ('append','replace') or len(value)>16000:raise ValueError('INVALID_ARGUMENTS: Unsupported mode or combined text length.')
            patch.append({'field_id':field_id,'value':value})
        self.form_snapshot(tab_id,snapshot,True)
        result=await self.run('form_patch',str(tab_id),json.dumps({**old['spec'],'changes':patch}))
        return {**result,'status':result.get('content',{}).get('status','failed'),'verified':result.get('content',{}).get('verified',False)}

    async def upload_form_artifact(self,tab_id,snapshot,field_id,artifact):
        import base64
        old=self.form_snapshot(tab_id,snapshot)
        if not any(f['id']==field_id and f['type']=='file' for f in old['spec']['expected']['fields']):raise ValueError('INVALID_TARGET: Use the file-input field from this form.')
        path=Path(artifact['path'])
        if path.stat().st_size>524288:raise ValueError('UPLOAD_LIMIT: Personal-tab artifact uploads are limited to 512 KiB. No upload attempted.')
        raw=path.read_bytes()
        import hashlib
        if hashlib.sha256(raw).hexdigest()!=artifact['sha256']:raise ValueError('ARTIFACT_CHANGED: Artifact changed before upload. No upload attempted.')
        self.form_snapshot(tab_id,snapshot,True)
        spec={**old['spec'],'field_id':field_id,'filename':path.name,'mime':'image/png','base64':base64.b64encode(raw).decode()}
        result=await self.run('form_upload',str(tab_id),json.dumps(spec))
        return {**result,'artifact_id':artifact['artifact_id'],'status':result.get('content',{}).get('status','dispatched')}

    async def click_form(self,tab_id,snapshot,label):
        old=self.form_snapshot(tab_id,snapshot,True)
        result=await self.run('form_click',str(tab_id),json.dumps({**old['spec'],'label':label}))
        return {**result,'status':'dispatched'}

    async def reload_ready(self,tab_id):
        import time
        before=next((t for t in self.tabs().get('tabs',[]) if str(t['id'])==str(tab_id)),None)
        if not before:raise ValueError('INVALID_TARGET: Refresh the exact tab before reloading.')
        original=await self.run('ready',str(tab_id))
        original_document=original.get('content',{}).get('document_id')
        if not original_document:raise ValueError('NO_SCRIPT_RESULT: Cannot establish the pre-reload document identity.')
        await self.run('reload',str(tab_id))
        deadline=time.monotonic()+8
        while time.monotonic()<deadline:
            current=next((t for t in self.tabs().get('tabs',[]) if str(t['id'])==str(tab_id)),None)
            if current and current['url']!=before['url']:raise ValueError('PAGE_UNAVAILABLE: The tab navigated to a different address; no edit was attempted.')
            try:
                result=await asyncio.wait_for(self.run('ready',str(tab_id)),timeout=max(.1,deadline-time.monotonic()))
                if result.get('content',{}).get('ready') and result['content'].get('document_id')!=original_document:
                    return {'status':'completed','verified':True,'message':'The page has reloaded and is ready.','tab_id':tab_id}
            except asyncio.TimeoutError:break
            except ValueError as error:
                if str(error).startswith(('PERMISSION_REQUIRED:','ADAPTER_UPDATE_REQUIRED:')):raise
            await asyncio.sleep(.3)
        raise ValueError('TIMEOUT: The page did not become ready. No edit was attempted.')

    async def dialog_action(self,tab_id,action,target,label=''):
        spec={'frame_id':target['frame_id'],'chrome_document_id':target['document_id'],'document_token':target['document_token'],'label':label}
        if action=='close':
            read=await self.read_form(tab_id,target['form_id'],target['frame_id'],target['document_id'])
            old=self.form_snapshot(tab_id,read['form_snapshot'],True);spec.update(old['spec'])
        return await self.run('form_create' if action=='create' else 'form_close',str(tab_id),json.dumps(spec))

    def session_identity(self):
        state=self.tabs();return state.get('connection_id') or state.get('browser_session_id')
