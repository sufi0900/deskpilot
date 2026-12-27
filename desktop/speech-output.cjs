const {removeUnsupportedTail}=require('./transcript-quality.cjs');
let toSpokenSummary;
try{
 ({toSpokenSummary}=require('./conversation-core/voice-delivery.cjs'));
}catch{
 toSpokenSummary=(text='',{maxSentences=4,maxChars=520}={})=>{
  let s=String(text||'').replace(/```[\s\S]*?```/g,' Here is the code example shown on your screen. ').replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:)[^)]+\)/gi,'$1').replace(/https?:\/\/[^\s)>\]]+/gi,'').replace(/\(\s*(?:[a-z0-9-]+\.)+[a-z]{2,}\s*\)/gi,'').replace(/\[\d+\]/g,'').replace(/^\s*\|?[\s:-]+\|[\s|:-]*$/gm,'').replace(/\|/g,', ').replace(/^\s*#{1,6}\s+/gm,'').replace(/^\s*>\s+/gm,'').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\*([^*]+)\*/g,'$1').replace(/`([^`]+)`/g,'$1').replace(/^\s*[-*•]\s+/gm,'').replace(/\s+,/g,',').replace(/,{2,}/g,',').replace(/\n{2,}/g,'. ').replace(/\n/g,' ').replace(/\s{2,}/g,' ').trim();
  if(!s)return '';
  const sentences=s.match(/[^.!?]+[.!?]+|[^.!?]+$/g)||[s];
  const picked=[];let total=0;
  for(const raw of sentences){const seg=raw.trim();if(!seg)continue;if(picked.length>=maxSentences||(total+seg.length>maxChars&&picked.length>0))break;picked.push(seg);total+=seg.length+1;}
  const joined=picked.join(' ').trim();
  return joined.length>maxChars?joined.slice(0,maxChars-1).trimEnd()+'.':joined;
 };
}
const GROQ_VOICES=['autumn','diana','hannah','austin','daniel','troy'];
const GEMINI_VOICES=['Kore','Puck','Zephyr'];
const CATALOG={piper:{label:'Piper — Local (CPU)',models:['piper-onnx'],voices:['en_US-lessac-medium','ur_PK-fasih-medium','hi_IN-rohan-medium'],languages:['English','Pakistani Urdu','Hindi']},groq:{label:'Groq natural English',models:['canopylabs/orpheus-v1-english'],voices:GROQ_VOICES,languages:['English']},gemini:{label:'Gemini generated speech',models:['gemini-3.8-flash-tts','gemini-3.8-flash-lite-tts'],voices:GEMINI_VOICES,languages:['English']},windows:{label:'Windows installed voice',models:[],voices:[],languages:['English']}};
const FOREIGN_NOISE_RE=/[\u0400-\u04FF\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F\u0D80-\u0DFF\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]+/g;
const TAIL_FILLER_RE=/^(?:that'?s it|that is it|i'?m sorry|i am sorry|sorry|i apologize|thank you|thanks for watching|thank you for watching|thanks|bye|goodbye|you|okay|oh|uh|um|hmm)(?:[.!?…,\s]+(?:that'?s it|that is it|i'?m sorry|i am sorry|sorry|i apologize|thank you|thanks for watching|thank you for watching|thanks|bye|goodbye|you|okay|oh|uh|um|hmm))*[.!?…,\s]*$/i;
function cleanTranscriptText(raw=''){return String(raw||'').trim().replace(/\s+/g,' ');}
function repeatedSuffix(text){const apology2x=text.toLowerCase().match(/\b(i am sorry|i'm sorry|i apologize|thank you for watching|thanks for watching)\b[\s,.;!?…]+\1\b/);if(apology2x)return apology2x.index;const words=[...text.toLowerCase().matchAll(/[\p{L}\p{N}']+/gu)];for(const n of [1,2,3,4,5])for(let i=0;i+4*n<=words.length;i++){const key=words.slice(i,i+n).map(x=>x[0]).join(' ');if([1,2,3].every(j=>words.slice(i+j*n,i+(j+1)*n).map(x=>x[0]).join(' ')===key))return words[i].index;}return null;}

function chunks(text,limit=200){const out=[];while(text.length){let end=text.length<=limit?text.length:text.lastIndexOf(' ',limit);if(end<1)end=Math.min(limit,text.length);out.push(text.slice(0,end));text=text.slice(end).trimStart();}return out;}
async function providerError(response,provider,key){
 let detail='';try{const body=await response.json();detail=String(body.error?.message||body.message||body.error?.code||'');}catch{}
 detail=detail.split(key||'\u0000').join('[redacted]').replace(/(?:gsk_|AIza)[A-Za-z0-9_-]+/g,'[redacted]').replace(/[\r\n]/g,' ').slice(0,360);
 const advice=response.status===429?'Rate limit or quota reached. Try later or select another voice.':response.status===401||response.status===403?'Check the API key and account/model access.':response.status===404?'This model or endpoint is unavailable for this account.':'Check the provider explanation below.';
 return Error(`${provider} speech returned HTTP ${response.status}. ${advice}${detail?' '+detail:''}`);
}
class SpeechOutput{
 constructor({groq,gemini,piper,fetchImpl=fetch}){Object.assign(this,{groq,gemini,piper,fetchImpl});this.current=null;this.recognitionControllers=new Map();this.diagnostics=[];for(const [method,stage] of [['transcribe','recognition'],['synthesize','generation']]){const run=this[method].bind(this);this[method]=async args=>{const at=Date.now();try{const result=await run(args);this.record({stage,provider:args?.provider||'groq',status:result.needs_repeat?'needs_repeat':'completed',elapsedMs:Date.now()-at});return result;}catch(e){const message=String(e.message);const category=/stop|cancel/i.test(message)?'cancelled':/429|quota|rate limit/i.test(message)?'quota':/401|403|404|Unsupported|Configure|Invalid/i.test(message)?'configuration':/connection|timed out/i.test(message)?'transient':'unknown';this.record({stage,provider:args?.provider||'groq',status:'failed',category,elapsedMs:Date.now()-at});throw e;}};}}
 record(row){this.diagnostics.push({at:new Date().toISOString(),...row});this.diagnostics=this.diagnostics.slice(-20);}
 status(){return {diagnostics:this.diagnostics,catalog:CATALOG,configured:{groq:!!this.groq.key,gemini:!!this.gemini.key,windows:true,piper:!!this.piper?.status().voices.some(v=>v.available)},piper:this.piper?.status()};}
 cancel(){for(const c of this.recognitionControllers.values())c.abort();this.recognitionControllers.clear();this.piper?.cancel();this.current?.abort();this.current=null;return {cancelled:true};}
 prepareSpokenText(rawText='',{maxChars=1800}={}){return toSpokenSummary(rawText,{maxChars});}
 async transcribe({bytes,model='whisper-large-v3-turbo',language='auto',purpose='final',acoustic=null}){
  if(!this.groq.key)throw Error('Configure the Groq API key for voice input.');
  if(!Array.isArray(bytes)||!bytes.length||bytes.length>8*1024*1024||!bytes.every(x=>Number.isInteger(x)&&x>=0&&x<=255))throw Error('Invalid voice recording.');
  if(!['final','preview'].includes(purpose))throw Error('Invalid transcription purpose.');
  if(!['whisper-large-v3','whisper-large-v3-turbo'].includes(model)||!['auto','en','ur'].includes(language))throw Error('Unsupported transcription model or language.');
  if(purpose==='preview'&&this.recognitionControllers.has('final'))return {text:'',needs_repeat:true,retry_after_ms:5000};if(purpose==='final')this.recognitionControllers.get('preview')?.abort();this.recognitionControllers.get(purpose)?.abort();const controller=new AbortController();this.recognitionControllers.set(purpose,controller);const timeout=setTimeout(()=>controller.abort(),purpose==='final'?90000:12000);
  try{const form=new FormData();const wav=Buffer.from(bytes).toString('ascii',0,4)==='RIFF';form.append('file',new Blob([Buffer.from(bytes)],{type:wav?'audio/wav':'audio/webm'}),wav?'recording.wav':'recording.webm');form.append('model',model);form.append('response_format','verbose_json');form.append('temperature','0');form.append('timestamp_granularities[]','segment');form.append('timestamp_granularities[]','word');if(language!=='auto')form.append('language',language);
   let r;try{r=await this.fetchImpl('https://api.groq.com/openai/v1/audio/transcriptions',{method:'POST',headers:{Authorization:'Bearer '+this.groq.key},body:form,signal:controller.signal});}catch{throw Error(controller.signal.aborted?'Groq transcription stopped. No PC action was started.':'Groq transcription connection failed. No PC action was started.');}
   if(!r.ok)throw await providerError(r,'Groq transcription',this.groq.key);const result=await r.json();if(controller.signal.aborted)throw Error('Transcription stopped.');if(typeof result.text!=='string'||result.text.length>16000)throw Error('Transcription returned invalid text.');
   const rawSegs=Array.isArray(result.segments)?result.segments:[];
   const confidentWords=rawSegs.reduce((sum,s)=>(Number(s.no_speech_prob)<=.6&&Number(s.avg_logprob)>=-1?sum+(cleanTranscriptText(s.text??result.text).match(/\p{L}+/gu)||[]).length:sum),0);
   const filteredSegs=rawSegs.filter((s,idx)=>{if(s.text===undefined)return true;const ct=cleanTranscriptText(s.text);if(!ct)return false;const isTail=idx===rawSegs.length-1;if(confidentWords>=5&&isTail&&TAIL_FILLER_RE.test(ct)&&Number(s.no_speech_prob)>.7&&Number(s.avg_logprob)<-1)return false;return true;});
   let cleanedText=(rawSegs.length&&filteredSegs.every(s=>s.text!==undefined))?filteredSegs.map(s=>cleanTranscriptText(s.text)).join(' ').replace(/\s+([,.;:!?])/g,'$1').trim():cleanTranscriptText(result.text);
   const tail=removeUnsupportedTail(cleanedText,result.words||rawSegs.flatMap(s=>s.words||[]),acoustic);cleanedText=tail.text;
   const phrase=cleanedText.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
   const totalWords=(phrase.match(/\S+/g)||[]).length;
   const fragment=purpose==='final'&&/^(?:what|what about|what is|and what|okay and what|please|can you|could you)$/.test(phrase);
   const segUncertain=filteredSegs.some(s=>Number(s.no_speech_prob)>.85||Number(s.avg_logprob)<-1.25);
   const repeatAt=repeatedSuffix(cleanedText);const candidate=repeatAt===null?cleanedText:cleanedText.slice(0,repeatAt).trim();
   const uncertain=fragment||!cleanedText.trim()||segUncertain||repeatAt!==null;
   return {words:Array.isArray(result.words)?result.words:[],phantom_suppressed:tail.removed,segments:filteredSegs.map(s=>({start:s.start,end:s.end,text:cleanTranscriptText(s.text),uncertain:uncertain&&(Number(s.no_speech_prob)>.85||Number(s.avg_logprob)<-1.25)})),text:uncertain?'':candidate,candidate_text:candidate,raw_text:result.text,recognition:{purpose,quality:uncertain?'uncertain':'accepted',requires_retry:fragment||!candidate.trim()||repeatAt!==null||filteredSegs.some(s=>Number(s.no_speech_prob)>=.95||Number(s.avg_logprob)<=-1.8)||(totalWords<4&&segUncertain),reviewed:false},needs_repeat:uncertain,reason:uncertain?'Some audio was uncertain or repetitive. Review the retained words.':undefined};
  }finally{clearTimeout(timeout);if(this.recognitionControllers.get(purpose)===controller)this.recognitionControllers.delete(purpose);}
 }
 async synthesize({text,provider,voice,model,language='English',speed=1,sanitizeMarkdown=false}){
  const spokenText=sanitizeMarkdown?toSpokenSummary(text,{maxChars:1800}):text;
  if(provider==='piper'){this.current?.abort();if(!this.piper)throw Error('PIPER_NOT_READY: Local speech is not configured.');return this.piper.synthesize({text:spokenText,provider,voice,model,language,speed});}
  if(typeof spokenText!=='string'||!spokenText.trim()||spokenText.length>2000)throw Error('Speech text must contain 1–2000 characters.');if(provider==='groq'&&/[\u0600-\u06ff\u0900-\u097f]/.test(spokenText))throw Error('Groq English speech cannot read this script. Use an English reply or Gemini Live for your selected language.');const cap=CATALOG[provider];if(!cap||provider==='windows'||!cap.models.includes(model)||!cap.voices.includes(voice)||!cap.languages.includes(language))throw Error('Unsupported speech provider, model, voice or language.');
  const key=provider==='groq'?this.groq.key:this.gemini.key;if(!key)throw Error('Configure the '+provider+' API key in Voice output settings first.');this.cancel();const controller=new AbortController();this.current=controller;const timeout=setTimeout(()=>controller.abort(),90000);const audio=[];
  try{for(const part of provider==='groq'?chunks(spokenText):[spokenText]){if(controller.signal.aborted)throw Error('Speech generation stopped.');const groq=provider==='groq';const url=groq?'https://api.groq.com/openai/v1/audio/speech':'https://generativelanguage.googleapis.com/v1beta/interactions';const body=groq?{model,input:part,voice,response_format:'wav'}:{model,input:[{type:'user_input',content:[{type:'text',text:part,annotations:[{type:'speech_metadata',style:'natural, friendly and conversational'}]}]}],response_format:{type:'audio'},generation_config:{speech_config:[{voice}]}};
   let r;try{r=await this.fetchImpl(url,{method:'POST',headers:groq?{'Content-Type':'application/json',Authorization:'Bearer '+key}:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify(body),signal:controller.signal});}catch{throw Error(controller.signal.aborted?'Speech generation stopped.':'Speech connection failed. Reply remains available as text.');}if(!r.ok)throw await providerError(r,provider,key);
   let bytes;if(groq)bytes=Buffer.from(await r.arrayBuffer());else{const data=await r.json();const block=(data.steps||[]).filter(s=>s.type==='model_output').flatMap(s=>s.content||[]).filter(x=>x.type==='audio').at(-1);if(!block?.data)throw Error('Gemini returned no speech audio.');bytes=Buffer.from(block.data,'base64');}
   if(bytes.length<44||bytes.length>12*1024*1024||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')throw Error('Speech provider returned an unsupported audio format.');audio.push({mime:'audio/wav',data:bytes.toString('base64')});
  }if(controller.signal.aborted)throw Error('Speech generation stopped.');return {provider,voice,audio,spoken_text:spokenText};}finally{clearTimeout(timeout);if(this.current===controller)this.current=null;}
 }
}
module.exports={SpeechOutput,CATALOG,chunks,providerError,toSpokenSummary,cleanTranscriptText};
