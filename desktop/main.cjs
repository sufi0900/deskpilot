const {ConversationController}=require('./conversation-controller.cjs');
const {preferNaturalReply,verifyVoiceWording}=require('./reply-grounding.cjs');
const {app,net,BrowserWindow,ipcMain,session,desktopCapturer,safeStorage,screen,nativeImage,shell}=require('electron');
const {spawn,execFileSync}=require('child_process'),crypto=require('crypto'),path=require('path'),fs=require('fs'),nodeNet=require('net');
const {KeyStore,GeminiBridge,trace}=require('./gemini.cjs');
const {configureAudit}=require('./audit-trace.cjs');
const {behaviorManifest}=require('./behavior-manifest.cjs');
const {decodeResponse}=require('./network-diagnostics.cjs');
const {AppUpdater}=require('./updater.cjs');
let transcriptRefiner,gemini,keyStore,reasoningProvider,providerVault,appUpdater,speechOutput,chatStore,cf2,textSession,unifiedCall;
const root=path.resolve(__dirname,'..'),token=crypto.randomBytes(32).toString('hex');let child,win;let quitting=false;
const defaultBaseData=app.isPackaged?path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'DeskPilot','data'):path.join(root,'data');
const desktopData=path.join(process.env.VOICE_AGENT_DATA||defaultBaseData,'DesktopProfile');fs.mkdirSync(desktopData,{recursive:true});app.setPath('userData',desktopData);
if(!app.requestSingleInstanceLock())app.exit(0);
let endpoint='http://127.0.0.1:8776';
function findAvailablePort(preferred=8776){
 return new Promise(resolve=>{
  const tryBind=port=>{
   const srv=nodeNet.createServer();
   srv.unref();
   srv.once('error',()=>{
    if(port!==0)tryBind(0);
    else resolve(preferred);
   });
   srv.listen(port,'127.0.0.1',()=>{
    const addr=srv.address();
    const chosen=typeof addr==='object'&&addr?addr.port:preferred;
    srv.close(()=>resolve(chosen));
   });
  };
  tryBind(preferred);
 });
}
function killChildTree(){
 if(!child||child.killed)return;
 const pid=child.pid;
 try{
  if(process.platform==='win32'&&pid){
   execFileSync('taskkill',['/F','/T','/PID',String(pid)],{stdio:'ignore',windowsHide:true,timeout:3000});
  }else{
   child.kill();
  }
 }catch{
  try{child.kill();}catch{}
 }
}
const {assertAllowed}=require('./backend-routes.cjs');
async function request(method,p,body){
 assertAllowed(method,p);
 let historySeed=null;
 if(method==='POST'&&['/live/start','/chatgpt/start'].includes(p)&&chatStore?.available()){
  const rows=Array.isArray(body?.history)?body.history:(chatStore.history(chatStore.load().active)?.messages||[]);
  const history=require('./conversation-core/unified-umbrella.cjs').normalizeSessionHistoryMessages(rows);
  historySeed={included_messages:history.length,omitted_messages:Math.max(0,rows.length-history.length),message_text_trimmed:false,archive_shared:false};
  body={...body,chat_memory:chatStore.context(),history,recent:history.length?'':body?.recent||''};
 }
 const logged=!(p==='/voice'&&body?.purpose==='activity')&&!['/health','/communication'].includes(p)&&!p.endsWith('/progress')&&!/^\/agent\/(unified-progress|chat-memory)/.test(p);const started=Date.now();if(logged)trace('engine.request',{method,route:p.replace(/[a-f0-9]{24}/g,':session'),...(p==='/controller/action'&&/^[a-z_]{1,32}$/.test(body?.kind)?{action_kind:body.kind}:{})});
 try{
 const voice=p==='/voice',recording=Array.isArray(body)?body:body?.bytes,language=Array.isArray(body)?undefined:body?.language;const purpose=body?.purpose||'final';if(voice&&!['final','preview','activity'].includes(purpose))throw Error('Invalid transcription purpose.');if(voice&&purpose==='activity'&&(!body?.session?recording?.length!==32000:!recording?.length||recording.length>32000||recording.length%3200))throw Error('Invalid speech activity window.');if(voice&&(!Array.isArray(recording)||!recording.length||recording.length>8*1024*1024||!recording.every(x=>Number.isInteger(x)&&x>=0&&x<=255)||language!==undefined&&!['auto','en','ur'].includes(language)))throw Error('Invalid recording or recognition language.');
 if(voice&&body?.session&&(!/^[a-zA-Z0-9-]{8,80}$/.test(body.session)||!Number.isInteger(body.sequence)||body.sequence<0))throw Error('Invalid VAD stream.');
 const fetchOpts=()=>({method,signal:AbortSignal.timeout(p==='/health'?3000:voice?(purpose==='activity'?3000:purpose==='preview'?60000:600000):600000),headers:{'X-Agent-Token':token,'Content-Type':voice?'application/octet-stream':'application/json',...(voice?{'X-Speech-Purpose':purpose}:{}),...(voice&&body?.session?{'X-Voice-Session':body.session,'X-Voice-Sequence':String(body.sequence)}:{}),...(voice&&language?{'X-Speech-Language':language}:{})},body:method==='POST'?(voice?Buffer.from(recording):JSON.stringify(body||{})):undefined});let response;try{response=await fetch(endpoint+p,fetchOpts());}catch(fErr){if(p!=='/browser/personal-tabs'&&/ECONNRESET|fetch failed/i.test(String(fErr?.message||fErr?.cause?.code||''))){await new Promise(r=>setTimeout(r,60));response=await fetch(endpoint+p,fetchOpts());}else throw fErr;}
 if(logged)trace('engine.response',{route:p.replace(/[a-f0-9]{24}/g,':session'),httpStatus:response.status,requestId:response.headers.get('X-Request-ID'),elapsedMs:Date.now()-started});const decoded=await decodeResponse(response);
 if(method==='POST'&&p==='/practice/browser'){
  if(!/^http:\/\/127\.0\.0\.1:\d+\/practice\/[a-f0-9]{24}$/.test(decoded.url))throw Error('Invalid local practice address.');
  await shell.openExternal(decoded.url);
 }
 return historySeed?{...decoded,history_seed:historySeed}:decoded;
 }catch(e){if(logged)trace('engine.failed',{route:p.replace(/[a-f0-9]{24}/g,':session'),requestId:e.requestId,errorType:e.name||'Error',errorCode:(/^([A-Z_]+):/.exec(e.message||'')||[])[1]||'REQUEST_FAILED',elapsedMs:Date.now()-started});throw e;}
}
app.whenReady().then(async()=>{
 const {dialog}=require('electron');
 const packagedEngine=app.isPackaged?path.join(process.resourcesPath,'backend','deskpilot-engine.exe'):null;
 const python=path.join(root,'.venv','Scripts','python.exe');
 const usePackagedBackend=Boolean(packagedEngine&&fs.existsSync(packagedEngine));
 if(!usePackagedBackend&&!fs.existsSync(python)){dialog.showErrorBox('Setup required','Run Setup.ps1 in this project folder first.');return app.quit();}
 const data=process.env.VOICE_AGENT_DATA||defaultBaseData;fs.mkdirSync(data,{recursive:true});const auditLog=configureAudit(data);auditLog.add('application.started',{manifest_id:behaviorManifest(root).id});
 try{require('./conversation-core/aci-world-state-index.cjs').globalAciWorldStateIndex.startBootIndexer({intervalMs:4000});}catch{}
 const iconCandidates=[
  app.isPackaged?path.join(process.resourcesPath,'assets','deskpilot.ico'):null,
  path.join(root,'assets','deskpilot.ico')
 ].filter(Boolean);
 const windowIcon=iconCandidates.find(p=>fs.existsSync(p));
 session.defaultSession.setPermissionRequestHandler((contents,permission,callback)=>callback(permission==='media'&&contents===win?.webContents&&contents.getURL().startsWith('file://')));
 win=new BrowserWindow({width:1180,height:820,minWidth:760,minHeight:600,backgroundColor:'#0c1420',...(windowIcon?{icon:windowIcon}:{}),webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 const releaseTitle='DeskPilot '+app.getVersion();
 win.on('page-title-updated',event=>event.preventDefault());
 win.setTitle(releaseTitle);
 win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0c1420;color:#e8eef9;font-family:Segoe UI,Arial,sans-serif"><div style="text-align:center"><div style="width:48px;height:48px;border-radius:14px;margin:0 auto 16px;background:linear-gradient(135deg,#6ea8ff,#54e0c5);color:#091322;font-weight:800;font-size:24px;line-height:48px">D</div><div style="font-size:18px;font-weight:600">Starting DeskPilot…</div><div style="font-size:13px;color:#8fa6c7;margin-top:8px">Initializing local workstation engine</div></div></body></html>')).catch(()=>{});
 const enginePort=await findAvailablePort(8776);
 endpoint=`http://127.0.0.1:${enginePort}`;
 const backendLogger=require('./backend-log.cjs').backendLog(data);
 const backendBin=usePackagedBackend?packagedEngine:python;
 const backendArgs=usePackagedBackend?[]:['-m','uvicorn','agent.server:create_app','--factory','--host','127.0.0.1','--port',String(enginePort)];
 const backendCwd=usePackagedBackend?path.dirname(packagedEngine):root;
 let childExitedEarly=false;let childExitCode=null;
 child=spawn(backendBin,backendArgs,{cwd:backendCwd,env:{...process.env,DESKPILOT_PORT:String(enginePort),VOICE_AGENT_TOKEN:token,VOICE_AGENT_DATA:data},stdio:['ignore','pipe','pipe'],windowsHide:true});
 child.stdout.on('data',chunk=>backendLogger.write(chunk));child.stderr.on('data',chunk=>backendLogger.write(chunk));child.on('close',code=>{childExitedEarly=true;childExitCode=code;backendLogger.close();});
 child.on('error',()=>{dialog.showErrorBox('Agent failed','Could not start DeskPilot engine. Reinstall DeskPilot onto your main drive (C:).');app.quit();});
 let healthy=false;
 for(let i=0;i<180;i++){
  if(childExitedEarly)break;
  try{await request('GET','/health');healthy=true;break;}catch{}
  await new Promise(r=>setTimeout(r,250));
 }
 if(!healthy){
  let logHint='';
  try{
   const logFile=path.join(data,'backend.log');
   if(fs.existsSync(logFile)){
    const lines=fs.readFileSync(logFile,'utf8').trim().split(/\r?\n/).slice(-5).join('\n');
    if(lines)logHint='\n\nLast engine log:\n'+lines;
   }
  }catch{}
  const detail=childExitedEarly?`The local engine exited early (code ${childExitCode}).`:'The local engine did not respond in time.';
  dialog.showErrorBox('DeskPilot engine unavailable',`${detail}${logHint}\n\nIf DeskPilot is installed on an external or failing HDD, try reinstalling onto your C: drive.`);
  killChildTree();
  return app.quit();
 }
 appUpdater=new AppUpdater({
  currentVersion:app.getVersion(),
  isPackaged:app.isPackaged,
  installDir:app.isPackaged?path.dirname(process.execPath):root,
  exePath:process.execPath,
  dataDir:data,
  fetchImpl:fetch,
  onBeforeInstall:async()=>{killChildTree();},
  onQuit:()=>{quitting=true;app.exit(0);}
 });
 keyStore=new KeyStore(data,safeStorage);
 reasoningProvider=new (require('./reasoning-provider.cjs').ReasoningProvider)({root:data,safeStorage,request});
 const sharedTextFetch=require('./conversation-core/text-transport.cjs').textTransport({nodeFetch:fetch,chromiumFetch:(url,options)=>net.fetch(url,options)});
 providerVault=new (require('./provider-vault.cjs').ProviderVault)({root:data,safeStorage,geminiStore:keyStore,groqProvider:reasoningProvider,fetchImpl:sharedTextFetch});
 cf2=new (require('./communication-qualification.cjs').CommunicationQualification)({getKey:()=>keyStore.key});
 const legacyAssistantStore=new (require('./chat-store.cjs').ChatStore)(data,safeStorage);
 const textData=path.join(data,'text-chat');fs.mkdirSync(textData,{recursive:true});textSession=new (require('./conversation-core/text-session.cjs').TextSession)({store:new (require('./chat-store.cjs').ChatStore)(textData,safeStorage,{archive:true}),getGeminiKey:()=>keyStore.key,providerVault,requestImpl:request,fetchImpl:sharedTextFetch,...require('./conversation-core/text-profile.cjs').TEXT_CHAT_DEFAULTS,nativeToolAgent:true});
 transcriptRefiner=new (require('./transcript-refiner.cjs').TranscriptRefiner)({session:textSession});
 chatStore=textSession.store;
 require('./conversation-core/unified-migration.cjs').migrateAssistantHistory({legacy:legacyAssistantStore,target:chatStore});
 unifiedCall=new (require('./conversation-core/unified-call.cjs').UnifiedCall)(textSession);
 speechOutput=new (require('./speech-output.cjs').SpeechOutput)({groq:reasoningProvider,gemini:keyStore,piper:new (require('./piper-output.cjs').PiperOutput)({root:path.join(__dirname,'..'),dataRoot:data})});
 const VoiceWebSocket=require('./chromium-socket.cjs').chromiumSocket({net,ipcMain,webContents:win.webContents});
 let proxyMode='unknown';try{proxyMode=(await session.defaultSession.resolveProxy('https://generativelanguage.googleapis.com'))==='DIRECT'?'direct':'configured';}catch{}
 trace('voice.transport',{transport:VoiceWebSocket.transportName,proxyMode});
 gemini=new GeminiBridge({readHistory:()=>chatStore.available()?chatStore.history(chatStore.load().active).messages:[],WebSocketImpl:VoiceWebSocket,store:keyStore,request,reasoner:reasoningProvider,conversationController:new ConversationController(),verbalize:options=>preferNaturalReply(options),speechVerifier:options=>verifyVoiceWording(options),captureImage:async(file)=>{if(process.platform!=='win32'||!path.isAbsolute(file)||file.startsWith('\\\\')||!['.png','.jpg','.jpeg','.webp'].includes(path.extname(file).toLowerCase()))throw Error('Use an exact local image path.');for(let cursor=file;;cursor=path.dirname(cursor)){if(fs.lstatSync(cursor).isSymbolicLink())throw Error('Image links are not allowed.');if(cursor===path.dirname(cursor))break;}const stat=fs.statSync(file);if(!stat.isFile()||stat.size>8*1024*1024)throw Error('Image must be a regular file up to 8 MiB.');let image=nativeImage.createFromPath(file);if(image.isEmpty())throw Error('Image could not be decoded.');const size=image.getSize();if(size.width>1600||size.height>1000){const scale=Math.min(1600/size.width,1000/size.height);image=image.resize({width:Math.round(size.width*scale),height:Math.round(size.height*scale)});}return {data:image.toJPEG(80).toString('base64')};},captureScreen:async()=>{const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:1600,height:1000}});if(!sources.length||sources[0].thumbnail.isEmpty())throw Error('Screen capture unavailable. Unlock the desktop.');return {data:sources[0].thumbnail.toJPEG(75).toString('base64'),cursor:screen.getCursorScreenPoint()};},emit:event=>{if(win&&!win.isDestroyed())win.webContents.send('gemini-event',event);}});
 gemini.recoverStalls=true;gemini.communicationFirst=true;
 ipcMain.on('gemini-audio',(event,bytes)=>{if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)return;try{gemini.audio(bytes);}catch{gemini.stop().catch(()=>{});}});
 win.webContents.setWindowOpenHandler(({url})=>{const rawUrl=String(url||'');if(/^https?:\/\/pcva\.local\/open\b/i.test(rawUrl)){try{const u=new URL(rawUrl);const targetPath=u.searchParams.get('path')||'';const reveal=u.searchParams.get('reveal')==='1';if(targetPath){if(reveal&&typeof shell.showItemInFolder==='function')shell.showItemInFolder(targetPath);else if(typeof shell.openPath==='function')shell.openPath(targetPath).catch(()=>{});}}catch{}return {action:'deny'};}if(/^https?:\/\//i.test(rawUrl))shell.openExternal(rawUrl).catch(()=>{});return {action:'deny'};});win.webContents.on('will-navigate',event=>event.preventDefault());
 const storageInventory=require('./storage-inventory.cjs').createInventory({appRoot:root,dataRoot:data,desktopProfile:desktopData});
 ipcMain.handle('agent-call',async(event,method,p,body)=>{
   if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)throw Error('Untrusted sender.');
   if(method==='GET'&&p==='/storage/inventory')return storageInventory.inspect();
   if(method==='POST'&&['/provider/start','/chatgpt/start','/live/start','/gemini/start','/gemini/text'].includes(p))unifiedCall.guard();
   if(method==='POST'&&p==='/speech/input-event'){const b=body||{};if(b.event!=='capture_end'||!['speech_end','manual_end','time_limit','no_speech'].includes(b.endpoint))throw Error('Invalid input diagnostic.');trace('voice.capture_end',{endpoint:b.endpoint,quietMs:Math.max(0,Math.min(1200000,Number(b.quiet_ms)||0)),elapsedMs:Math.max(0,Math.min(1200000,Number(b.elapsed_ms)||0)),noiseFloor:Math.max(0,Math.min(1,Number(b.noise_floor)||0))});return {recorded:true};}
   if(method==='POST'&&p==='/speech/refine')return transcriptRefiner.refine(body||{});
   if(method==='POST'&&p==='/speech/refine/cancel')return transcriptRefiner.cancel(body?.request_id);
   if(p.startsWith('/assistant-call/'))return unifiedCall.route(method,p,body);
   if(p.startsWith('/text-chat/')){if(method==='POST'&&!['/text-chat/archive','/text-chat/cancel','/text-chat/vision','/text-chat/mission-control','/text-chat/upload-media','/text-chat/open-path'].includes(p))unifiedCall.guard();return textSession.route(method,p,body);}
   if(p.startsWith('/cf2/')){
     if(method==='GET'&&p==='/cf2/status')return cf2.status();
     if(method==='GET'&&p==='/cf2/report')return cf2.last;
     if(method==='POST'&&p==='/cf2/cancel')return cf2.cancel();
     if(method==='POST'&&p==='/cf2/speech-score')return require('./speech-qualification.cjs').speechScore(body||{});
     if(method==='POST'&&['/cf2/text','/cf2/speech'].includes(p)){
       if(gemini.current||gemini.connecting||gemini.probeBridge||reasoningProvider.current||reasoningProvider.evaluating)throw Error('End the assistant session or connection check before qualification.');
       return p==='/cf2/text'?cf2.text(body||{}):cf2.speech(body||{});
     }
     throw Error('Unsupported qualification request.');
   }
   if(cf2.current&&method==='POST'&&p!=='/stop'&&p!=='/copy-text'&&p!=='/chat-history')throw Error('Cancel qualification before changing settings or starting another operation.');
   if(p==='/copy-text'){
     if(method!=='POST'||typeof body?.text!=='string'||body.text.length>120000)throw Error('Invalid clipboard text.');
     require('electron').clipboard.writeText(body.text);return {copied:true};
   }
   if(p==='/chats'||p.startsWith('/chats/')){
     unifiedCall.guard();
     if(gemini.current||gemini.connecting||reasoningProvider.current||reasoningProvider.evaluating)throw Error('End the current session before managing conversations.');
     if(p==='/chats'&&method==='GET'){
       const result=chatStore.list();await request('POST','/chat-scope',{chat_id:result.active});return result;
     }
     if(method!=='POST')throw Error('Unsupported conversation request.');
     if(p==='/chats/create')return chatStore.create();
     if(p==='/chats/activate'){chatStore.chat(body?.id);await request('POST','/chat-scope',{chat_id:body.id});return chatStore.activate(body.id);}
     if(p==='/chats/rename')return chatStore.rename(body?.id,body?.title);
     if(p==='/chats/delete')return chatStore.remove(body?.id);
     if(p==='/chats/share')return chatStore.addNote(body?.text);
     if(p==='/chats/unshare')return chatStore.removeNote(body?.id);
     if(p==='/chats/sync-from-text')throw Error('Conversation transfer is retired. Start a call in the unified Assistant.');
     throw Error('Unsupported conversation request.');
   }
   if(p==='/chat-history'){
     if(method==='POST')unifiedCall.guard();
     const id=body?.chat_id||chatStore.load().active;
     if(method==='GET')return chatStore.history(id);
     if(method==='POST')return chatStore.write(id,body?.messages);
     throw Error('Unsupported history request.');
   }
   if(method==='GET'&&p==='/c1/status')return {manifest:behaviorManifest(root),audit:auditLog.export()};
   if(method==='POST'&&p==='/c1/clear'){await request('POST','/diagnostics/audit/clear',{});return auditLog.clear();}
   if(method==='GET'&&p==='/diagnostics'){const result=await request(method,p,body);return {...result,behavior_manifest:behaviorManifest(root),desktop_audit:auditLog.export()};}
   if(p.startsWith('/speech-output/')){
     if(method==='GET'&&p==='/speech-output/status')return speechOutput.status();
     if(method==='POST'&&p==='/speech-output/transcribe')return speechOutput.transcribe(body||{});
     if(method==='POST'&&p==='/speech-output/warm'){if(body?.provider!=='piper')throw Error('Unsupported speech warm-up.');return speechOutput.piper.warm(body||{});}
     if(method==='POST'&&p==='/speech-output/generate')return speechOutput.synthesize(body||{});
     if(method==='POST'&&p==='/speech-output/cancel')return speechOutput.cancel();
     if(method==='POST'&&p==='/speech-output/key'){
       if(gemini.current||reasoningProvider.current)throw Error('End the assistant session before changing keys.');
       if(body?.provider==='groq')return reasoningProvider.save(body);
       if(body?.provider==='gemini')return keyStore.save({key:body.key,remember:body.remember===true,model:keyStore.model});
       throw Error('Choose a supported speech credential provider.');
     }
     throw Error('Unsupported speech request.');
   }
   if(p.startsWith('/updater/')){
     if(method==='GET'&&p==='/updater/status')return appUpdater.getStatus();
     if(method==='POST'&&p==='/updater/check')return appUpdater.check();
     if(method==='POST'&&p==='/updater/download')return appUpdater.download();
     if(method==='POST'&&p==='/updater/cancel')return appUpdater.cancelDownload();
     if(method==='POST'&&p==='/updater/apply')return appUpdater.applyAndRestart();
     if(method==='POST'&&p==='/updater/dismiss-updated')return appUpdater.dismissJustUpdated();
     if(method==='POST'&&p==='/updater/install')return appUpdater.downloadAndInstall();
     throw Error('Unsupported updater request.');
   }
   if(p.startsWith('/providers/')){
     if(method==='GET'&&p==='/providers/status'){
       const base=providerVault.statusSync();
       const [local,chatgpt]=await Promise.all([
         providerVault.detectLocal(),
         request('GET','/chatgpt/status').catch(()=>({connected:false,account:''}))
       ]);
       const hasAnyConfigured=Boolean(base.hasAnyCloudKey||chatgpt?.connected||(local.ollama.online&&local.ollama.models.length)||(local.lmstudio.online&&local.lmstudio.models.length));
       return {...base,local,chatgpt,hasAnyConfigured};
     }
     if(method==='POST'&&p==='/providers/detect-local')return providerVault.detectLocal(body||{});
     if(method==='POST'&&p==='/providers/save'){
       if(gemini.current||reasoningProvider.current)throw Error('End the active voice session before changing provider keys.');
       const out=providerVault.save(body||{});
       textSession.invalidateModelCatalog?.();
       return out;
     }
     if(method==='POST'&&p==='/providers/clear'){
       if(gemini.current||reasoningProvider.current)throw Error('End the active voice session before changing provider keys.');
       const out=providerVault.clear(body||{});
       textSession.invalidateModelCatalog?.();
       return out;
     }
     if(method==='POST'&&p==='/providers/default'){
       const out=providerVault.setDefaultProvider(body?.provider||'auto');
       textSession.invalidateModelCatalog?.();
       return out;
     }
     if(method==='POST'&&p==='/providers/complete-setup'){
       const out=providerVault.completeSetup(body?.completed!==false);
       textSession.invalidateModelCatalog?.();
       return out;
     }
     if(method==='POST'&&p==='/providers/test'){
       return providerVault.testConnection({...(body||{}),chatgptStatusFn:()=>request('GET','/chatgpt/status')});
     }
     if(method==='POST'&&p==='/providers/fetch-models'){
       const res=await providerVault.fetchLiveModels(body||{});
       textSession.invalidateModelCatalog?.();
       return res;
     }
     if(method==='POST'&&p==='/providers/custom-model'){
       const out=body?.action==='remove'?providerVault.removeCustomModel(body||{}):providerVault.addCustomModel(body||{});
       textSession.invalidateModelCatalog?.();
       return out;
     }
     throw Error('Unsupported providers request.');
   }
   if(p.startsWith('/provider/')){
     if(method==='GET'&&p==='/provider/groq/status')return reasoningProvider.status();
     if(method==='GET'&&p==='/provider/groq/models')return reasoningProvider.models();
     if(method==='POST'&&p==='/provider/groq/save')return reasoningProvider.save(body||{});
     if(method==='POST'&&p==='/provider/groq/clear')return reasoningProvider.clear();
     if(method==='POST'&&p==='/provider/evaluate')return require('./qualification.cjs').evaluate(reasoningProvider,body||{});
     if(method==='POST'&&p==='/provider/end-check'){reasoningProvider.evaluationAbort?.abort();return {stopped:true};}
     if(method==='POST'&&p==='/provider/probe')return reasoningProvider.probe(body||{});
     if(method==='POST'&&p==='/provider/start')return reasoningProvider.start(body||{});
     const progMatch=/^\/provider\/([a-f0-9]{24})\/progress$/.exec(p);
     if(method==='GET'&&progMatch)return reasoningProvider.progress(progMatch[1]);
     const match=/^\/provider\/([a-f0-9]{24})\/(turn|end)$/.exec(p);
     if(method==='POST'&&match)return match[2]==='turn'?reasoningProvider.turn(match[1],body||{}):reasoningProvider.current?.id===match[1]?reasoningProvider.end():{ended:true};
     throw Error('Unsupported provider request.');
   }
   if(p.startsWith('/gemini/')){
     if(method==='GET'&&p==='/gemini/status')return {...keyStore.status(),communicationFirst:keyStore.reasoning==='gemini'};
     if(method==='POST'&&p==='/gemini/save'){if(gemini.current)throw Error('End the Gemini session before changing settings.');return keyStore.save(body||{});}
     if(method==='POST'&&p==='/gemini/clear'){await gemini.stop();return keyStore.clear();}
     if(method==='POST'&&p==='/gemini/retry-voice')return gemini.retryVoice();
     if(method==='POST'&&p==='/gemini/text')return gemini.text(body);
     if(method==='POST'&&p==='/gemini/probe'){if(reasoningProvider.current)throw Error('End the current session before checking connections.');return gemini.probe(body||{});}
     if(method==='POST'&&p==='/gemini/start')return gemini.start(body);
     if(method==='POST'&&p==='/gemini/stop'){await gemini.probeBridge?.stop('owner-stop');await gemini.stop('owner-or-ui-cleanup');return {ended:true};}
     if(method==='POST'&&p==='/gemini/interrupt')return gemini.interruptCommunication();
     if(method==='POST'&&p==='/gemini/pause'){gemini.pause();return {paused:true};}
     if(method==='POST'&&p==='/gemini/unmute'){gemini.unmute();return {muted:false};}
     if(method==='POST'&&p==='/gemini/mute'){gemini.mute();return {muted:true};}
     throw Error('Unsupported Gemini request.');
   }
   if(method==='POST'&&p==='/stop'){unifiedCall?.end();textSession?.cancel();cf2.cancel();speechOutput.cancel();await gemini.probeBridge?.stop('owner-stop');if(gemini.current)await gemini.stop();if(reasoningProvider.current||reasoningProvider.evaluating)await reasoningProvider.end();}
   if(method==='GET'&&p==='/desktop-snapshot'){
     const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:1280,height:720}});
     return {screens:sources.map(s=>({name:s.name,image:s.thumbnail.toDataURL()})),note:'Manual snapshot only. The local language model is not given this image.'};
   }
   return request(method,p,body);
 });
 win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:\/\//i.test(url))require('electron').shell.openExternal(url);return {action:'deny'};});
 win.webContents.on('will-navigate',(event,url)=>{event.preventDefault();if(/^https?:\/\//i.test(url))require('electron').shell.openExternal(url);});
 win.loadFile(path.join(root,'dist','index.html'));
}).catch(e=>{require('electron').dialog.showErrorBox('Startup error',String(e));app.quit();});
app.on('second-instance',()=>{if(win){win.restore();win.focus();}});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',event=>{
 if(quitting)return;event.preventDefault();quitting=true;cf2?.cancel();speechOutput?.cancel();speechOutput?.piper?.close();
 try{require('./conversation-core/aci-world-state-index.cjs').globalAciWorldStateIndex.stopBootIndexer();}catch{}
 unifiedCall?.end();textSession?.cancel();Promise.race([Promise.all([gemini?.stop(),reasoningProvider?.end()]).then(()=>request('POST','/stop')),new Promise(r=>setTimeout(r,1500))]).finally(()=>{killChildTree();app.quit();});
});
