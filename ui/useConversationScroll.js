import {useLayoutEffect,useRef} from 'react';

// One scroll owner. Content growth follows the bottom only until the user reads
// upwards; a floating unread control never changes the viewport's height.
export function useConversationScroll({logRef,contentRef,follow,setUnread,chatId,revision}){
 const frame=useRef(null),previousChat=useRef(null),userScroll=useRef(false);
 const cancel=()=>{if(frame.current!==null){(globalThis.cancelAnimationFrame||clearTimeout)(frame.current);frame.current=null;}};
 const schedule=()=>{
  if(frame.current!==null)return;
  frame.current=(globalThis.requestAnimationFrame||(f=>setTimeout(f,0)))(()=>{
   frame.current=null;const el=logRef.current;if(el&&follow.current)el.scrollTop=el.scrollHeight;
  });
 };
 function latest(){follow.current=true;userScroll.current=false;setUnread(false);schedule();}
 useLayoutEffect(()=>{
  if(previousChat.current!==chatId){previousChat.current=chatId;latest();}
  else if(follow.current)schedule();else setUnread(true);
 },[chatId,revision]);
 useLayoutEffect(()=>{
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):null;
  if(logRef.current)observer?.observe(logRef.current);
  if(contentRef.current)observer?.observe(contentRef.current);
  return()=>{observer?.disconnect();cancel();};
 },[]);
 const intention=()=>{userScroll.current=true;};
 return {latest,scrollProps:{
  onWheel:e=>{intention();if(e.deltaY<0)follow.current=false;},
  onTouchStart:intention,onPointerDown:intention,
  onKeyDown:e=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(e.key)){intention();if(['ArrowUp','PageUp','Home'].includes(e.key))follow.current=false;}},
  onScroll:()=>{const el=logRef.current;if(!el)return;const bottom=el.scrollHeight-el.scrollTop-el.clientHeight<4;if(bottom){follow.current=true;setUnread(false);}else if(userScroll.current){follow.current=false;setUnread(true);}userScroll.current=false;}
 }};
}
