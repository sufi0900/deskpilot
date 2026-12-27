import React,{memo,useEffect,useRef,useState} from 'react';
// A bounded visual catch-up to observed playback, never a timer generating future text.
export default memo(function VoiceReplyText({text='',characters=0,reserveSpace=false,complete=false,wordBoundaries=false}){
 const limit=Math.max(0,Math.min(text.length,Number.isFinite(characters)?Math.floor(characters):0));
 const [visible,setVisible]=useState(0),[reduced,setReduced]=useState(()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches);
 const shown=useRef(0),target=useRef(limit),frame=useRef(null);target.current=limit;
 useEffect(()=>{if(typeof matchMedia!=='function')return;const media=matchMedia('(prefers-reduced-motion: reduce)'),change=()=>setReduced(media.matches);media.addEventListener?.('change',change);return()=>media.removeEventListener?.('change',change);},[]);
 useEffect(()=>{
  if(complete||reduced||typeof requestAnimationFrame!=='function'){shown.current=limit;setVisible(limit);return;}
  if(shown.current>=limit)return;
  let previous=null,accumulated=0;
  const advance=now=>{
   const elapsed=previous===null?16:Math.min(64,now-previous);previous=now;accumulated+=elapsed;
   if(accumulated>=30){const distance=target.current-shown.current;if(distance>0){const next=Math.min(target.current,shown.current+Math.max(1,Math.ceil(distance*.42)));shown.current=next;setVisible(next);}accumulated=0;}
   if(shown.current<target.current)frame.current=requestAnimationFrame(advance);else frame.current=null;
  };
  frame.current=requestAnimationFrame(advance);return()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);frame.current=null;};
 },[limit,reduced,complete]);
 const upto=complete?text.length:Math.min(visible,limit);const raw=text.slice(0,upto);
 const prefix=wordBoundaries&&!complete&&upto<text.length?raw.slice(0,Math.max(0,raw.search(/\S*$/))):raw;
 const waitIndicator=<span className="voice-reply-wait"><span className="voice-wave-dots" aria-hidden="true"><i/><i/><i/></span><span className="sr-only">Preparing voice…</span></span>;
 const content=prefix?(prefix.match(/\S+\s*|\s+/g)||[]).map((word,i)=><span className="voice-reply-word" key={i}>{word}</span>):waitIndicator;
 if(reserveSpace)return <span className="voice-reply-text voice-reply-reserved" aria-live="off"><span className="voice-reply-layout" aria-hidden="true">{text||''}</span><span className="voice-reply-visible">{content}</span></span>;
 return <span className="voice-reply-text" aria-live="off">{content}</span>;
});
