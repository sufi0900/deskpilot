import {prepareRecording} from './recording-audio';
// Configuration is immutable owner preference; effective routes are session-local.
export const DEFAULT_CONFIG={input:'gemini',inputLanguage:'auto',inputModel:'whisper-large-v3-turbo',reasoning:'gemini',reasoningModel:'gemini-3.1-flash-live-preview',liveModel:'gemini-3.1-flash-live-preview',conversationModel:'gemini-3.5-flash-lite',mode:'manual',output:{provider:'live',language:'Automatic',voice:'Zephyr',model:''},desktop:false,screen:false,screenStream:false,device:'',outputDevice:'',reviewTranscript:false};
export function normalizeConfig(value){const c={...DEFAULT_CONFIG,...value,output:{...DEFAULT_CONFIG.output,...value?.output}};return c;}
export function validateConfig(c){
 if(!['manual','automatic'].includes(c.mode)||!['gemini','local','groq'].includes(c.input)||!['gemini','groq','ollama','chatgpt'].includes(c.reasoning))throw Error('Select a supported input and reasoning provider.');
 if(c.reasoning==='gemini'&&c.conversationModel!==undefined&&!/^gemini-[a-z0-9.-]{1,100}$/.test(c.conversationModel))throw Error('Choose a valid conversation model.');
 if(c.reasoning==='gemini'&&c.input!=='gemini')throw Error('Gemini reasoning currently requires Gemini Live input.');
 if(c.output.provider==='live'&&c.input!=='gemini')throw Error('Original Gemini Live output requires Gemini Live input.');
 if(!['live','groq','gemini','windows','piper'].includes(c.output.provider))throw Error('Choose a supported voice output provider.');
 if(!['Automatic','English','Pakistani Urdu','Hindi'].includes(c.output.language)||!['live','piper'].includes(c.output.provider)&&c.output.language!=='English')throw Error('Choose a supported output language.');
 if(c.output.provider==='piper'){const languages={'English':'en_US-lessac-medium','Pakistani Urdu':'ur_PK-fasih-medium','Hindi':'hi_IN-rohan-medium'};if(c.output.model!=='piper-onnx'||c.output.voice!==languages[c.output.language]||!Number.isFinite(c.output.speed??1)||(c.output.speed??1)<.5||(c.output.speed??1)>2)throw Error('Choose a matching Piper voice, language and speed.');}
 if(typeof c.reasoningModel!=='string'||!c.reasoningModel.trim()||typeof c.liveModel!=='string'||!c.liveModel.trim())throw Error('Choose a reasoning model and Live input model.');
 if(!['auto','en','ur'].includes(c.inputLanguage)||!['whisper-large-v3','whisper-large-v3-turbo'].includes(c.inputModel))throw Error('Choose a supported transcription model and language.');
 if(c.input==='gemini'&&c.reviewTranscript)throw Error('Transcript review is available for Local Whisper and Groq input. Gemini Live processes speech directly.');
}
export function errorClass(error){const text=String(error?.message||error);if(/stop|cancel|AbortError/i.test(text))return 'cancelled';if(/401|403|key|unsupported|incompatible|400|404|413|invalid/i.test(text))return 'configuration';if(/429|quota|rate.limit/i.test(text))return 'quota';if(/network|connection|timed? ?out|502|503|504/i.test(text))return 'transient';return 'unknown';}
export async function prepareConfiguration(saved,call,{automatic=false,excludeGemini=false,signal}={}){
 const c=normalizeConfig(saved);validateConfig(c);const checks=[];const check=()=>{if(signal?.aborted)throw Error('Setup check stopped.');};
 // Only handshake/read-only probes. No transcript, user goal, or tool execution is sent.
 const probe=async(candidate)=>{check();try{if(candidate.output.provider==='piper'){const s=await call('GET','/speech-output/status');if(!s.piper?.voices?.some(v=>v.id===candidate.output.voice&&v.available))throw Error('Piper voice files are missing. Run Setup-Piper.ps1.');}if(candidate.input==='gemini')await call('POST','/gemini/probe',{model:candidate.liveModel,reasoning:candidate.reasoning,chatgptModel:candidate.reasoningModel,language:candidate.output.language,voiceName:candidate.output.provider==='live'?candidate.output.voice:'Zephyr',desktop:false,screen:false,screenStream:false});else{const health=await call('GET','/health');if(candidate.input==='local'&&!health.voice_ready)throw Error('Local speech recognition is not installed.');if(candidate.input==='groq'){const s=await call('GET','/provider/groq/status');if(!s.configured)throw Error('Groq transcription key is missing.');}if(candidate.reasoning!=='chatgpt')await call('POST','/provider/probe',{provider:candidate.reasoning,model:candidate.reasoningModel});else{const s=await call('GET','/chatgpt/status');if(!s.connected)throw Error('ChatGPT sign-in is required.');}}
 check();checks.push({stage:'connection',provider:candidate.input+'/'+candidate.reasoning,status:'passed',scope:'Handshake/read-only reasoning only; microphone recognition and speaker audibility require the voice check.'});return candidate;
 }catch(e){check();checks.push({stage:'connection',provider:candidate.input+'/'+candidate.reasoning,status:'failed',category:errorClass(e)});throw e;}};
 if(!automatic)return {configuration:await probe(c),checks};
 // A communication-only selection must not silently fall back to an execution-enabled provider.
 if(c.input==='gemini'&&c.reasoning==='gemini'){if(excludeGemini)throw Error('Communication foundation requires the selected Gemini connection. Choose another provider explicitly if you intend to leave this checkpoint.');return {configuration:await probe(c),checks};}
 const statuses=await Promise.allSettled([call('GET','/gemini/status'),call('GET','/provider/groq/status'),call('GET','/health')]);check();const [g,q,h]=statuses.map(r=>r.status==='fulfilled'?r.value:{});
 const candidates=[];
 if(g.configured&&!excludeGemini)candidates.push({...c,input:'gemini',reasoning:'gemini',reasoningModel:c.liveModel,reviewTranscript:false,output:{...DEFAULT_CONFIG.output,language:c.output.language}});
 const language=c.output.language;if(language==='English'){
 const inputs=[...(h.voice_ready?['local']:[]),...(q.configured?['groq']:[])];
 for(const input of inputs){if(q.configured)candidates.push({...c,input,reasoning:'groq',reasoningModel:c.reasoning==='groq'?c.reasoningModel:'openai/gpt-oss-20b',screen:false,screenStream:false,output:{provider:g.configured?'gemini':'windows',language:'English',model:'gemini-3.8-flash-tts',voice:'Kore'}});candidates.push({...c,input,reasoning:'ollama',reasoningModel:c.reasoning==='ollama'?c.reasoningModel:'qwen3:8b',screen:false,screenStream:false,output:{provider:'windows',language:'English',model:'',voice:''}});}
 }
 let last;for(const candidate of candidates){try{return {configuration:await probe(candidate),checks};}catch(e){last=e;}}
 throw Error('No compatible automatic setup connected. '+(last?.message||'Configure a provider first. Non-English output requires Gemini Live in this build.'));
}

export async function transcribeWithRecovery(bytes,c,call,onNotice=()=>{},{isCurrent=()=>true}={}){
 let audio=Array.isArray(bytes)?{bytes}:bytes;
 if(audio?.purpose!=='preview'&&c.input==='groq')audio={...audio,...await prepareRecording(audio.bytes)};
 if(!isCurrent())return {text:'',needs_repeat:true,cancelled:true};
 const purpose=audio?.purpose==='preview'?'preview':'final';
 const run=provider=>provider==='groq'?call('POST','/speech-output/transcribe',{bytes:audio?.bytes,model:c.inputModel,language:c.inputLanguage,purpose,acoustic:audio?.acoustic}):call('POST','/voice',{bytes:audio?.bytes,language:c.inputLanguage,purpose});
 try{return await run(c.input);}catch(e){
  const cls=errorClass(e);
  if(purpose==='preview'&&['quota','transient'].includes(cls))return {text:'',needs_repeat:true,reason:'Preview recognizer busy or rate-limited.',retry_after_ms:30000};
  const allowRecovery=c.mode==='automatic';
  if(c.input==='local'||!allowRecovery||!['quota','transient'].includes(cls))throw e;
  const other=c.input==='groq'?'local':'groq';if(other==='local'){if(!(await call('GET','/health')).voice_ready)throw e;}else if(!(await call('GET','/provider/groq/status')).configured)throw e;
  if(!isCurrent())return {text:'',needs_repeat:true,cancelled:true};
  onNotice('Input recovery: recognizing this recording with '+other+'. Saved input stays '+c.input+'.');return run(other);
 }
}
