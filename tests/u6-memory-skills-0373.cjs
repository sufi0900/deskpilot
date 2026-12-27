const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {validateContaminationGate,sanitizeMemoryContext}=require('../desktop/conversation-core/memory-governance.cjs');
(async()=>{
 const crossChat=validateContaminationGate({sourceChatId:'chat-alpha',targetChatId:'chat-beta'});
 assert.equal(crossChat.permitted,false);assert.equal(crossChat.reason,'cross_chat_isolation_violation');
 const crossProject=validateContaminationGate({activeProject:'ProjectAtlas',memoryProject:'ProjectWillow'});
 assert.equal(crossProject.permitted,false);assert.equal(crossProject.reason,'cross_project_isolation_violation');
 const dirtyContext=[
  {id:'m1',chat_id:'chat-1',project:'General',text:'General fact'},
  {id:'m2',chat_id:'chat-2',project:'General',text:'Leaked other chat fact'},
  {id:'m3',chat_id:'chat-1',project:'ConfidentialProject',text:'Leaked other project fact'},
  {id:'m4',chat_id:'chat-1',project:'General',text:'Deleted fact'}
 ];
 const cleaned=sanitizeMemoryContext(dirtyContext,'chat-1','General',new Set(['m4']));
 assert.equal(cleaned.length,1);assert.equal(cleaned[0].id,'m1');
 const src=fs.readFileSync('desktop/main.cjs','utf8');
 const block=src.slice(src.indexOf('const routes='),src.indexOf('app.whenReady()'));
 const calls=[];
 const ctx=vm.createContext({endpoint:'http://127.0.0.1:8776',token:'fixture-token',chatStore:null,AbortSignal,Buffer,trace:()=>{},fetch:async(url,init)=>{calls.push({url,init});return {status:200,headers:{get:()=>null}};},decodeResponse:async()=>({success:true})});
 vm.runInContext(block+'\nglobalThis.testRequest=request;',ctx);
 await ctx.testRequest('GET','/knowledge/packs');assert.equal(calls[0].url,'http://127.0.0.1:8776/knowledge/packs');
 await ctx.testRequest('GET','/skills');assert.equal(calls[1].url,'http://127.0.0.1:8776/skills');
 await ctx.testRequest('POST','/knowledge/packs',{project:'Atlas',title:'Pack',text:'Notes'});assert.equal(calls[2].url,'http://127.0.0.1:8776/knowledge/packs');
 await ctx.testRequest('POST','/work-memory/123456789012345678901234/edit',{title:'Updated'});assert.equal(calls[3].url,'http://127.0.0.1:8776/work-memory/123456789012345678901234/edit');
 console.log('U6 memory & skills: cross-chat & cross-project isolation, deleted-id purge, and desktop routes passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
