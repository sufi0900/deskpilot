function insertTranscript(draft,transcript,selection){
 const text=String(transcript||'').trim();if(!text)return null;
 const start=Number.isInteger(selection?.start)?Math.max(0,Math.min(draft.length,selection.start)):draft.length;
 const end=Number.isInteger(selection?.end)?Math.max(start,Math.min(draft.length,selection.end)):start;
 const before=draft.slice(0,start),after=draft.slice(end);
 const addition=(before&&!/\s$/.test(before)?' ':'')+text+(after&&!/^\s/.test(after)?' ':'');
 const combined=before+addition+after;if(combined.length>16000)return null;
 return {text:combined,cursor:before.length+addition.length};
}
module.exports={insertTranscript};
