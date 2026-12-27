// Protocol delimiters only. Never infer reasoning from ordinary prose.
const fail=code=>{throw Object.assign(Error(code),{code});};
function boundaryLines(text){let fenced=false;const found=[];let offset=0;for(const line of text.split('\n')){const trim=line.trim();if(/^(```|~~~)/.test(trim))fenced=!fenced;else if(!fenced&&['<think>','</think>'].includes(trim))found.push({token:trim,start:offset,end:offset+line.length});offset+=line.length+1;}return found;}
function finalAnswer(value,{implicitClose=false}={}){
 if(typeof value!=='string'||value.length>65536)fail('INVALID_FINAL_ANSWER');
 let text=value.trim(),removed=false;
 if(implicitClose&&/^Thinking\.\.\.[\s\S]*?\.\.\.done thinking\./i.test(text)){
  text=text.replace(/^Thinking\.\.\.[\s\S]*?\.\.\.done thinking\./i,'').trim();
  removed=true;
 }
 while(text.startsWith('<think>')){const close=text.indexOf('</think>');if(close<0)fail('INCOMPLETE_REASONING_BOUNDARY');if(text.slice(7,close).includes('<think>'))fail('AMBIGUOUS_REASONING_BOUNDARY');text=text.slice(close+8).trim();removed=true;}
 const markers=boundaryLines(text);
 // Qwen3 / Qwen3.5 templates can supply the opening marker outside returned content.
 if(implicitClose&&markers.length===1&&markers[0].token==='</think>'){text=text.slice(markers[0].end).trim();removed=true;}
 else if(implicitClose&&markers.length===0&&!text.includes('<think>')&&text.includes('</think>')){const closeIdx=text.indexOf('</think>');text=text.slice(closeIdx+8).trim();removed=true;}
 else if(markers.length)fail('AMBIGUOUS_REASONING_BOUNDARY');
 if(!text)fail('EMPTY_FINAL_ANSWER');return {text,reasoning_removed:removed};
}
function recentDialogue(history){return history.filter(m=>['user','assistant'].includes(m.role)&&typeof m.text==='string').slice(-12).flatMap(m=>{if(m.role==='user')return [{role:'user',content:m.text.slice(0,1600)}];try{return [{role:'assistant',content:finalAnswer(m.text,{implicitClose:true}).text.slice(0,1600)}];}catch{return [];}});}
module.exports={finalAnswer,recentDialogue};
