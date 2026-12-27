const {matching}=require('./action-receipts.cjs');
// Separate, tool-free transport. Only approved, concise reply text enters this socket.
function voiceError(code,message){const e=Error(code+': '+message);e.code=code;return e;}
async function messageText(data){
 if(typeof data==='string')return data;
 if(data&&typeof data.text==='function')return data.text();
 if(data instanceof ArrayBuffer)return Buffer.from(data).toString('utf8');
 if(ArrayBuffer.isView(data))return Buffer.from(data.buffer,data.byteOffset,data.byteLength).toString('utf8');
 throw voiceError('VOICE_MESSAGE_FORMAT','Unsupported voice message format.');
}
function receiptVoice({WebSocketImpl,key,model,voiceName,language='English',text,onCancel,verifyTranscript=null,maxAudioBytes=2880000}){
 return new Promise((resolve,reject)=>{
  let ws,settled=false,transcript='',audio=[],bytes=0,sent=false;
  const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);try{ws?.close();}catch{}error?reject(error):resolve(audio);};
  const timer=setTimeout(()=>finish(voiceError('VOICE_TIMEOUT','Verified voice timed out. The result remains in chat.')),25000);
  onCancel?.(()=>finish(voiceError('VOICE_CANCELLED','Verified voice cancelled.')));
  try{ws=new WebSocketImpl('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key='+encodeURIComponent(key));
   ws.addEventListener('open',()=>{if(settled)return;ws.send(JSON.stringify({setup:{model:'models/'+model,generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voiceName||'Zephyr'}}}},systemInstruction:{parts:[{text:'Read the supplied text exactly in '+(language==='Automatic'?'its original language, including mixed-language phrases':language)+', naturally. Preserve its language and wording; do not translate. No additions, conversation or actions.'}]},outputAudioTranscription:{}}}));});
   ws.addEventListener('message',async event=>{try{
    let m;try{m=JSON.parse(await messageText(event.data));}catch(error){throw error.code?error:voiceError('VOICE_INVALID_JSON','The speech service returned an unreadable message.');}if(settled)return;
    if(m.error||m.toolCall){finish(voiceError('VOICE_SERVICE_REJECTED','Verified voice could not be generated.'));return;}
    if(m.setupComplete&&!sent){sent=true;ws.send(JSON.stringify({clientContent:{turns:[{role:'user',parts:[{text}]}],turnComplete:true}}));}
    const c=m.serverContent;if(!c)return;
    if(c.outputTranscription?.text)transcript+=c.outputTranscription.text;
    for(const p of c.modelTurn?.parts||[])if(p.inlineData?.mimeType?.startsWith('audio/pcm')){
     const data=p.inlineData.data;if(typeof data!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(data))throw voiceError('VOICE_INVALID_AUDIO','The speech service returned invalid PCM data.');
     const length=Buffer.from(data,'base64').length;if(!length)continue;if(length%2)throw voiceError('VOICE_INVALID_AUDIO','The PCM sample data is incomplete.');bytes+=length;
     if(bytes>maxAudioBytes)throw voiceError('VOICE_AUDIO_LIMIT','Verified voice exceeded its 60-second playback limit.');audio.push(data);
    }
    if(c.turnComplete){if(!audio.length)finish(voiceError('VOICE_NO_AUDIO','The speech service returned text without audio.'));else if(!matching(transcript,text)&&!(verifyTranscript&&await verifyTranscript({key,expected:text,candidate:transcript,language})))finish(voiceError('VOICE_TEXT_MISMATCH','Voice wording did not match the verified result.'));else finish();}
   }catch(error){finish(error.code?error:voiceError('VOICE_INVALID_RESPONSE','The speech response could not be processed.'));}});
   ws.addEventListener('error',()=>finish(voiceError('VOICE_CONNECTION','Verified voice connection failed.')));
   ws.addEventListener('close',()=>{if(!settled)finish(voiceError('VOICE_CLOSED','Verified voice connection ended.'));});
  }catch{finish(voiceError('VOICE_UNAVAILABLE','Verified voice connection unavailable.'));}
 });
}
module.exports={receiptVoice,messageText};
