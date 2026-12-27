import {refineTranscript} from './refine-transcript';
import RecognitionBusy from './RecognitionBusy';
import NoteWaveform from './NoteWaveform.jsx';
import React,{useEffect,useRef,useState} from 'react';
import {LocalVoiceCapture,checkLocalRecognition} from './local-voice-capture';
export default function LongVoiceNote({call,preferences,disabled=false,onBusy=()=>{},onInsert,composer=false,captureFactory=options=>new LocalVoiceCapture(options)}){
 const correctionCancel=useRef(null);const [original,setOriginal]=useState('');
 const [state,setState]=useState(''),[text,setText]=useState(''),[busy,setBusy]=useState(false),[listening,setListening]=useState(false),[limited,setLimited]=useState(false),[language,setLanguage]=useState('auto'),[paused,setPaused]=useState(false);const level=useRef(0),direct=useRef(false),insertRef=useRef(onInsert);insertRef.current=onInsert;
 const epoch=useRef(0),capture=useRef(null),mounted=useRef(true);
 function stop(){correctionCancel.current?.();epoch.current++;capture.current?.cancel();capture.current=null;setBusy(false);setListening(false);setText('');setPaused(false);level.current=0;setState('Voice note cancelled.');onBusy(false);}
 useEffect(()=>{mounted.current=true;return()=>{correctionCancel.current?.();mounted.current=false;epoch.current++;capture.current?.cancel();onBusy(false);};},[]);
 async function record(){
  if(disabled||capture.current)return;const generation=++epoch.current,current=()=>mounted.current&&generation===epoch.current;
  setText('');setOriginal('');direct.current=false;setPaused(false);setLimited(false);setBusy(true);onBusy(true);setState('Checking local recognition');
  const mic=capture.current=captureFactory({mode:'long',extendedNotes:true,onLevel:value=>{if(current())level.current=value;},onState:s=>{if(current()){setState(s);setListening(s.startsWith('Listening'));if(!s.startsWith('Listening')&&s!=='Paused recording')setPaused(false);}}});
  try{const result=await checkLocalRecognition({call,capture:mic,language,isCurrent:current,onState:s=>{if(current()){setState(s);setListening(false);setPaused(false);}}});if(!current())return;
   if(result.status==='needs_repeat'&&result.text){direct.current=false;setOriginal(result.raw_text&&result.raw_text!==result.text?result.raw_text:'');setText(result.text);setState(result.message);return;}if(result.status!=='recognized'){setState(result.message||'Recording stopped.');return;}
   const refined=await refineTranscript(result.text,{call,preferences,isCurrent:current,onState:setState,registerCancel:f=>correctionCancel.current=f});if(!current()||refined.cancelled)return;if(refined.needs_review){direct.current=false;setOriginal(result.text);setText(refined.text);setState(refined.reason);return;}
   if(composer){if(insertRef.current(result.text,direct.current)===false){setText(result.text);setState('Draft limit reached. Transcript retained below; shorten the draft and use reviewed text.');}else setState(direct.current?'Voice note sent.':'Transcript inserted at your cursor. Review it or record more.');setLimited(Boolean(result.capture_limit_reached));return;}
   setText(result.text);setLimited(Boolean(result.capture_limit_reached));setState('Review and correct the complete transcript before adding it to your message.');
  }catch(e){if(current())setState(e.message||'Local transcription failed.');}
  finally{mic.cancel();if(current()){capture.current=null;setBusy(false);setListening(false);onBusy(false);}}
 }
 function insert(){if(disabled||busy||!text.trim()||text.length>16000)return;if(insertRef.current(text,false)===false){setState('The combined message exceeds 16,000 characters. Shorten it before adding this transcript.');return;}setText('');setLimited(false);setState('Transcript added. Review the message and choose Send when ready.');}
 return <div className="settings-help long-voice-note" aria-label="Long voice note">
  <button type="button" disabled={disabled||busy} onClick={record}>Record long voice note</button>
  {!busy&&<select aria-label="Voice note language" disabled={disabled} value={language} onChange={e=>setLanguage(e.target.value)}><option value="en">English</option><option value="ur">Pakistani Urdu</option><option value="auto">Detect language</option></select>}
  {busy&&!listening&&!paused&&<RecognitionBusy label={state}/>}
  {busy&&composer&&(listening||paused)&&<NoteWaveform levelRef={level} paused={paused} active={listening||paused}/>}
  {busy&&<>{composer&&<button type="button" disabled={!listening&&!paused} onClick={()=>{if(paused){if(capture.current?.resumeRecording())setPaused(false);}else if(capture.current?.pauseRecording())setPaused(true);}}>{paused?'Resume recording':'Pause recording'}</button>}<button type="button" disabled={!listening&&!paused} onClick={()=>capture.current?.finishRecording()}>{composer?'Stop and transcribe':'Finish recording'}</button>{composer&&<button type="button" disabled={!listening&&!paused} onClick={()=>{direct.current=true;capture.current?.finishRecording();}}>Send voice note</button>}<button type="button" onClick={stop}>Cancel voice note</button></>}
  <small>{composer?'Up to 20 minutes including paused time. Stop to edit; Send voice note transcribes and sends without spoken playback.':'Up to 20 minutes with pauses. Local transcription; review before adding to your message.'}</small>
  {state&&<p role="status">{state}</p>}{composer&&limited&&<p role="status">The recording limit was reached. Check the ending in your draft.</p>}
  {original&&text&&<details><summary>Original recognized text</summary><p>{original}</p><button onClick={()=>setText(original)}>Use original wording</button></details>}
  {text&&<><label>Review voice transcript<textarea aria-label="Review voice transcript" value={text} maxLength={16000} disabled={busy||disabled} onChange={e=>setText(e.target.value)}/></label>{limited&&<p role="status">The recording reached its time limit. Check for an unfinished ending before using this text.</p>}<button type="button" disabled={disabled||busy||!text.trim()} onClick={insert}>Use reviewed text</button><button type="button" disabled={busy} onClick={stop}>Discard transcript</button></>}
 </div>;
}
