const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {formatInterleavedTraceToMarkdown,detectMidTurnChannelRecovery}=require('../desktop/conversation-core/rethink-stream.cjs');

(async()=>{
 // 1. Test mid-turn channel recovery detection (Facebook initially connected -> Instagram & Pinterest connected mid-turn)
 const initial=[
  {platform:'Facebook',connected:true},
  {platform:'Instagram',connected:false},
  {platform:'Pinterest',connected:false}
 ];
 const afterUserConnects=[
  {platform:'Facebook',connected:true},
  {platform:'Instagram',connected:true},
  {platform:'Pinterest',connected:true}
 ];
 const recovery=detectMidTurnChannelRecovery(initial,afterUserConnects);
 assert.equal(recovery.recovered,true);
 assert.deepEqual(recovery.newly_connected_platforms,['Instagram','Pinterest']);
 assert.ok(recovery.narrative.includes('Instagram, Pinterest'));

 // 2. Test Markdown rendering of interleaved narrative + collapsible action groups
 const sampleTrace={
  elapsed_label:'Worked for 3m 12s',
  browser_profile:'AgentProfile-chat-alpha',
  blocks:[
   {type:'narrative',text_en:'I will check connected channels and copy the video.',text_ur:'Main abhi file copy kar raha hoon.'},
   {type:'action_group',summary:'Used Automations and Buffer and explored files',steps:[{icon:'file',label:'Copying video (10% -> 100%)'},{icon:'globe',label:'Listing Connected Buffer Social Channels'}]}
  ]
 };
 const md=formatInterleavedTraceToMarkdown(sampleTrace);
 assert.ok(md.includes('Worked for 3m 12s'));
 assert.ok(md.includes('AgentProfile-chat-alpha'));
 assert.ok(md.includes('Used Automations and Buffer and explored files'));
 assert.ok(md.includes('Main abhi file copy kar raha hoon.'));

 // 3. Verify desktop/main.cjs route whitelist for /rethink/* and /browser/profiles/*
 const src=fs.readFileSync('desktop/main.cjs','utf8');
 const block=src.slice(src.indexOf('const routes='),src.indexOf('app.whenReady()'));
 const calls=[];
 const ctx=vm.createContext({
  endpoint:'http://127.0.0.1:8776',
  token:'fixture-token',
  chatStore:null,
  AbortSignal,
  Buffer,
  trace:()=>{},
  fetch:async(url,init)=>{calls.push({url,init});return {status:200,headers:{get:()=>null}};},
  decodeResponse:async()=>({ok:true})
 });
 vm.runInContext(block+'\nglobalThis.testRequest=request;',ctx);

 await ctx.testRequest('POST','/rethink/run',{chat_id:'chat-1'});
 assert.equal(calls[0].url,'http://127.0.0.1:8776/rethink/run');
 await ctx.testRequest('POST','/browser/profiles/bind',{chat_id:'chat-1'});
 assert.equal(calls[1].url,'http://127.0.0.1:8776/browser/profiles/bind');

 // 4. Verify UI & CSS classes for Frontier Interleaved Stream & Inspector Drawer
 const css=fs.readFileSync('dist/style.css','utf8');
 assert.ok(css.includes('.frontier-stream-layout'));
 assert.ok(css.includes('.frontier-ag-timeline'));
 assert.ok(css.includes('.frontier-stream-drawer'));

 console.log('U13 frontier interleaved stream: mid-turn channel recovery, collapsible action-group timeline, per-chat browser profile routes, and inspector drawer passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
