const crypto=require('node:crypto');
const {validatePreferences}=require('../chat-store.cjs');
const {stripMarkdownForSpeech}=require('./voice-delivery.cjs');
// Audio is a delivery session over the same authoritative TextSession and archive.
class UnifiedCall{
 constructor(session){this.session=session;this.current=null;}
 start(body={}){
  const state=this.session.state();
  if(this.current||state.busy)throw Error('Finish the current operation before starting a call.');
  if(body.chat_id!==state.active)throw Error('Conversation changed. Start the call again.');
  const preferences=validatePreferences(body.preferences),taskId=body.taskId||null;
  if(taskId!==null&&!/^[a-f0-9]{24}$/.test(taskId))throw Error('Invalid attached task ID.');
  this.session.store.savePreferences(state.active,preferences);
  const now=Date.now();
  this.current={
   id:crypto.randomBytes(12).toString('hex'),
   chatId:state.active,
   preferences,
   taskId,
   startedAt:now,
   lastHeartbeatAt:now,
   turnCount:0,
   bargeInCount:0
  };
  return {id:this.current.id,chat_id:state.active,shared_history:true};
 }
 check(id){if(!this.current||this.current.id!==id)throw Error('Call session ended.');if(this.session.store.list().active!==this.current.chatId)throw Error('Call conversation changed. Nothing was submitted.');return this.current;}
 async turn(id,body={}){
  const c=this.check(id);
  c.lastHeartbeatAt=Date.now();
  // Stage 4 Barge-In Support: if a previous voice turn in the same active call is still in flight and the user speaks a new utterance, cancel the old turn so the new turn runs immediately
  if(this.session.current&&body.barge_in!==false){
   c.bargeInCount=(c.bargeInCount||0)+1;
   this.session.cancel();
  }
  c.turnCount=(c.turnCount||0)+1;
  const r=await this.session.send({text:body.text,...c.preferences,taskId:c.taskId,modality:'voice_call',fallback:c.preferences.provider==='auto'});
  if(this.current!==c||r.status==='cancelled')throw Error('Call reply cancelled. Check saved history before resending.');
  if(r.status==='listening')return r;
  if(r.status!=='replied')throw Object.assign(Error(r.error_code||'Call reply unavailable. Your submitted instruction remains saved.'),{code:r.error_code});
  // Do not silently truncate a requested detailed spoken answer to 520 characters.
  return {...r,spoken_reply:stripMarkdownForSpeech(r.reply)};
 }
 heartbeat(id){
  const c=this.check(id);
  c.lastHeartbeatAt=Date.now();
  return {
   ok:true,
   id:c.id,
   chat_id:c.chatId,
   uptime_ms:c.lastHeartbeatAt-c.startedAt,
   turn_count:c.turnCount||0,
   barge_in_count:c.bargeInCount||0
  };
 }
 progress(id){
  const c=this.check(id);
  c.lastHeartbeatAt=Date.now();
  const phase=this.session.current?.phase;
  return {
   stage:phase==='searching_web'?'Searching the web':phase?'Thinking':'Preparing the answer',
   uptime_ms:c.lastHeartbeatAt-c.startedAt,
   turn_count:c.turnCount||0,
   barge_in_count:c.bargeInCount||0
  };
 }
 end(id){if(!this.current||id&&this.current.id!==id)return {ended:true};this.session.cancel();this.current=null;return {ended:true};}
 guard(){if(this.current)throw Error('End the voice call before changing conversations, history or settings.');}
 async route(method,path,body){
  if(method==='POST'&&path==='/assistant-call/start')return this.start(body);
  const m=/^\/assistant-call\/([a-f0-9]{24})\/(turn|end|progress|heartbeat)$/.exec(path);
  if(!m)throw Error('Unsupported call request.');
  if(method==='POST'&&m[2]==='turn')return this.turn(m[1],body);
  if(method==='POST'&&m[2]==='end')return this.end(m[1]);
  if(method==='POST'&&m[2]==='heartbeat')return this.heartbeat(m[1]);
  if(method==='GET'&&m[2]==='progress')return this.progress(m[1]);
  throw Error('Unsupported call method.');
 }
}
module.exports={UnifiedCall};
