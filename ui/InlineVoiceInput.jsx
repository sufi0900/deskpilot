import {refineTranscript} from './refine-transcript';
import {transcribeWithRecovery} from './voice-policy';
import RecognitionBusy from './RecognitionBusy';
import React,{useEffect,useRef,useState} from 'react';
import {LocalVoiceCapture,checkLocalRecognition} from './local-voice-capture';
import NoteWaveform from './NoteWaveform';
import {IconButton} from './ComposerIcon';
// A transient input mode inside the existing composer. Never owns a second Send button.
export default function InlineVoiceInput({call,device='',language='auto',configuration,preferences,onInsert,onClose,onPhase,onControl,onNotice=()=>{},onAddGroqKey=null,onSwitchToGroq=null,onOpenVoiceSettings=null,captureFactory=options=>new LocalVoiceCapture(options)}){
 const correctionCancel=useRef(null);const [original,setOriginal]=useState('');
 const [phase,setPhase]=useState('starting'),[notice,setNotice]=useState('Connecting microphone…'),[retained,setRetained]=useState('');
 const [setupNeeded,setSetupNeeded]=useState(null); // {kind:'local_missing'|'groq_missing', groqReady:boolean}
 const latest=useRef({onInsert,onClose,onPhase,onControl,onNotice});latest.current={onInsert,onClose,onPhase,onControl,onNotice};const mic=useRef(null),alive=useRef(true),epoch=useRef(0),direct=useRef(false),level=useRef(0),region=useRef(null),state=useRef('starting'),retainedRef=useRef('');retainedRef.current=retained;
 function transition(next,message){state.current=next;setPhase(next);if(message!==undefined)setNotice(message);latest.current.onPhase?.(next);}
 function deliver(text,send){if(latest.current.onInsert(text,send)===false){setRetained(text);transition('review','Draft limit reached. Shorten this transcript before inserting it.');return;}latest.current.onClose('inserted');}
 function finish(send=false){if(state.current==='review'){deliver(retainedRef.current,send);return;}if(!['recording','paused'].includes(state.current))return;direct.current=send;transition('transcribing','Finishing your recording…');mic.current?.finishRecording();}
 function cancel(){correctionCancel.current?.();epoch.current++;mic.current?.cancel();latest.current.onClose('cancelled');}
 useEffect(()=>{region.current?.querySelector('[aria-label="Cancel voice note"]')?.focus();alive.current=true;const generation=++epoch.current,current=()=>alive.current&&epoch.current===generation;latest.current.onControl?.({send:()=>finish(true)});latest.current.onPhase?.('starting');
  const capture=mic.current=captureFactory({mode:'long',extendedNotes:true,onLevel:value=>{if(current())level.current=value;},onState:s=>{if(!current())return;if(s.startsWith('Listening'))transition('recording','Recording');else if(s==='Paused recording')transition('paused','Paused');else if(s==='Finishing recording')transition('transcribing','Finishing your recording…');else transition('starting',s);}});
  (async()=>{try{const result=await checkLocalRecognition({call,capture,device,language,input:configuration?.input==='groq'?'groq':'local',recognize:configuration?audio=>transcribeWithRecovery(audio,{...configuration,input:configuration.input==='groq'?'groq':'local',inputLanguage:language},call,undefined,{isCurrent:current}):null,isCurrent:current,onState:s=>{if(current())transition('transcribing',s);}});if(!current())return;if(result.status==='recognized'){// Reached bounds always return to the draft, never send a possibly incomplete ending.
    const refined=await refineTranscript(result.text,{call,preferences:{...preferences,refine:preferences?.refine===true},isCurrent:current,onState:s=>transition('refining',s),registerCancel:f=>correctionCancel.current=f});if(!current()||refined.cancelled)return;if(refined.needs_review){direct.current=false;setOriginal(result.text);setRetained(refined.text);transition('review',refined.reason);return;}if(refined.notice)latest.current.onNotice(refined.notice);
    if(result.capture_limit_reached){direct.current=false;latest.current.onNotice('The recording limit was reached. Check the ending in your draft before sending.');}deliver(result.text,direct.current);
   }else if(result.status==='needs_repeat'&&result.text){direct.current=false;setOriginal(result.raw_text&&result.raw_text!==result.text?result.raw_text:'');setRetained(result.text);transition('review',result.message+' Nothing has been sent.');}else if(result.status!=='cancelled')transition('error',result.message||'No clear speech. Cancel and try again.');
  }catch(e){
   if(!current())return;
   const isLocalMissing=e?.code==='LOCAL_VOICE_MISSING'||/Setup-Voice|Local Whisper model is missing/i.test(String(e?.message||''));
   const isGroqMissing=e?.code==='GROQ_VOICE_KEY_MISSING'||/Groq API key/i.test(String(e?.message||''));
   if(isLocalMissing||isGroqMissing){
    let groqReady=false;
    try{const gs=await call('GET','/provider/groq/status');groqReady=Boolean(gs?.configured);}catch{}
    if(!current())return;
    setSetupNeeded({kind:isLocalMissing?'local_missing':'groq_missing',groqReady});
    transition('setup',isLocalMissing?'Voice input needs a quick 1-time setup.':'Add a free Groq API key to enable voice input.');
   }else{
    transition('error',e.message||'Recording failed.');
   }
  }finally{capture.cancel();}})();
  return()=>{correctionCancel.current?.();alive.current=false;epoch.current++;capture.cancel();latest.current.onControl?.(null);latest.current.onPhase?.('idle');};
 },[]);
 if(phase==='setup'&&setupNeeded){
  return <div ref={region} className="inline-voice-input inline-voice-setup-card" role="region" aria-label="Voice input setup" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();cancel();}}}>
   <div className="inline-voice-setup-header">
    <div>
     <strong>🎙️ {setupNeeded.groqReady?'Switch to Free Groq Voice (Ready!)':'Quick Voice Setup Required'}</strong>
     <p>{setupNeeded.groqReady
      ?'Offline Whisper is not installed on this PC, but your Groq API key is already saved. Click below to enable instant voice-to-text right now.'
      :'Offline Whisper isn’t bundled in the lightweight installer. Add a free Groq API key (gsk_…) for instant, accurate cloud voice-to-text — no downloads needed.'}</p>
    </div>
    <IconButton icon="cancel" label="Cancel voice note" onClick={cancel}/>
   </div>
   <div className="inline-voice-setup-actions">
    {setupNeeded.groqReady&&typeof onSwitchToGroq==='function'&&<button type="button" className="compact-btn" onClick={()=>{onSwitchToGroq();cancel();}}>✓ Switch to Groq Voice (Free &amp; Fast)</button>}
    {!setupNeeded.groqReady&&typeof onAddGroqKey==='function'&&<button type="button" className="compact-btn" onClick={()=>{onAddGroqKey();cancel();}}>＋ Add Free Groq Key for Voice</button>}
    {typeof onOpenVoiceSettings==='function'&&<button type="button" className="secondary compact-btn" onClick={()=>{cancel();onOpenVoiceSettings();}}>⚙ Open Voice Settings</button>}
   </div>
  </div>;
 }
 return <div ref={region} aria-busy={phase==='transcribing'||phase==='refining'} className="inline-voice-input" aria-label="Voice recording input" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();cancel();}}}>
  {['transcribing','refining'].includes(phase)?<><RecognitionBusy label={notice}/></>:phase==='review'?<textarea autoFocus aria-label="Retained voice transcript" value={retained} maxLength={16000} onChange={e=>setRetained(e.target.value)}/>:<><NoteWaveform levelRef={level} paused={phase==='paused'} active={phase==='recording'||phase==='paused'}/></>}
  <div className="inline-recording-controls">{phase==='review'?<IconButton icon="stop" label="Insert transcript into draft" onClick={()=>finish(false)}/>:<><IconButton icon={phase==='paused'?'resume':'pause'} label={phase==='paused'?'Resume recording':'Pause recording'} disabled={!['recording','paused'].includes(phase)} onClick={()=>phase==='paused'?mic.current?.resumeRecording():mic.current?.pauseRecording()}/><IconButton icon="stop" label="Stop and transcribe" disabled={!['recording','paused'].includes(phase)} onClick={()=>finish(false)}/></>}<IconButton icon="cancel" label="Cancel voice note" onClick={cancel}/></div>
  {original&&phase==='review'&&<details><summary>Original recognized text</summary><p>{original}</p><button onClick={()=>setRetained(original)}>Use original wording</button></details>}
  <span className={'recording-status'+(['error','review'].includes(phase)?' recording-warning':'')} role="status">{notice}</span>
 </div>;
}
