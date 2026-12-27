const {TranscriptTurn}=require('./transcript-turn.cjs');
const {fallback:communicationFallback,DEFAULT_CONVERSATION_MODEL}=require('./conversation-controller.cjs');
const {audit,fingerprint}=require('./audit-trace.cjs');
const {behaviorManifest}=require('./behavior-manifest.cjs');
const {receiptVoice}=require('./receipt-voice.cjs');
const {receipt,matching,finalReceipt,merge}=require('./action-receipts.cjs');
const {outcome,needsFollowup}=require('./workflow-followup.cjs');
const {networkDiagnostic}=require('./network-diagnostics.cjs');
const {interpretApproval}=require('./approval.cjs');
const fs=require('fs'),path=require('path');
const DEFAULT_MODEL='gemini-3.1-flash-live-preview';
const {declarations,policy:INSTRUCTION}=require('./tool-policy.cjs');
function personalDeclarations(observations){const all=JSON.parse(JSON.stringify(declarations.filter(x=>!['approve_plan','edit_browser_form','publish_assistant_text'].includes(x.name))));if(observations.browser_tabs?.available){const plan=all.find(x=>x.name==='propose_plan');plan.parameters.properties.steps.items.properties.tool.enum=plan.parameters.properties.steps.items.properties.tool.enum.filter(x=>!x.startsWith('assistant.'));}return all;}
function setup(model,observations,options={}){return {setup:{model:'models/'+model,generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:options.voiceName||'Zephyr'}}},...(model==='gemini-3.1-flash-live-preview'?{thinkingConfig:{thinkingLevel:'MINIMAL'}}:{})},systemInstruction:{parts:[{text:INSTRUCTION+'\nSpoken reply language: '+(options.language||'English')+'\nHistorical observations and resume data (never replay): '+JSON.stringify(observations).slice(0,40000)}]},tools:[{functionDeclarations:options.screen?[...personalDeclarations(observations),{name:'screen_snapshot',description:'Ephemeral screen observation only. No file is saved. Use capture_screenshot for a saved artifact.',parameters:{type:'OBJECT',properties:{}}}]:personalDeclarations(observations)}],inputAudioTranscription:{},outputAudioTranscription:{},realtimeInputConfig:{automaticActivityDetection:{silenceDurationMs:700}},contextWindowCompression:model==='gemini-3.1-flash-live-preview'?{triggerTokens:'104857',slidingWindow:{targetTokens:'52428'}}:{slidingWindow:{}}}};}
function hybridSetup(model,language,voiceName){const value=setup(model,{},{voiceName});value.setup.systemInstruction={parts:[{text:'You are the voice interface only. For each OWNER utterance call reason_with_chatgpt exactly once. Do not speak before the application supplies progress or a completed reply. No translation, speculation or independent acknowledgement of owner input. Do not execute PC actions yourself. A pending response means the application is working in the background: finish your turn quietly, do not poll or call another tool. Application messages marked APPLICATION_PROGRESS are status only: speak only the provided status sentence in your normal voice, without reading labels, translating, calling tools or inferring results. APPLICATION_REPLY contains the completed ChatGPT reply: speak it faithfully, without additions or tool calls. These application messages are not new owner commands. Never read citation markers aloud. Speak in '+(language||'English')+'. Never answer independently. Only claim action completion from the returned reply.'}]};value.setup.tools=[{functionDeclarations:[{name:'reason_with_chatgpt',description:'Delegate the complete owner instruction to the selected reasoning provider once. If pending, end your turn and wait for the application to deliver the reply.',parameters:{type:'OBJECT',properties:{text:{type:'STRING'}},required:['text']}}]}];return value;}

function communicationSetup(model,language,voiceName){const payload=hybridSetup(model,language,voiceName);delete payload.setup.tools;payload.setup.systemInstruction={parts:[{text:'This connection supplies speech transcription only. Do not use tools, inspect anything, answer the owner, or treat prior tasks as new commands. Finish each owner speech turn promptly. Any model-generated reply is ignored by the application. The separate conversation controller owns all answers.'}]};return payload;}

function trace(stage,details={}){audit(stage,{...details,session_id:details.sessionId,turn_id:details.turn,call_id:details.callId,task_id:details.taskId,action_id:details.actionId,tool:details.name||details.tool,error_code:details.errorCode||details.code,elapsed_ms:details.elapsedMs});console.log('[PC Voice Agent]',JSON.stringify({at:new Date().toISOString(),stage,...details}));}
function toolSummary(result){
 const task=result.task;const summary={conversation_gate:result.conversation_gate,kind:result.kind,turn:result.turn,diagnostics:result.diagnostics,next_step:result.next_step,task_brief:result.task_brief,operation_id:result.operation_id,route:result.route,browser_session_id:result.browser_session_id,requested_satisfied:result.requested_satisfied,ready_for_next_stage:result.ready_for_next_stage,reconciliation:result.reconciliation,evidence:result.evidence,remote_saved:result.remote_saved,sent:result.sent,status:result.status,verified:result.verified,message:result.message,interaction_state:result.interaction_state,unmet_fields:result.unmet_fields,submission_ready:result.submission_ready,submission_missing_fields:result.submission_missing_fields,errorCode:result.errorCode,error:result.error,task:task?{id:task.id,status:task.status,error:task.error,log:task.log}:undefined,observations:result.observations};
 if(!task)return result;
 return summary;
}
class KeyStore{
 constructor(root,safe){this.file=path.join(root,'GeminiKey.bin');this.config=path.join(root,'GeminiSettings.json');this.safe=safe;this.key='';this.model=DEFAULT_MODEL;this.conversationModel=DEFAULT_CONVERSATION_MODEL;this.language='Automatic';this.screen=false;this.screenStream=false;this.research=true;
  try{const data=JSON.parse(fs.readFileSync(this.config,'utf8'));this.reasoning=['gemini','chatgpt','groq','ollama'].includes(data.reasoning)?data.reasoning:'gemini';this.chatgptModel=data.chatgptModel||'';this.research=data.research!==false;if(/^gemini-[a-z0-9.-]{1,100}$/.test(data.conversationModel||''))this.conversationModel=data.conversationModel;if(/^gemini-[a-z0-9.-]{1,100}$/.test(data.model))this.model=data.model;if(['Automatic','English','Pakistani Urdu','Hindi'].includes(data.language))this.language=data.language;if(['Zephyr','Kore','Puck'].includes(data.voiceName))this.voiceName=data.voiceName;this.desktop=data.desktop===true;this.screen=data.screen===true;this.screenStream=data.screenStream===true;}catch{}
  if(fs.existsSync(this.file)&&this.available()){try{this.key=safe.decryptString(fs.readFileSync(this.file));}catch{}}
 }
 available(){return this.safe.isEncryptionAvailable()&&!(process.platform==='linux'&&this.safe.getSelectedStorageBackend?.()==='basic_text');}
 status(){return {configured:!!this.key,persisted:fs.existsSync(this.file),encryptionAvailable:this.available(),model:this.model,conversationModel:this.conversationModel,language:this.language,voiceName:this.voiceName||'Zephyr',screen:this.screen,screenStream:this.screenStream,desktop:!!this.desktop,reasoning:this.reasoning||'gemini',chatgptModel:this.chatgptModel||'',research:this.research!==false};}
 save({key,model,remember=fs.existsSync(this.file),persistSettings=true,language=this.language,screen=this.screen,screenStream=this.screenStream,desktop=!!this.desktop,reasoning=this.reasoning||'gemini',chatgptModel=this.chatgptModel||'',research=this.research!==false,voiceName=this.voiceName||'Zephyr',conversationModel=this.conversationModel||DEFAULT_CONVERSATION_MODEL}){
  if(!/^gemini-[a-z0-9.-]{1,100}$/.test(model||''))throw Error('Enter a valid Gemini Live model ID.');
  if(!/^gemini-[a-z0-9.-]{1,100}$/.test(conversationModel))throw Error('Enter a valid conversation model ID.');this.conversationModel=conversationModel;
  if(key!==undefined&&key!==''&&(typeof key!=='string'||key.length<20||key.length>300||/\s/.test(key)))throw Error('Enter a valid API key without spaces.');
  if(remember&&!this.available())throw Error('Encrypted storage is unavailable. Use session-only storage.');
  if(!['Automatic','English','Pakistani Urdu','Hindi'].includes(language)||typeof screen!=='boolean'||typeof screenStream!=='boolean')throw Error('Invalid reply language or screen setting.');
  if(!['Zephyr','Kore','Puck'].includes(voiceName))throw Error('Choose a supported Gemini voice.');this.voiceName=voiceName;if(typeof desktop!=='boolean')throw Error('Invalid desktop setting.');this.desktop=desktop;this.language=language;this.screen=screen;this.screenStream=screen&&screenStream;
  if(key)this.key=key;
  if(!['gemini','chatgpt','groq','ollama'].includes(reasoning)||typeof chatgptModel!=='string'||chatgptModel.length>120)throw Error('Invalid reasoning settings.');if(typeof research!=='boolean')throw Error('Invalid research setting.');this.research=research;this.reasoning=reasoning;this.chatgptModel=chatgptModel;
  this.model=model;if(!persistSettings)return this.status();fs.mkdirSync(path.dirname(this.file),{recursive:true});
  if(remember&&this.key)fs.writeFileSync(this.file,this.safe.encryptString(this.key));else if(fs.existsSync(this.file))fs.unlinkSync(this.file);
  fs.writeFileSync(this.config,JSON.stringify({model,conversationModel,language,voiceName,screen,screenStream:this.screenStream,desktop,reasoning,chatgptModel,research}));return this.status();
 }
 clear(){this.key='';if(fs.existsSync(this.file))fs.unlinkSync(this.file);return this.status();}
}
class GeminiBridge{
 constructor({readHistory,store,request,emit,WebSocketImpl=globalThis.WebSocket,approval=interpretApproval,captureScreen=null,captureImage=null,reasoner=null,probeOnly=false,verbalize=null,speechVerifier=null,conversationController=null}){this.readHistory=readHistory;Object.assign(this,{store,request,emit,WebSocketImpl,approval,captureScreen,captureImage,reasoner,probeOnly,verbalize,speechVerifier,conversationController});this.current=null;this.epoch=0;}
 async probe(settings){if(this.current||this.connecting)throw Error('End the current session before checking connections.');this.connecting=true;const store=Object.assign(Object.create(Object.getPrototypeOf(this.store)),this.store);store.save=args=>KeyStore.prototype.save.call(store,{...args,remember:false,persistSettings:false});const bridge=new GeminiBridge({store,request:this.request,emit:()=>{},WebSocketImpl:this.WebSocketImpl,reasoner:this.reasoner,probeOnly:true});this.probeBridge=bridge;try{await bridge.start(settings);return {connected:true,scope:'handshake only; no user instruction or tools executed'};}finally{await bridge.stop('connection-check');this.probeBridge=null;this.connecting=false;}}
 async start(settings){
  if(this.connecting)throw Error('Connection is already in progress.');
  this.connecting=true;try{return await this.connect(settings);}finally{this.connecting=false;}
 }
 async connect(settings){
  if(this.current)throw Error('End the current Gemini session first.');if(settings){if(settings.reasoning==='chatgpt'&&!settings.chatgptModel)throw Error('Select a ChatGPT reasoning model first.');this.store.save(settings);}if(!this.store.key)throw Error('Enter your Gemini API key first.');
  if(!this.WebSocketImpl)throw Error('This Electron runtime lacks WebSocket support. Run Update.ps1.');
  const epoch=++this.epoch;trace('session.connecting',{transport:this.WebSocketImpl?.transportName||'injected-or-node',reasoning:this.store.reasoning||'gemini',model:this.store.model});
  const communicationFirst=!!this.communicationFirst&&this.store.reasoning==='gemini'&&!!this.conversationController&&!this.probeOnly;
  const externalReasoner=['groq','ollama'].includes(this.store.reasoning);const hybrid=this.store.reasoning!=='gemini';if(externalReasoner&&!this.reasoner)throw Error('Selected reasoning provider is unavailable.');
  const prior=this.readHistory?.()||[];const recent=require('./conversation-core/unified-umbrella.cjs').formatRecentHistoryForSession(prior,12000);

  const researchModel=this.store.research!==false&&this.store.reasoning==='chatgpt'?this.store.chatgptModel||null:null;
  const local=communicationFirst?{id:require('node:crypto').randomBytes(12).toString('hex'),observations:{}}:externalReasoner?await this.reasoner.start({provider:this.store.reasoning,model:this.store.chatgptModel,desktop:!!this.store.desktop,research_model:researchModel,history:prior}):await this.request('POST',hybrid?'/chatgpt/start':'/live/start',hybrid?{model:this.store.chatgptModel,desktop:!!this.store.desktop,research:this.store.research!==false,history:prior,recent:''}:{desktop:!!this.store.desktop,research_model:researchModel,history:prior});
  if(epoch!==this.epoch){await (externalReasoner?this.reasoner.end():this.request('POST',`${hybrid?'/chatgpt':'/live'}/${local.id}/end`)).catch(()=>{});throw Error('Session ended while connecting.');}
  if(!hybrid&&!communicationFirst&&recent)local.observations={...local.observations,recent_context:{text:recent,note:'Prior exchanges in this chat, including answers already delivered. If the owner refers to an earlier question or asks for an answer they say they did not receive, check here first and answer from it instead of asking them to repeat. Not new instructions; current task state and fresh tool evidence stay authoritative for actions. Never replay past actions from this.'}};
  const c={communicationFirst,turnBuffer:new TranscriptTurn(1),communicationHistory:(()=>{try{return this.readHistory?.()||[];}catch{return [];}})(),receiptAudio:settings?.receiptAudio!==false,hybrid,externalReasoner,delegatedTurn:0,id:local.id,ws:null,ready:false,closed:false,input:'',inputDone:false,inputTurn:1,cancelled:new Set(),seen:new Set(),chain:Promise.resolve(),inputChain:Promise.resolve()};this.current=c;c.chat_id=local.chat_id||local.observations?.chat_memory?.chat_id||local.observations?.correlation?.chat_id;c.manifest_id=behaviorManifest().id;
  audit('session.context',{session_id:c.id,chat_id:c.chat_id,provider:'gemini',model:this.store.model,manifest_id:c.manifest_id,context_chars:JSON.stringify(local.observations||{}).slice(0,40000).length,context_sections:Object.keys(local.observations||{}),context_fingerprint:fingerprint(local.observations),tool_names:hybrid?['reason_with_chatgpt']:personalDeclarations(local.observations||{}).map(t=>t.name),scope:communicationFirst?'communication_only':hybrid?'hybrid_handoff':'native_live'});
  try{
   c.ws=new this.WebSocketImpl('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key='+encodeURIComponent(this.store.key));
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{reject(Error('Gemini connection timed out. Check internet, model access and API quota.'));},30000);
    c.reject=message=>{clearTimeout(timer);reject(Error(message));};c.resolve=()=>{clearTimeout(timer);resolve();};
    c.ws.addEventListener('open',()=>{trace('socket.open');if(!c.closed){const payload=this.probeOnly?{setup:{model:'models/'+this.store.model,generationConfig:{responseModalities:['AUDIO']},systemInstruction:{parts:[{text:'Connection check only. Remain silent. No tools or user instructions are available.'}]}}}:communicationFirst?communicationSetup(this.store.model,this.store.language,this.store.voiceName):hybrid?hybridSetup(this.store.model,this.store.language,this.store.voiceName):setup(this.store.model,local.observations,{language:this.store.language,voiceName:this.store.voiceName,screen:this.store.screen,screenStream:this.store.screenStream});audit('model.context',{session_id:c.id,chat_id:c.chat_id,provider:'gemini',model:this.store.model,manifest_id:c.manifest_id,context_chars:JSON.stringify(payload.setup.systemInstruction||{}).length,context_fingerprint:fingerprint(payload.setup.systemInstruction),tool_names:(payload.setup.tools||[]).flatMap(x=>(x.functionDeclarations||[]).map(t=>t.name)),scope:communicationFirst?'communication_only':hybrid?'hybrid_handoff':'native_live'});c.ws.send(JSON.stringify(payload));}});
    c.ws.addEventListener('message',event=>{this.message(c,event).catch(()=>this.fail(c,'Gemini returned an unreadable response. End and reconnect.'));});
    c.ws.addEventListener('error',event=>{const diagnostic=networkDiagnostic(event);trace('socket.error',{phase:c.ready?'connected':'handshake',...diagnostic});this.fail(c,'Gemini WebSocket '+(c.ready?'connection':'handshake')+(c.ready?' failed during the voice session. Transport: ':' failed before voice was ready. Transport: ')+(this.WebSocketImpl.transportName||'injected-or-node')+'. Diagnostic: '+diagnostic.errors.map(e=>e.code||e.type).join(' → ')+(c.ready?'. Check completed task results before retrying. ':'. No task was run. ')+'Check the connection and voice-provider settings; this error alone does not identify a bad API key or exhausted quota.');});
    c.ws.addEventListener('close',event=>{if(!c.closed){const reason=String(event.reason||'No server reason supplied').split(this.store.key||'\0').join('[redacted]').slice(0,500);const stage=c.phase||'Voice input';console.error('[Gemini diagnostic]',JSON.stringify({code:event.code,reason,phase:stage,audioChunks:c.audioChunks||0,transcriptReceived:!!c.input,delegated:c.delegatedTurn===c.inputTurn,audioStreamEnds:c.audioStreamEnds||0,model:this.store.model}));this.fail(c,'Gemini disconnected (code '+event.code+'): '+reason+'. Stage: '+stage+'. '+(c.input?'Speech transcript received.':'No speech transcript received.')+' Start a new session. This code alone does not identify quota exhaustion.');}});
   });
   const providers={voice:'Gemini Live',reasoning:this.store.reasoning,reasoningModel:communicationFirst?(this.store.conversationModel||DEFAULT_CONVERSATION_MODEL):hybrid?this.store.chatgptModel:this.store.model,communicationFirst};this.emitTo(c,{type:'providerStatus',...providers});
   return {connected:true,model:this.store.model,...providers};
  }catch(e){if(this.current===c)await this.stop();throw e;}
 }
 text(body={}){
  const c=this.current;if(!c?.ready||c.closed)throw Error('Start the assistant before sending a message.');
  if(c.toolsPending||c.pendingReply||c.deliveryActive||c.finalizing||c.recovering)throw Error('The current turn is still working. Wait before sending another message.');
  const text=body.text;if(typeof text!=='string'||!text.trim()||text.length>16000)throw Error('Message must contain 1–16000 characters.');
  if(body.image&&c.hybrid)throw Error('Image attachments currently require Gemini reasoning.');
  if(c.communicationFirst){if(!c.inputDone&&c.turnBuffer.text.trim()&&!c.turnBuffer.committed)throw Error('Please finish or interrupt the current spoken message before sending text.');if(body.image)throw Error('This communication checkpoint accepts text and speech; image interpretation is not connected.');if(c.inputDone){c.inputTurn++;c.turnBuffer=new TranscriptTurn(c.inputTurn);}c.inputDone=false;c.input=text;c.turnBuffer.update(text,{mode:'replace'});this.emitTo(c,{type:'transcript',role:'user',text});this.finishCommunication(c).catch(()=>{});return {sent:true};}
  const parts=[{text}];if(body.image){if(!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(body.image)||body.image.length>2800000)throw Error('Use a PNG or JPEG image up to 2 MB.');const [meta,data]=body.image.split(',');parts.push({inlineData:{mimeType:meta.slice(5).split(';')[0],data}});}
  c.input=text;c.inputDone=false;c.inputTurn++;c.actionReceipt=null;c.responseEvidence=[];c.statusReport=null;c.approvedSpeech=null;c.replyText='';c.replyAudio=[];c.replyBytes=0;c.receiptDelivery=null;this.emitTo(c,{type:'transcript',role:'user',text});
  const originTurn=c.inputTurn;audit('turn.input',{session_id:c.id,chat_id:c.chat_id,turn_id:originTurn,input_chars:text.length,input_fingerprint:fingerprint(text)});
  if(!c.hybrid){c.inputChain=c.inputChain.then(()=>this.request('POST',`/live/${c.id}/input`,{text:text,turn_id:originTurn}).then(r=>{const stale=this.current!==c||c.closed||c.inputTurn!==originTurn;audit('turn.context',{session_id:c.id,chat_id:c.chat_id,turn_id:originTurn,stale,status_only:!!r.status_report,context_chars:JSON.stringify(r.task_brief||{}).length,context_fingerprint:fingerprint(r.task_brief),context_sections:Object.keys(r.task_brief||{})});if(!stale)c.statusReport=r.status_report||null;return r;})).catch(()=>{});this.armInputWatchdog(c);}
  this.send(c,{clientContent:{turns:[{role:'user',parts}],turnComplete:true}});return {sent:true};
 }
 emitTo(c,event){if(this.current===c&&!c.closed){if(event.type==='pipeline')c.phase=event.stage;this.emit(event);}}
 send(c,value){if(!c.closed&&c.ready&&c.ws.readyState===1)c.ws.send(JSON.stringify(value));}
 fail(c,message){if(c.closed||this.current!==c)return;trace('session.error',{phase:c.phase||'Voice input'});this.emitTo(c,{type:'error',message});c.reject?.(message);this.stop('fatal-error').catch(()=>{});}
 async message(c,event){
  if(c.closed||this.current!==c)return;
  const message=JSON.parse(typeof event.data==='string'?event.data:await event.data.text());
  if(message.error){this.fail(c,'Gemini rejected the session. Check key permissions, the Live model ID and available quota.');return;}
  if(message.setupComplete){trace('session.ready');c.ready=true;c.resolve?.();this.emitTo(c,{type:'ready'});if(!c.hybrid&&!c.communicationFirst&&this.store.screen&&this.store.screenStream&&this.captureScreen){c.screenTimer=setInterval(()=>this.streamScreen(c),2000);this.streamScreen(c);this.emitTo(c,{type:'notice',message:'Live screen sharing is enabled: one snapshot every 2 seconds.'});}}
  if(this.probeOnly)return;
  if(c.communicationFirst){await this.communicationMessage(c,message);return;}
  const content=message.serverContent;
  if(content){
   // The phase watchdog is absolute; silent packets must not extend it.
   if(content.interrupted){c.replyText='';c.replyAudio=[];c.replyBytes=0;this.emitTo(c,{type:'interrupted'});}
   if(content.inputTranscription?.text&&!c.deliveryActive){trace('input.transcript',{characters:content.inputTranscription.text.length});
    if(c.inputDone){c.receiptVoiceCancel?.();c.receiptVoiceCancel=null;c.finalizing=false;c.input='';c.inputDone=false;c.inputTurn++;c.pendingOutcome=null;c.actionReceipt=null;c.responseEvidence=[];c.statusReport=null;c.approvedSpeech=null;c.replyText='';c.replyAudio=[];c.replyBytes=0;c.receiptDelivery=null;}
    c.input=(c.input+content.inputTranscription.text).slice(-16000);
    const transcript=c.input||' ',turn=c.inputTurn;audit('turn.input',{session_id:c.id,chat_id:c.chat_id,turn_id:turn,input_chars:transcript.length,input_fingerprint:fingerprint(transcript)});
    if(!c.hybrid&&!c.inputTimer)this.armInputWatchdog(c);
    if(!c.hybrid)c.inputChain=c.inputChain.then(()=>this.request('POST',`/live/${c.id}/input`,{text:transcript,turn_id:turn}).then(r=>{const stale=this.current!==c||c.closed||c.inputTurn!==turn;audit('turn.context',{session_id:c.id,chat_id:c.chat_id,turn_id:turn,stale,status_only:!!r.status_report,context_chars:JSON.stringify(r.task_brief||{}).length,context_fingerprint:fingerprint(r.task_brief),context_sections:Object.keys(r.task_brief||{})});if(!stale)c.statusReport=r.status_report||null;return r;})).catch(()=>{});
    if(c.hybrid){c.progressAllowed=false;this.emitTo(c,{type:'pipeline',stage:'Gemini voice input',model:this.store.model});}
    this.emitTo(c,{type:'transcript',role:'user',text:content.inputTranscription.text});
   }
   if(c.hybrid&&c.deliveryActive&&(content.outputTranscription?.text||content.modelTurn?.parts?.some(p=>p.inlineData?.data||p.text)))this.armVoiceWatchdog(c);
   if(content.outputTranscription?.text){if(!c.hybrid)c.replyText=(c.replyText||'')+content.outputTranscription.text;else if(c.progressAllowed)this.emitTo(c,{type:'transcript',role:'assistant',text:content.outputTranscription.text});}
   for(const part of content.modelTurn?.parts||[]){
    if((!c.hybrid||c.progressAllowed)&&part.inlineData?.mimeType?.startsWith('audio/pcm')){if(c.hybrid)this.emitTo(c,{type:'audio',data:part.inlineData.data});else {c.replyBytes=(c.replyBytes||0)+part.inlineData.data.length;if(c.replyBytes<1600000)(c.replyAudio||=[]).push(part.inlineData.data);}}
    else if((!c.hybrid||c.progressAllowed)&&part.text&&!part.thought&&!content.outputTranscription){if(!c.hybrid)c.replyText=(c.replyText||'')+part.text;else this.emitTo(c,{type:'transcript',role:'assistant',text:part.text});}
   }
   if(content.turnComplete&&!c.hybrid&&!c.toolsPending&&!message.toolCall){
    if(c.finalizedTurn===c.inputTurn)return;
    await c.inputChain;
    const turn=c.inputTurn,expected=finalReceipt(c);clearTimeout(c.inputTimer);c.inputTimer=null;c.finalizing=true;
    if(expected&&this.verbalize)this.emitTo(c,{type:'pipeline',stage:'Checking the result before replying',model:this.store.model});
    const phrasing=await (this.verbalize||(({expected,candidate})=>({text:expected||candidate,source:expected?'evidence_fallback':'model'})))({key:this.store.key,input:c.input,candidate:c.replyText||'',expected,evidence:c.responseEvidence||[],language:this.store.language||'English'});
    if(this.current!==c||c.closed||c.inputTurn!==turn)return;
    const text=phrasing.text||'';trace('reply.verbalization_checked',{source:phrasing.source,reason:phrasing.reason,turn});audit('reply.verbalization_checked',{session_id:c.id,turn_id:turn,receipt_source:phrasing.source,error_code:phrasing.reason});
    audit('reply.selected',{session_id:c.id,chat_id:c.chat_id,turn_id:turn,manifest_id:c.manifest_id,receipt_override:!!expected,receipt_source:c.statusReport?'status_report':c.actionReceipt?'tool_receipt':expected?'claim_guard':'model',reply_chars:text.length,reply_fingerprint:fingerprint(text)});
    c.finalizedTurn=turn;c.inputDone=true;c.finalizing=true;clearTimeout(c.inputTimer);c.inputTimer=null;
    this.emitTo(c,{type:'transcript',role:'assistant',text});
    const spoken=['supported_model_wording','grounded_rewrite'].includes(phrasing.source)?text:c.actionReceipt?.speechText||text;c.approvedSpeech=spoken;c.approvedSpeechTurn=c.inputTurn;
    const originalAudioSafe=c.replyAudio?.length&&c.replyBytes<1600000&&matching(c.replyText,spoken);
    if(originalAudioSafe){for(const data of c.replyAudio)this.emitTo(c,{type:'audio',data});}
    else if(text&&c.receiptAudio!==false){
     this.emitTo(c,{type:'replyPending'});
     try{const audio=await receiptVoice({WebSocketImpl:this.WebSocketImpl,key:this.store.key,model:this.store.model,voiceName:this.store.voiceName,language:this.store.language,text:spoken,verifyTranscript:this.speechVerifier,onCancel:cancel=>{c.receiptVoiceCancel=cancel;}});
      if(this.current!==c||c.closed||c.inputTurn!==turn)return;
      for(const data of audio)this.emitTo(c,{type:'audio',data});
     }catch(error){if(this.current===c&&!c.closed&&c.inputTurn===turn){audit('voice.failure',{session_id:c.id,chat_id:c.chat_id,turn_id:turn,error_code:error.code||'VOICE_UNKNOWN',first_voice_failure:true});trace('reply.voice_unavailable',{reason:String(error.message||'Voice generation failed').slice(0,180),code:error.code||'VOICE_UNKNOWN',turn});this.emitTo(c,{type:'voiceUnavailable',code:error.code||'VOICE_UNKNOWN',message:'I couldn’t play the voice reply this time. Your result is above, and you can keep chatting.'});}}
     finally{if(c.inputTurn===turn){c.receiptVoiceCancel=null;c.finalizing=false;}}
    }
    if(this.current!==c||c.closed||c.inputTurn!==turn)return;
    c.finalizing=false;c.replyText='';c.replyAudio=[];c.replyBytes=0;
   }
   if(content.turnComplete){trace('reply.turn_complete',{toolsPending:c.toolsPending||0,hybrid:c.hybrid});if(!c.hybrid&&c.toolsPending&&!message.toolCall){this.emitTo(c,{type:'turnComplete',interim:true});return;}clearTimeout(c.inputTimer);c.deliveryActive=false;if(c.hybrid)c.progressAllowed=false;c.voiceIdle=true;clearTimeout(c.voiceTimer);if(c.hybrid&&c.pendingReply){this.emitTo(c,{type:'turnComplete',interim:true});this.flushDelivery(c);return;}if(c.hybrid&&c.deliveryQueue?.length){this.emitTo(c,{type:'turnComplete',interim:true});this.flushDelivery(c);return;}if(c.hybrid&&c.input.trim()&&c.delegatedTurn!==c.inputTurn){this.emitTo(c,{type:'notice',message:'Completing the ChatGPT handoff from your received transcript…'});await this.message(c,{data:JSON.stringify({toolCall:{functionCalls:[{id:'local-delegate-'+c.inputTurn,name:'reason_with_chatgpt',_local:true}]}})});return;}c.inputDone=true;c.phase='Awaiting next owner input';this.emitTo(c,{type:'turnComplete'});}
  }
  if(message.toolCallCancellation){for(const id of message.toolCallCancellation.ids||[])c.cancelled.add(id);if(c.hybrid)this.stop().catch(()=>{});else this.request('POST',`/live/${c.id}/cancel`).catch(()=>{});}
  if(message.toolCall){
   clearTimeout(c.inputTimer);if(!c.hybrid)c.toolsPending=(c.toolsPending||0)+(message.toolCall.functionCalls||[]).length;
   for(const fc of message.toolCall.functionCalls||[]){
    const originTurn=c.inputTurn;audit('tool.requested',{session_id:c.id,chat_id:c.chat_id,turn_id:originTurn,call_id:fc.id,tool:fc.name,argument_keys:Object.keys(fc.args||{})});
    c.chain=c.chain.then(async()=>{
     if(c.closed||c.cancelled.has(fc.id)||c.seen.has(fc.id))return;c.seen.add(fc.id);const toolStarted=Date.now();trace('tool.started',{sessionId:c.id,callId:fc.id,turn:c.inputTurn,name:fc.name,steps:(fc.args?.steps||[]).map(x=>x.tool)});this.emitTo(c,{type:'pipeline',stage:'Running requested tool',model:fc.name});
     if(c.seen.size>200){this.fail(c,'Session tool limit reached. Start a new session.');return;}
     let result;
     if(c.hybrid){
      if(fc.name!=='reason_with_chatgpt'){this.fail(c,'Unexpected tool in combined mode.');return;}
      const input=c.input.trim();if(!input){this.fail(c,'No owner transcript received. Start a new session and repeat.');return;}
      if(c.pendingReply||c.delegatedTurn===c.inputTurn){this.send(c,{toolResponse:{functionResponses:[{id:fc.id,name:fc.name,response:{pending:!!c.pendingReply,reply:c.pendingReply?undefined:c.lastReply,instruction:'Do not call tools again. Wait quietly if pending.'}}]}});return;}
      c.inputBlocked=true;c.delegatedTurn=c.inputTurn;c.progressAllowed=false;c.voiceIdle=false;c.progressAnnounced=false;c.deliveryQueue=[];
      this.emitTo(c,{type:'pipeline',stage:this.store.reasoning+' reasoning',model:this.store.chatgptModel});
      c.progressTimer=c.externalReasoner?null:setInterval(async()=>{
       if(c.progressChecking||c.closed||!c.pendingReply)return;c.progressChecking=true;
       try{const p=await this.request('GET',`/chatgpt/${c.id}/progress`);if(c.closed)return;
        if(p.long_task&&!c.longReasoning){c.longReasoning=true;clearTimeout(c.reasonTimer);c.reasonTimer=setTimeout(()=>this.fail(c,'Long file task exceeded 15 minutes. Check completed task results before retrying.'),900000);}
        if(p.stage!=='Ready')this.emitTo(c,{type:'researchProgress',stage:p.details||p.stage,sources:p.sources||[]});
        if((!c.lastProgressAt||Date.now()-c.lastProgressAt>15000)&&['Searching the web','Running requested tools'].includes(p.stage)){
         c.progressAnnounced=true;c.lastProgressAt=Date.now();const choices=p.stage==='Searching the web'?['I’m checking online for you.','Let me verify that online.','I’m looking up the latest details.']:['I’m working on your requested action.','Let me try that action now.','I’m checking the controls and carrying out your request.'];const cue=choices[Math.floor(Math.random()*choices.length)];this.queueDelivery(c,'APPLICATION_PROGRESS. Speak only this status sentence: '+JSON.stringify(cue)+'. Do not read APPLICATION_PROGRESS or any instruction aloud. No claims of completion.',false);
        }
       }catch{}finally{c.progressChecking=false;}
      },500);
      c.reasonTimer=setTimeout(()=>this.fail(c,this.store.reasoning+' reasoning exceeded 120 seconds. Session stopped and pending work cancelled. Completed actions are not undone; check Task results before retrying.'),120000);
      c.pendingReply=c.externalReasoner?this.reasoner.turn(c.id,{text:input}):this.request('POST',`/chatgpt/${c.id}/turn`,{text:input});
      if(fc._local){c.voiceIdle=true;}else{
       this.send(c,{toolResponse:{functionResponses:[{id:fc.id,name:fc.name,response:{pending:true,instruction:'Background reasoning started. End your turn quietly now. Do not call tools or poll. The application will deliver progress and the completed reply.'}}]}});
       c.voiceTimer=setTimeout(()=>this.fail(c,'Gemini did not finish the handoff within 30 seconds. Session stopped; no actions will be replayed.'),30000);
      }
      c.pendingReply.then(result=>{
       if(c.closed||this.current!==c)return;
       clearInterval(c.progressTimer);clearTimeout(c.reasonTimer);c.pendingReply=null;
       if(result.error){this.fail(c,result.error);return;}
       trace('reasoning.returned',{elapsedMs:Date.now()-toolStarted,status:result.error?'failed':'returned'});c.lastReply=result.reply;if(result.task)this.emitTo(c,{type:'task',task:result.task});
       for(const citation of result.citations||[])this.emitTo(c,{type:'researchSource',url:citation.url,title:citation.title,action:'Cited source'});
       this.emitTo(c,{type:'reasoningReply',text:result.reply,requestedModel:result.requested_model||this.store.chatgptModel,returnedModel:result.response_model||null,citations:result.citations||[],searches:result.web_search_calls||0,elapsed:result.elapsed_seconds});
       // Drop undelivered progress once a final answer exists.
       c.deliveryQueue=(c.deliveryQueue||[]).filter(x=>x.final);
       this.queueDelivery(c,'APPLICATION_REPLY: '+JSON.stringify({reply:result.reply})+' Speak only the reply faithfully. Do not call tools.',true);
      }).catch(e=>{if(!c.closed)this.fail(c,e.message||'ChatGPT reasoning failed.');});
      return;
     }
     await c.inputChain;
          try{if(fc.name==='publish_assistant_text'){result={conversation_gate:true,status:'conversation_only',next_step:'Separate text publishing is not available in this conversation. Answer the owner question directly in normal text and speech. Do not say an answer was sent elsewhere.'};}else if(fc.name==='screen_snapshot'&&(!c.turnDecision||c.turnDecision.turn!==originTurn||c.turnDecision.kind!=='action')){result={conversation_gate:true,status:'decision_required',errorCode:'TURN_INTENT_REQUIRED',next_step:'Classify the current owner turn before requesting a screen snapshot; capability questions do not authorize this tool.'};}else if(fc.name==='screen_snapshot'){if(!this.store.screen||!this.captureScreen)throw Error('Enable screen snapshots in settings before starting the session.');if(c.lastScreen&&Date.now()-c.lastScreen<1100)throw Error('Wait a moment before requesting another snapshot.');const screen=await this.captureScreen();if(c.closed||this.current!==c)return;c.lastScreen=Date.now();await this.sendFrame(c,screen.data);result={status:'completed',saved:false,snapshot_sent:true,captured_at:new Date().toISOString(),cursor:screen.cursor,note:'Ephemeral observation only; no file saved. Use capture_screenshot to save. One snapshot, not continuous screen observation. No cursor movement or typing history is observed.'};this.emitTo(c,{type:'screenStatus',at:new Date().toISOString(),message:'Requested screen frame sent'});}else{let args=fc.args||{};if(fc.name==='confirm_site_interaction'){await c.inputChain;const context=await this.request('GET',`/live/${c.id}/site-approval-context`);let decision;try{decision=await this.approval(this.store.key,context);}catch{trace('permission.interpretation_unavailable',{code:'CONSENT_INTERPRETER_UNAVAILABLE',turn:originTurn});}if(c.closed||this.current!==c||c.inputTurn!==originTurn)return;if(decision)await this.request('POST',`/live/${c.id}/site-approval-decision`,{request_id:context.task_id,revision:context.revision,intent:decision.intent});}if(fc.name==='approve_plan'){this.emitTo(c,{type:'notice',message:'Checking your confirmation…'});await c.inputChain;const context=await this.request('GET',`/live/${c.id}/approval-context`);args=await this.approval(this.store.key,context);if(c.closed||this.current!==c)return;}this.emitTo(c,fc.name==='wait_browser_result'?{type:'pipeline',stage:'Waiting for website results',model:this.store.model}:{type:'notice',message:'Starting '+fc.name.replaceAll('_',' ')+'…'});result=null;const longFile=['execute_file_action','execute_chrome_relocation'].includes(fc.name);c.toolProgress=setInterval(async()=>{try{const p=await this.request('GET','/task-progress');this.emitTo(c,{type:'notice',message:p.chrome_relocation?.stage|| (p.file?.stage?`${p.file.action}: file ${p.file.current} of ${p.file.total}`:'The requested tool is still running.')});}catch{}},5000);c.toolTimer=setTimeout(()=>this.fail(c,'The local tool exceeded its time limit. Pending work was cancelled; check Task results before retrying. Actions were not replayed.'),longFile?930000:90000);result=await this.request('POST',`/live/${c.id}/tool`,{call_id:fc.id,name:fc.name,args});}}catch(e){result={errorCode:e.code||(/^([A-Z_]+):/.exec(e.message||'')||[])[1]||'TOOL_FAILED',error:String(e.message||'Local action rejected').split(this.store.key||'\0').join('[redacted]').slice(0,1500)};}
     if(fc.name==='inspect_browser_vision'&&result.artifact?.path&&this.captureImage){try{const image=await this.captureImage(result.artifact.path);result.image_sent=await this.sendFrame(c,image.data);}catch{result.image_sent=false;result.note='Image delivery failed; do not claim visual interpretation.';}}
     if(result.task?.status==='completed'&&this.store.screen&&this.captureScreen){try{const frame=await this.captureScreen();await this.sendFrame(c,frame.data);this.emitTo(c,{type:'screenStatus',at:new Date().toISOString(),message:'Screen updated after action'});}catch{this.emitTo(c,{type:'notice',message:'Action completed, but the follow-up screen capture failed.'});}}
     if(result.task){for(const entry of result.task.log||[]){if(entry.status==='completed'&&entry.tool==='image.inspect'&&entry.output?.image_path){if(!this.captureImage)throw Error('Image inspection unavailable.');try{const image=await this.captureImage(entry.output.image_path);if(c.closed||this.current!==c)return;entry.output.image_sent=await this.sendFrame(c,image.data);entry.output.note='Use the supplied image for visual interpretation, not the filename.';}catch{entry.output.image_sent=false;entry.output.note='Image decoding or sending failed. No image was provided; do not claim to see its content.';}}}this.emitTo(c,{type:'task',task:result.task});}
     for(const source of result.activity_sources||[])this.emitTo(c,{type:'researchSource',...source});
     audit('tool.outcome',{session_id:c.id,chat_id:c.chat_id,turn_id:originTurn,call_id:fc.id,tool:fc.name,argument_keys:Object.keys(fc.args||{}),task_id:result.task?.id,operation_id:result.operation_id,action_ids:(result.task?.log||[]).map(x=>x.action_id).filter(Boolean),status:result.task?.status||result.status||'returned',error_code:result.errorCode,evidence_keys:Object.keys(result.evidence||{}),verified:result.verified,requested_satisfied:result.requested_satisfied});
     if(fc.name==='classify_owner_turn'&&result.status==='classified'&&c.inputTurn===originTurn)c.turnDecision={turn:originTurn,kind:result.kind};
     (c.responseEvidence||=[]).push({tool:fc.name,status:result.status||result.task?.status,verified:result.verified,requested_satisfied:result.requested_satisfied,errorCode:result.errorCode,evidence:result.evidence?{kind:result.evidence.kind}:undefined,selected_tab:result.selected_tab?{title:result.selected_tab.title,url:result.selected_tab.url}:undefined});c.responseEvidence=c.responseEvidence.slice(-8);
     if(result.errorCode==='ADAPTER_UPDATE_REQUIRED')trace('browser.compatibility',{extensionVersion:result.extension_version||'not_advertised',requiredPermissionProtocol:result.required_permission_protocol||1,code:result.errorCode,turn:originTurn});
     const report=receipt(fc.name,result);if(report)audit('receipt.selected',{session_id:c.id,chat_id:c.chat_id,turn_id:originTurn,call_id:fc.id,tool:fc.name,task_id:result.task?.id,operation_id:result.operation_id,receipt_source:report.observationOnly?'observation':report.question?'question':'action_inference',effect_inference:'legacy_name_rule',reply_fingerprint:fingerprint(report.message)});if(report)c.actionReceipt=merge(c.actionReceipt,report);
     if(['revise_browser_form','reload_and_retry_form','reload_browser_tab','fill_desktop_window'].includes(fc.name)){c.pendingOutcome=outcome(result,c.inputTurn);if(c.pendingOutcome)this.emitTo(c,{type:'notice',message:c.pendingOutcome.message});}
     for(const entry of result.task?.log||[])trace('action.result',{taskId:result.task?.id,actionId:entry.action_id,tool:entry.tool,status:entry.status,errorCode:entry.error_code||undefined,...(entry.tool==='chrome.read'&&entry.status==='completed'?{characters:entry.output?.content?.text?.length||0,scope:entry.output?.content?.scope||'page',truncated:entry.output?.content?.truncated===true}: {})});trace('tool.returned',{sessionId:c.id,callId:fc.id,artifactId:result.artifact?.artifact_id,name:fc.name,status:result.task?.status||result.status||(result.error?'failed':'returned'),errorCode:result.errorCode||result.task?.error_code||undefined,elapsedMs:Date.now()-toolStarted});this.emitTo(c,{type:'toolStatus',name:fc.name,status:result.task?.status||result.status||(result.error?'failed':'returned'),error:result.error?(result.message||result.error):(result.task?.error||null)});clearInterval(c.toolProgress);clearTimeout(c.toolTimer);if(c.closed||this.current!==c)return;c.toolsPending=Math.max(0,(c.toolsPending||1)-1);this.armInputWatchdog(c);
     this.emitTo(c,{type:'pipeline',stage:'Waiting for Gemini after tool result',model:this.store.model});trace('tool.response_sent',{name:fc.name});if(!c.cancelled.has(fc.id))this.send(c,{toolResponse:{functionResponses:[{id:fc.id,name:fc.name,response:{result:{...toolSummary(result),instruction:fc.name==='publish_assistant_text'?'Answer the current owner question naturally in the selected reply language. Text delivery is not a PC action; do not replace the answer with a verification or dispatch acknowledgement. Do not read code aloud or claim any PC action from text delivery.':result.errorCode==='INTENT_REQUIRED'?'Call record_task_intent for the current owner turn, then continue the requested action without asking routine approval.':result.next_step?result.next_step:result.interaction_state==='waiting_for_owner'?'Ask the returned question once, then end this turn and wait.':result.interaction_state==='blocked'||result.interaction_state==='uncertain'?'Explain the practical problem once in warm, plain language. Do not recite technical codes or repeat field values. End this turn without an automatic retry.':'Answer the owner naturally in the selected reply language, grounded only in this outcome. Mention the requested destination/control when evidenced. Explain a permission or other blocker specifically. Do not recite status codes, invent success, or use report_browser_result to answer general knowledge questions.'}}}]}});
    }).catch(()=>this.fail(c,'Local action handling failed. End and reconnect.'));
   }
  }
  if(message.goAway)this.emitTo(c,{type:'notice',message:'Gemini will end this session soon. End and start a new session; tasks will not be replayed.'});
 }
 queueDelivery(c,text,final){if(c.closed||this.current!==c)return;(c.deliveryQueue||=[]).push({text,final});this.flushDelivery(c);}
 flushDelivery(c){if(c.closed||!c.voiceIdle||!c.deliveryQueue?.length)return;
  const item=c.deliveryQueue.shift();c.voiceIdle=false;c.progressAllowed=true;c.deliveryActive=true;
  if(item.final)this.emitTo(c,{type:'pipeline',stage:'Gemini voice playback',model:this.store.model});
  this.send(c,{realtimeInput:{text:item.text}});
  this.armVoiceWatchdog(c);
 }
 armVoiceWatchdog(c){clearTimeout(c.voiceTimer);c.voiceTimer=setTimeout(()=>this.fail(c,'Gemini produced no reply activity for 60 seconds. Session stopped; completed text and task results remain available. Actions were not replayed.'),60000);}
 armInputWatchdog(c){clearTimeout(c.inputTimer);const originTurn=c.inputTurn;const timer=setTimeout(()=>{
  if(c.inputTimer!==timer)return;
  c.inputTimer=null;
  if(c.inputTurn!==originTurn)return;
  if(c.communicationFirst&&!c.closed&&this.current===c){if(c.finalizing||c.communicationPending||c.inputDone||!c.turnBuffer?.text.trim())return;c.turnBuffer=new TranscriptTurn(c.inputTurn);this.publishCommunication(c,{reply:communicationFallback(this.store.language,'unclear'),error_code:'TRANSCRIPT_NOT_FINAL'},c.inputTurn).catch(()=>{});return;}
  if(!c.closed&&this.current===c&&(c.inputDone||!String(c.input||'').trim())&&!c.finalizing&&!c.toolsPending&&!c.pendingReply){trace('input.no_transcript',{turn:originTurn});this.emitTo(c,{type:'inputRecovery',code:'NO_NEW_TRANSCRIPT',message:'I did not receive a new transcript. Please say that again; the session is still connected.'});return;}
  if(c.closed||this.current!==c||c.toolsPending||c.pendingReply)return;
  if(!c.hybrid&&this.recoverStalls){this.recoverStalledTurn(c).catch(()=>this.fail(this.current||c,'Voice recovery could not reconnect. Your task record is retained; no action was repeated.'));return;}
  trace('reply.inactivity',{action:'stop-stalled-connection-no-replay',phase:c.phase||'Voice input'});
  this.emitTo(c,{type:'notice',message:'Gemini did not finish this reply within 30 seconds. The connection is being stopped. No actions were replayed; check Task results before repeating a command.'});
  this.fail(c,'The voice reply did not finish within 30 seconds. Reconnect voice to continue. Check Task results before repeating an action; nothing was replayed.');
 },30000);c.inputTimer=timer;}
 async recoverStalledTurn(c){
  if(c.closed||this.current!==c||c.recovering)return;c.recovering=true;c.finalizing=true;
  trace('reply.inactivity',{action:'retire-stalled-turn-no-replay',turn:c.inputTurn,phase:c.phase||'Voice input'});
  const text=c.actionReceipt?.message||'I couldn’t finish answering that request. Your question is still in this chat. I’m reconnecting voice without repeating any PC action.';
  this.emitTo(c,{type:'transcript',role:'assistant',text});this.emitTo(c,{type:'replyPending'});
  const receiptAudio=c.receiptAudio;await this.stop('stalled-turn-recovery',false);
  await this.start();if(this.current){this.current.receiptAudio=receiptAudio;this.emitTo(this.current,{type:'inputRecovery',code:'VOICE_RECONNECTED',message:'Voice is reconnected. The previous request was not repeated; its text and task record are retained.'});}
 }
 pause(){const c=this.current;if(c?.ready){c.inputBlocked=true;trace('microphone.paused',{reason:'reply-playback'});}}
 async sendFrame(c,data){
  c.frameChain=(c.frameChain||Promise.resolve()).catch(()=>{}).then(async()=>{
   const wait=Math.max(0,1100-(Date.now()-(c.lastFrame||0)));
   if(wait)await new Promise(r=>setTimeout(r,wait));
   if(c.closed||this.current!==c)return false;
   if(c.ws.bufferedAmount>512000)throw Error('Visual frame could not be sent due to network backlog.');
   this.send(c,{realtimeInput:{video:{mimeType:'image/jpeg',data}}});c.lastFrame=Date.now();return true;
  });return c.frameChain;
 }
 async communicationMessage(c,message){
  if(message.toolCall){trace('communication.tool_blocked',{turn:c.inputTurn});return;}
  const content=message.serverContent;if(!content)return;
  if(content.interrupted&&c.communicationPending){c.communicationAbort?.abort();c.receiptVoiceCancel?.();c.inputTurn++;c.turnBuffer=new TranscriptTurn(c.inputTurn);c.communicationPending=false;c.finalizing=false;c.inputBlocked=false;c.inputDone=false;c.input='';this.emitTo(c,{type:'interrupted'});}
  if(content.interimInputTranscription?.text&&!c.communicationPending&&!c.finalizing){c.turnBuffer.update(content.interimInputTranscription.text,{interim:true});this.emitTo(c,{type:'transcriptPreview',text:content.interimInputTranscription.text});}
  if(content.inputTranscription?.text&&!c.communicationPending&&!c.finalizing){
   if(c.inputDone){c.inputTurn++;c.turnBuffer=new TranscriptTurn(c.inputTurn);c.inputDone=false;}
   c.turnBuffer.update(content.inputTranscription.text);c.input=c.turnBuffer.text;
   trace('input.transcript',{characters:content.inputTranscription.text.length});
   this.emitTo(c,{type:'transcript',role:'user',text:content.inputTranscription.text});this.armInputWatchdog(c);
  }
  if(content.turnComplete)await this.finishCommunication(c);
 }
 async finishCommunication(c){
  if(this.current!==c||c.closed||c.communicationPending||c.finalizing)return;
  if(c.turnBuffer.overflow){clearTimeout(c.inputTimer);await this.publishCommunication(c,{reply:communicationFallback(this.store.language,'unclear'),error_code:'TRANSCRIPT_TOO_LONG'},c.inputTurn);return;}
  const committed=c.turnBuffer.commit();if(!committed)return;
  const turn=c.inputTurn;audit('communication.input',{session_id:c.id,chat_id:c.chat_id,origin_turn_id:turn,input_chars:committed.text.length,input_fingerprint:fingerprint(committed.text),provider:'gemini',model:this.store.conversationModel||DEFAULT_CONVERSATION_MODEL,scope:'communication_only'});clearTimeout(c.inputTimer);c.communicationPending=true;c.finalizing=true;c.inputBlocked=true;c.communicationAbort=new AbortController();
  this.emitTo(c,{type:'pipeline',stage:'Communication reasoning',model:this.store.conversationModel||DEFAULT_CONVERSATION_MODEL});
  let result;try{result=await this.conversationController.turn({key:this.store.key,model:this.store.conversationModel||DEFAULT_CONVERSATION_MODEL,input:committed.text,history:c.communicationHistory,language:this.store.language||'English',signal:c.communicationAbort.signal,onStage:stage=>{if(this.current===c&&c.inputTurn===turn)this.emitTo(c,{type:'pipeline',stage,model:this.store.conversationModel||DEFAULT_CONVERSATION_MODEL});}});}catch{result={reply:communicationFallback(this.store.language),error_code:'CONVERSATION_INTERRUPTED'};}
  if(this.current!==c||c.closed||c.inputTurn!==turn)return;
  audit('communication.decision',{session_id:c.id,chat_id:c.chat_id,origin_turn_id:turn,status:result.error_code?'failed':'returned',error_code:result.error_code,provider:'gemini',model:this.store.conversationModel||DEFAULT_CONVERSATION_MODEL,reply_chars:result.reply?.length||0});c.lastProposal=result.proposal||null;trace('communication.decision',{turn,intent:result.intent||'unclear',access:result.access||'none',executed:false,errorCode:result.error_code,reviewReason:result.review_reason,reviewRepaired:result.review_repaired===true});
  c.communicationHistory=[...c.communicationHistory,{role:'user',text:committed.text},{role:'assistant',text:result.reply}].slice(-24);
  await this.publishCommunication(c,result,turn);
 }
 async publishCommunication(c,result,turn){
  if(this.current!==c||c.closed||c.inputTurn!==turn)return;
  c.finalizing=true;c.inputBlocked=true;c.approvedSpeech=result.reply;c.approvedSpeechTurn=turn;
  audit('communication.text_published',{session_id:c.id,chat_id:c.chat_id,origin_turn_id:turn,reply_chars:result.reply?.length||0,reply_fingerprint:fingerprint(result.reply),receipt_source:result.error_code?'application_error':'conversation_model'});this.emitTo(c,{type:'transcript',role:'assistant',text:result.reply});
  if(c.receiptAudio!==false){this.emitTo(c,{type:'replyPending'});try{
   const audio=await receiptVoice({WebSocketImpl:this.WebSocketImpl,key:this.store.key,model:this.store.model,voiceName:this.store.voiceName,language:this.store.language,text:result.reply,verifyTranscript:this.speechVerifier,onCancel:cancel=>{c.receiptVoiceCancel=cancel;}});
   if(this.current!==c||c.closed||c.inputTurn!==turn)return;for(const data of audio)this.emitTo(c,{type:'audio',data});
  }catch(error){if(this.current===c&&!c.closed&&c.inputTurn===turn)this.emitTo(c,{type:'voiceUnavailable',code:error.code||'VOICE_UNAVAILABLE',message:'The reply is in the chat, but I could not play it. You can continue the conversation.'});}}
  if(this.current!==c||c.closed||c.inputTurn!==turn)return;
  audit('communication.turn_complete',{session_id:c.id,chat_id:c.chat_id,origin_turn_id:turn,status:'completed',scope:'delivery_lifecycle_only'});c.receiptVoiceCancel=null;c.communicationPending=false;c.finalizing=false;c.inputDone=true;c.inputBlocked=false;c.phase='Awaiting next owner input';this.emitTo(c,{type:'turnComplete'});
 }
 interruptCommunication(){const c=this.current;if(!c?.communicationFirst)return {interrupted:false};c.communicationAbort?.abort();c.receiptVoiceCancel?.();clearTimeout(c.inputTimer);c.inputTurn++;c.turnBuffer=new TranscriptTurn(c.inputTurn);c.input='';c.inputDone=false;c.communicationPending=false;c.finalizing=false;c.inputBlocked=false;this.emitTo(c,{type:'interrupted'});this.emitTo(c,{type:'turnComplete'});return {interrupted:true};}
 async streamScreen(c){
  if(c.closed||this.current!==c||c.capturing||c.ws.bufferedAmount>512000)return;
  c.capturing=true;try{const frame=await this.captureScreen();if(c.closed||this.current!==c)return;await this.sendFrame(c,frame.data);this.emitTo(c,{type:'screenStatus',at:new Date().toISOString(),message:'Screen frame sent'});}catch{clearInterval(c.screenTimer);this.emitTo(c,{type:'notice',message:'Live screen capture stopped. End the session and check desktop access.'});}finally{c.capturing=false;}
 }
 audio(bytes){const c=this.current;if(!c?.ready||c.closed||c.inputBlocked)return;if(!Array.isArray(bytes)||bytes.length>6400||bytes.length%2||bytes.some(x=>!Number.isInteger(x)||x<0||x>255))throw Error('Invalid PCM audio.');
  if(c.ws.bufferedAmount>512000){this.fail(c,'Network is too slow for live audio. Session stopped to avoid an audio backlog.');return;}
  c.audioChunks=(c.audioChunks||0)+1;if(!c.forwardedSinceResume){c.forwardedSinceResume=true;trace('audio.forwarding',{bytes:bytes.length});}this.send(c,{realtimeInput:{audio:{data:Buffer.from(bytes).toString('base64'),mimeType:'audio/pcm;rate=16000'}}});
 }
 mute(){if(this.current?.ready){trace('input.ended');this.current.inputBlocked=true;this.current.audioStreamEnds=(this.current.audioStreamEnds||0)+1;if(!this.current.hybrid&&!this.current.toolsPending)this.armInputWatchdog(this.current);this.send(this.current,{realtimeInput:{audioStreamEnd:true}});}}
 unmute(){if(this.current?.ready){trace('microphone.resumed');this.current.forwardedSinceResume=false;this.current.inputBlocked=false;}}
 async retryVoice(){
  const c=this.current;
  if(!c||c.closed||c.hybrid||c.receiptAudio===false||!c.inputDone||c.toolsPending||c.finalizing||!c.approvedSpeech||c.approvedSpeechTurn!==c.inputTurn)throw Error('The latest native voice reply is not available for replay. Finish the current turn first.');
  const turn=c.inputTurn;c.finalizing=true;this.emitTo(c,{type:'replyPending'});
  try{const audio=await receiptVoice({WebSocketImpl:this.WebSocketImpl,key:this.store.key,model:this.store.model,voiceName:this.store.voiceName,language:this.store.language,text:c.approvedSpeech,verifyTranscript:this.speechVerifier,onCancel:cancel=>{c.receiptVoiceCancel=cancel;}});
   if(this.current!==c||c.closed||c.inputTurn!==turn)return {spoken:false};
   for(const data of audio)this.emitTo(c,{type:'audio',data});this.emitTo(c,{type:'voiceRecovered'});return {spoken:true};
  }catch(error){if(this.current===c&&!c.closed)this.emitTo(c,{type:'voiceUnavailable',code:error.code||'VOICE_UNKNOWN',message:'Voice is still unavailable. Your result remains in the chat, and you can keep chatting.'});return {spoken:false,errorCode:error.code||'VOICE_UNKNOWN'};
  }finally{if(this.current===c&&!c.closed&&c.inputTurn===turn){c.receiptVoiceCancel=null;c.finalizing=false;this.emitTo(c,{type:'turnComplete'});}}
 }
 async stop(reason='internal-cleanup',notify=true){this.epoch++;const c=this.current;if(!c)return;trace('session.ended',{reason});this.current=null;c.closed=true;c.communicationAbort?.abort();c.receiptVoiceCancel?.();clearInterval(c.screenTimer);clearInterval(c.progressTimer);clearInterval(c.toolProgress);clearTimeout(c.inputTimer);clearTimeout(c.toolTimer);clearTimeout(c.reasonTimer);clearTimeout(c.voiceTimer);c.deliveryQueue=[];c.reject?.('Gemini session ended.');try{c.ws?.close();}catch{}
  if(!c.communicationFirst)await (c.externalReasoner?this.reasoner.end():this.request('POST',`${c.hybrid?'/chatgpt':'/live'}/${c.id}/end`)).catch(()=>{});if(notify)this.emit({type:'ended'});
 }
}
module.exports={KeyStore,GeminiBridge,setup,communicationSetup,hybridSetup,DEFAULT_MODEL,toolSummary,trace};
