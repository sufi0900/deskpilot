// A proposal returns to review in Voice Notes, or auto-applies in live Voice Calls when autoAccept is enabled.
export async function refineTranscript(text,{call,preferences,isCurrent=()=>true,onState=()=>{},registerCancel=()=>{},timeoutMs=47000,autoAccept=false}){
 if(!isCurrent())return {text,cancelled:true};
 if(preferences?.refine===false||!text?.trim()||text.length>8000)return {text};
 const request_id=globalThis.crypto?.randomUUID?.()||'refine-'+Math.random().toString(36).slice(2);
 let timer,finishCancel,cancelled=false;const cancelledResult=new Promise(resolve=>finishCancel=resolve);const cancel=()=>{cancelled=true;finishCancel(null);return call('POST','/speech/refine/cancel',{request_id}).catch(()=>{});};registerCancel(cancel);onState('Checking transcript wording');
 try{
  const r=await Promise.race([cancelledResult,call('POST','/speech/refine',{text,preferences,request_id}),new Promise(resolve=>{timer=setTimeout(()=>{call('POST','/speech/refine/cancel',{request_id}).catch(()=>{});resolve(null);},timeoutMs);})]);
  if(cancelled||!isCurrent())return {text,cancelled:true};
  if(r?.status==='suggested'&&typeof r.text==='string')return {text:r.text,raw_text:text,needs_review:!autoAccept,reason:autoAccept?undefined:'Suggested wording corrections. Review the original and corrected text before sending.'};
  return {text,notice:r?.status==='rejected'?'Wording suggestion could not be safely applied; original transcript retained.':(!r||r.status==='unavailable')?'Wording check unavailable; original transcript retained.':undefined};
 }catch{return {text,notice:'Wording check unavailable; original transcript retained.'};}
 finally{clearTimeout(timer);registerCancel(null);}
}
