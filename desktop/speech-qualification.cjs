const crypto=require('node:crypto');
function tokens(text){if(typeof text!=='string'||text.length>16000)throw Error('Use transcript text up to 16,000 characters.');return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)||[];}
function contains(sequence,part){return part.length>0&&sequence.some((_,i)=>part.every((x,j)=>sequence[i+j]===x));}
function speechScore({reference,transcript,critical=[],referenceChecked=false}){
 if(referenceChecked!==true)throw Error('Check the reference against the recording before scoring.');
 const a=tokens(reference),b=tokens(transcript);if(!a.length||a.length>1000||b.length>1000)throw Error('Use a nonempty reference and at most 1,000 tokens per transcript.');
 if(!Array.isArray(critical)||critical.length>12||critical.some(x=>typeof x!=='string'||!x.trim()||x.length>120))throw Error('Use up to twelve short critical words or values.');
 let row=Array.from({length:b.length+1},(_,i)=>({cost:i,insertions:i,deletions:0,substitutions:0}));
 for(let i=1;i<=a.length;i++){const next=[{cost:i,insertions:0,deletions:i,substitutions:0}];for(let j=1;j<=b.length;j++){
  const same=a[i-1]===b[j-1],diagonal={...row[j-1],cost:row[j-1].cost+(same?0:1),substitutions:row[j-1].substitutions+(same?0:1)},deletion={...row[j],cost:row[j].cost+1,deletions:row[j].deletions+1},insertion={...next[j-1],cost:next[j-1].cost+1,insertions:next[j-1].insertions+1};next.push([diagonal,deletion,insertion].sort((x,y)=>x.cost-y.cost)[0]);}row=next;}
 const edit=row.at(-1),slots=critical.map(value=>{const sequence=tokens(value);if(!contains(a,sequence))throw Error('A critical value does not occur in the checked reference.');return {value,preserved:contains(b,sequence)};});
 return {schema:1,reference_checked:true,reference_tokens:a.length,hypothesis_tokens:b.length,word_errors:edit.cost,insertions:edit.insertions,deletions:edit.deletions,substitutions:edit.substitutions,word_error_rate:edit.cost/a.length,critical_values:slots,critical_preserved:slots.filter(x=>x.preserved).length,critical_total:slots.length,manual_review:'pending',limitations:['Token-normalized word error rate is not semantic accuracy or a calibrated confidence score.','Writing-system/transliteration differences can increase WER even for equivalent speech.','Critical values use literal token sequences; paraphrases and negation scope require human review.','No universal pass threshold is assigned.']};
}
function audioInfo(bytes,mime){
 if(!Array.isArray(bytes)||bytes.length<32||bytes.length>8*1024*1024||bytes.some(x=>!Number.isInteger(x)||x<0||x>255))throw Error('Use a recording between 32 bytes and 8 MiB.');
 if(!['audio/wav','audio/webm'].includes(mime))throw Error('Use WAV or WebM audio.');const data=Buffer.from(bytes),info={mime,bytes:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex'),signal_analysis:'not_available_for_compressed_audio'};
 if(mime==='audio/webm'){if(data.subarray(0,4).toString('hex')!=='1a45dfa3')throw Error('The file is not an EBML/WebM recording.');return info;}
 if(data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WAVE')throw Error('The recording does not have a WAV header.');let format,pcm;
 for(let i=12;i+8<=data.length;){const n=data.readUInt32LE(i+4),end=i+8+n;if(end>data.length)throw Error('WAV data is incomplete.');const kind=data.toString('ascii',i,i+4);if(kind==='fmt '&&n>=16)format={encoding:data.readUInt16LE(i+8),channels:data.readUInt16LE(i+10),sample_rate:data.readUInt32LE(i+12),bits:data.readUInt16LE(i+22)};if(kind==='data')pcm=data.subarray(i+8,end);i=end+(n%2);}
 if(!format||!pcm||format.encoding!==1||format.bits!==16||![1,2].includes(format.channels)||format.sample_rate<8000||format.sample_rate>96000||pcm.length%(2*format.channels))throw Error('Signal scoring requires complete 16-bit PCM WAV audio.');
 const samples=pcm.length/2;if(!samples)throw Error('The WAV recording has no samples.');let square=0,clipped=0,nearSilent=0;for(let i=0;i<pcm.length;i+=2){const x=pcm.readInt16LE(i)/32768;square+=x*x;if(Math.abs(x)>=.999)clipped++;if(Math.abs(x)<.005)nearSilent++;}
 return {...info,...format,duration_seconds:samples/format.channels/format.sample_rate,rms:Math.sqrt(square/samples),clipped_sample_fraction:clipped/samples,near_silent_sample_fraction:nearSilent/samples,signal_analysis:'observations_only',note:'Signal measurements do not establish intelligibility or sentence completeness.'};
}
module.exports={tokens,contains,speechScore,audioInfo};
