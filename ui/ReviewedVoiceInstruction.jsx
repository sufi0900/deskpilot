import React,{useRef,useState,useLayoutEffect} from 'react';
import InlineVoiceInput from './InlineVoiceInput';
import {IconButton} from './ComposerIcon';
import {insertTranscript} from './voice-draft.cjs';
export const MAX_VOICE_SEGMENTS=6;
// Several recognized clips are one unsubmitted instruction. Only the owner commits it.
export default function ReviewedVoiceInstruction({value,onChange,onSubmit,onDiscard,call,device='',canContinue=false,captureLimited=false}){
 const [adding,setAdding]=useState(false),[phase,setPhase]=useState('idle'),[segments,setSegments]=useState(1),[notice,setNotice]=useState('');
 const selection=useRef(null),editor=useRef(null),control=useRef(null),submitted=useRef(false);
 useLayoutEffect(()=>{const end=value.length;selection.current={start:end,end};editor.current?.setSelectionRange(end,end);},[]);
 function commit(text){if(submitted.current||typeof text!=='string'||!text.trim()||text.length>16000)return;submitted.current=true;onSubmit(text.trim());}
 function insert(text,direct){const result=insertTranscript(value,text,selection.current);if(!result)return false;onChange(result.text);selection.current={start:result.cursor,end:result.cursor};setSegments(n=>n+1);if(direct)commit(result.text);else setTimeout(()=>{editor.current?.focus();editor.current?.setSelectionRange(result.cursor,result.cursor);},0);return true;}
 const ready=adding?['recording','paused','review'].includes(phase):!!value.trim()&&value.length<=16000;
 return <section className="live-transcript-review" aria-label="Review recognized instruction"><strong>Review before submitting</strong>
  {captureLimited&&<p role="status">The 55-second recording limit was reached. Check for an unfinished ending before submitting.</p>}
  {adding?<InlineVoiceInput call={call} device={device} onInsert={insert} onClose={reason=>{setAdding(false);if(reason==='cancelled')setTimeout(()=>editor.current?.focus(),0);}} onControl={v=>control.current=v} onPhase={setPhase} onNotice={setNotice}/>:<label>Recognized instruction<textarea ref={editor} autoFocus aria-label="Recognized instruction" value={value} maxLength={16000} onSelect={e=>selection.current={start:e.target.selectionStart,end:e.target.selectionEnd}} onChange={e=>onChange(e.target.value)}/></label>}
  {notice&&<p role="status">{notice}</p>}
  <div className="live-input-actions">{canContinue&&<IconButton icon="mic" label="Continue dictating this instruction" disabled={adding||segments>=MAX_VOICE_SEGMENTS} onClick={()=>{setNotice('');setAdding(true);}}/>}<button disabled={!ready||submitted.current} onClick={()=>adding?control.current?.send():commit(value)}>Use this instruction</button><button className="secondary" onClick={()=>{if(!submitted.current){submitted.current=true;onDiscard();}}}>Discard recording</button></div>
  {canContinue&&<small role="status">{segments} of {MAX_VOICE_SEGMENTS} voice segments. {segments>=MAX_VOICE_SEGMENTS?'Recording limit reached; edit or submit the complete instruction.':'Add another part, or submit when the instruction is complete.'}</small>}
 </section>;
}
