import {SpeechDrafts} from './speech-drafts';
import {useEffect,useRef,useState} from 'react';
import {LiveSession} from './live-session';
import {LocalVoiceCapture} from './local-voice-capture';
import {SpeechPlayback} from './speech-playback';
import {transcribeWithRecovery} from './voice-policy';

export function useUnifiedCall({call,chatId,preferences,taskId,configuration,onRefresh,onError,onActive,stopSignal}){
 const [state,setState]=useState('Session ended'),[progress,setProgress]=useState(null),[transcript,setTranscript]=useState(null),[activeCue,setActiveCue]=useState(''),[detection,setDetection]=useState('starting');
 const [diagnostic,setDiagnostic]=useState(null);
 const ref=useRef(null),latest=useRef({onRefresh,onError,onActive});latest.current={onRefresh,onError,onActive};
 const alive=useRef(true),starting=useRef(false),epoch=useRef(0);
 const active=state!=='Session ended';
 async function end(){const generation=++epoch.current,s=ref.current;ref.current=null;starting.current=false;if(alive.current)setState('Ending session');try{await s?.end();}finally{if(alive.current&&generation===epoch.current){setState('Session ended');setDiagnostic(null);setProgress(null);setTranscript(null);setActiveCue('');latest.current.onActive?.(false);try{await latest.current.onRefresh();}catch(e){latest.current.onError(e.message);}}}}
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;const s=ref.current;ref.current=null;s?.end();};},[]);
 useEffect(()=>{if(stopSignal)end().catch(e=>latest.current.onError(e.message));},[stopSignal]);
 async function start(){
  if(starting.current||ref.current||!chatId)return;
  starting.current=true;const generation=++epoch.current;
  setState('Connecting');setProgress(null);setActiveCue('');latest.current.onError('');latest.current.onActive?.(true);
  const valid=()=>alive.current&&generation===epoch.current;
  try{
   // The conversation provider/model comes exclusively from this thread.
   // Speech transport is configured separately and never chooses a reasoner.
   const callConfig={...configuration};
   const mapped=async(method,path,body)=>{
    if(path==='/conversations')return call('POST','/assistant-call/start',{chat_id:chatId,preferences,taskId});
    if(path.startsWith('/conversations/'))return call(method,path.replace('/conversations/','/assistant-call/'),body);
    if(path==='/voice'){
     const r=await transcribeWithRecovery(body,callConfig,call,m=>valid()&&latest.current.onError(m),{isCurrent:valid});
     if(!valid())return r;
     if(r.needs_repeat||!r.text)return r;
     if(valid())setTranscript({text:r.text,status:'finalizing',started:true});
     return {...r,needs_review:false};
    }
    return call(method,path,body);
   };
   const playback=new SpeechPlayback(call,{automatic:false,onNotice:m=>valid()&&latest.current.onError(m)});
   let replyText='';
   const transcriptEvents=new SpeechDrafts({windowSeconds:callConfig.input==='local'?10:24,intervalMs:3200,transcribe:(bytes,{isCurrent})=>transcribeWithRecovery({bytes,purpose:'preview'},{...callConfig,mode:'manual'},call,undefined,{isCurrent:()=>valid()&&isCurrent()}),onChange:value=>{if(valid())setTranscript(value);}});
   const callSilenceMs=configuration.callCompletion==='quiet6'?6000:3500;
   const s=new LiveSession({call:mapped,model:preferences.model,device:configuration.device,
    captureFactory:options=>new LocalVoiceCapture({...options,unlimited:true,turnMode:configuration.callCompletion==='manual'?'manual':'quiet',silenceMs:callSilenceMs,audioProfile:configuration.audioProfile||'soft',onDiagnostic:d=>{if(valid()){setDiagnostic(d);setDetection('acoustic');if(d.endpoint)call('POST','/speech/input-event',{event:'capture_end',endpoint:d.endpoint,quiet_ms:d.quietMs||0,elapsed_ms:d.elapsedMs||0,noise_floor:d.noiseFloor||0}).catch(()=>{});}},onLevel:()=>{}}),transcriptPreview:transcriptEvents,defaultCaptureMode:'call',unlimitedCall:true,automaticTranscript:true,progressFollowups:true,ackDelayMs:350,

    onProgressFollowup:meta=>{if(valid()&&meta?.cue)setActiveCue(meta.cue);},
    speechOutput:{prepareText:SpeechPlayback.plainText,play:(text,events)=>playback.play(text,{...configuration.output,outputDevice:configuration.outputDevice},{...events,fullReply:true}),cancel:()=>playback.cancel()},
    onState:v=>{if(valid()){if(v==='Listening'||v==='Speaking'||v==='Session ended')setActiveCue('');if(v==='Listening')setProgress(null);setState(v);latest.current.onActive?.(v!=='Session ended');}},onLevel:()=>{},onTask:()=>{},
    onMessage:(role,text)=>{if(!valid())return;if(role==='assistant'){replyText=text;setActiveCue('');}latest.current.onRefresh().catch(e=>valid()&&latest.current.onError(e.message));},
    onReplyProgress:p=>{if(valid())setProgress(old=>({...old,...p,replyText:p.replyText||replyText}));},onError:m=>{if(valid()){latest.current.onError(m);latest.current.onRefresh().catch(()=>{});}}});
   ref.current=s;
   await s.start();
   if(!valid())await s.end();
   else if(s.closed){ref.current=null;latest.current.onActive?.(false);}
  }catch(e){if(valid())latest.current.onError(e.message);await end();}
  finally{if(generation===epoch.current)starting.current=false;}
 }

 return {state,active,progress,transcript,activeCue,detection,diagnostic,start,end,finish:()=>ref.current?.finishCurrentUtterance(),resume:()=>ref.current?.resume()};
}
