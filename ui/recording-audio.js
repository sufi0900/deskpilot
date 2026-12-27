// Final-recording conditioning. No ASR, network calls, or language-model editing.
// Sensitive energy spans are supporting evidence, never proof that words are absent.
export function conditionRecording(input,rate=16000){
 if(rate!==16000||!input?.length||input.length>rate*1205)throw Error('Invalid recording duration.');
 const frame=320,levels=[];
 for(let i=0;i<input.length;i+=frame){let sum=0;for(let j=i;j<Math.min(i+frame,input.length);j++)sum+=input[j]*input[j];levels.push(Math.sqrt(sum/Math.min(frame,input.length-i)));}
 const sorted=[...levels].sort((a,b)=>a-b),floor=sorted[Math.floor(sorted.length*.1)],level=sorted[Math.floor(sorted.length*.9)];
 const threshold=Math.max(.00004,Math.min(floor*1.8,level*.16));
 const spans=[];
 // Keep even a single quiet syllable; never crop internal pauses or coughs.
 for(let i=0;i<levels.length;i++)if(levels[i]>threshold){const s=Math.max(0,i*.02-.1),e=Math.min(input.length/rate,(i+1)*.02+.1);const last=spans.at(-1);if(last&&s<=last[1]+.1)last[1]=e;else spans.push([s,e]);}
 const hasContrast=level>Math.max(.00008,floor*1.8);
 // Only trim boundary quiet with clear level contrast, retaining 450ms padding.
 const start=hasContrast&&spans.length?Math.max(0,Math.floor((spans[0][0]-.45)*rate)):0;
 const end=hasContrast&&spans.length?Math.min(input.length,Math.ceil((spans.at(-1)[1]+.45)*rate)):input.length;
 const samples=input.slice(start,end);let peak=0;
 // Limit rare cough/plosive bursts relative to the active speech envelope.
 // This only attenuates outliers; it never erases or separately amplifies frames.
 const active=levels.filter(x=>x>Math.max(.00008,floor*1.8)).sort((a,b)=>a-b);
 const reference=active[Math.floor(active.length*.5)]||level;
 let limiter=1;
 if(active.length>=15&&reference>.00008)for(let i=0;i<samples.length;i+=frame){
  const rms=levels[Math.min(levels.length-1,Math.floor((i+start)/frame))];
  const target=Math.min(1,reference*6/Math.max(rms,1e-9));
  limiter=target<limiter?target:limiter+(target-limiter)*.3;
  for(let j=i;j<Math.min(i+frame,samples.length);j++)samples[j]*=limiter;
 }
 for(const x of samples)peak=Math.max(peak,Math.abs(x));
 // One bounded gain, with peak headroom. Do not raise each silent frame.
 const gain=level>.00008?Math.max(1,Math.min(4,.035/level,.95/Math.max(peak,1e-6))):1;
 for(let i=0;i<samples.length;i++)samples[i]*=gain;
 return {samples,acoustic:{duration_seconds:samples.length/rate,speech_spans:hasContrast?spans.map(([a,b])=>[Math.max(0,a-start/rate),Math.min(samples.length/rate,b-start/rate)]):null,trimmed_seconds:(input.length-samples.length)/rate,source_offset_seconds:start/rate,gain}};
}
export function waveBytes(samples){
 const bytes=new Uint8Array(44+samples.length*2),v=new DataView(bytes.buffer);
 const ascii=(n,s)=>{for(let i=0;i<s.length;i++)bytes[n+i]=s.charCodeAt(i);};
 ascii(0,'RIFF');v.setUint32(4,bytes.length-8,true);ascii(8,'WAVE');ascii(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);ascii(36,'data');v.setUint32(40,samples.length*2,true);
 for(let i=0;i<samples.length;i++)v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);
 return Array.from(bytes);
}
export async function prepareRecording(bytes){
 if(typeof globalThis.AudioContext!=='function')return {bytes};
 let context;
 try{
  context=new AudioContext({sampleRate:16000});
  const audio=await context.decodeAudioData(Uint8Array.from(bytes).buffer);
  if(audio.sampleRate!==16000||audio.duration>1205)return {bytes};
  const mono=new Float32Array(audio.length);
  for(let c=0;c<audio.numberOfChannels;c++){const ch=audio.getChannelData(c);for(let i=0;i<mono.length;i++)mono[i]+=ch[i]/audio.numberOfChannels;}
  const prepared=conditionRecording(mono);
  // Keep the compressed original for long notes, preserving the eight-MiB limit.
  // Evidence timestamps must always refer to the audio actually submitted.
  if(44+prepared.samples.length*2>8*1024*1024){return {bytes,acoustic:{...prepared.acoustic,duration_seconds:mono.length/16000,speech_spans:prepared.acoustic.speech_spans?.map(([a,b])=>[a+prepared.acoustic.source_offset_seconds,b+prepared.acoustic.source_offset_seconds])??null,trimmed_seconds:0,gain:1}};}
  return {bytes:waveBytes(prepared.samples),acoustic:prepared.acoustic};
 }catch{return {bytes};} // Unsupported codec: original audio still reaches ASR.
 finally{await context?.close().catch(()=>{});}
}
