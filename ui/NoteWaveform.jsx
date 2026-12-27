import React,{useRef,useEffect} from 'react';
// Bounded level history from the real microphone RMS callback, not random animation.
export default function NoteWaveform({levelRef,paused,active}){
 const bars=useRef([]),history=useRef(Array(36).fill(0));
 useEffect(()=>{if(!active||paused)return;const timer=setInterval(()=>{const value=Number(levelRef.current)||0;history.current=[...history.current.slice(1),Math.max(0,Math.min(1,value))];bars.current.forEach((bar,i)=>{if(bar)bar.style.height=(4+history.current[i]*44)+'px';});},80);return()=>clearInterval(timer);},[active,paused]);
 return <div className="note-waveform" role="img" aria-label={paused?'Recording paused':active?'Microphone volume waveform':'Microphone inactive'}>{history.current.map((v,i)=><span key={i} ref={el=>bars.current[i]=el} style={{height:(4+v*44)+'px'}}/>)}</div>;
}
