// A stock phrase alone is never evidence of hallucination. Preserve spoken thanks.
const SUFFIX=/(?:^|[\s.!?,;])((?:thank you(?: very much| for (?:watching|listening))?|thanks(?: for (?:watching|listening))?|i(?:'m| am) sorry|please subscribe|like and subscribe))[.!?,\s]*$/i;
const norm=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function validAcoustic(value){
 if(!value||!Number.isFinite(value.duration_seconds)||value.duration_seconds<=0||value.duration_seconds>1205)return null;
 const spans=value.speech_spans;
 if(!Array.isArray(spans)||!spans.length||spans.length>12000)return null;
 let last=-1;
 for(const p of spans){if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<0||p[1]<=p[0]||p[1]>value.duration_seconds+.05||p[0]<last)return null;last=p[1];}
 return spans;
}
function removeUnsupportedTail(text,words,acoustic){
 const spans=validAcoustic(acoustic),match=SUFFIX.exec(text);
 if(!spans||!match||!Array.isArray(words))return {text,removed:[]};
 const count=norm(match[1]).split(' ').length;
 // Match lexical tokens, not provider-specific word grouping or punctuation.
 const tokens=[];for(const w of words)for(const token of norm(w.word).split(' ').filter(Boolean))tokens.push({...w,token});
 const tail=tokens.slice(-count),prefix=text.slice(0,match.index).trim();
 if(prefix.split(/\s+/).length<4||tail.map(w=>w.token).join(' ')!==norm(match[1]))return {text,removed:[]};
 const start=Number(tail[0]?.start),end=Number(tail.at(-1)?.end),lastSpeech=spans.at(-1)[1];
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||start<lastSpeech+.35||end>acoustic.duration_seconds+.5)return {text,removed:[]};
 const overlap=spans.reduce((n,[a,b])=>n+Math.max(0,Math.min(end,b)-Math.max(start,a)),0)/(end-start);
 if(overlap>.1)return {text,removed:[]};
 return {text:prefix,removed:[{text:match[1],start,end,reason:'stock_suffix_after_acoustic_speech'}]};
}
module.exports={removeUnsupportedTail,validAcoustic};
