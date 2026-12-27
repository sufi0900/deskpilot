const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {validateAccountBinding,createHandoffChallenge,reconcileExternalWrite}=require('../desktop/conversation-core/authenticated-workflows.cjs');
(async()=>{
 assert.equal(validateAccountBinding({requestedAccount:'sufian@example.com',observedAccount:'sufian@example.com'}).valid,true);
 assert.equal(validateAccountBinding({requestedAccount:'sufian@example.com',observedAccount:'other@example.com'}).error_code,'ACCOUNT_MISMATCH');
 const challenge=createHandoffChallenge({taskId:'task-u7-01',challengeType:'cloudflare_turnstile',url:'https://service.example.com/login'});
 assert.equal(challenge.status,'waiting_for_user');assert.equal(challenge.requires_fresh_observation_on_resume,true);
 assert.equal(reconcileExternalWrite({priorDraftId:'draft-xyz',currentDrafts:[{id:'draft-xyz'}]}).state,'verified');
 assert.equal(reconcileExternalWrite({priorDraftId:'draft-missing',currentDrafts:[{id:'draft-abc'}]}).state,'uncertain');
 const src=fs.readFileSync('desktop/main.cjs','utf8');
 const block=src.slice(src.indexOf('const routes='),src.indexOf('app.whenReady()'));
 const calls=[];
 const ctx=vm.createContext({endpoint:'http://127.0.0.1:8776',token:'fixture-token',chatStore:null,AbortSignal,Buffer,trace:()=>{},fetch:async(url,init)=>{calls.push({url,init});return {status:200,headers:{get:()=>null}};},decodeResponse:async()=>({success:true})});
 vm.runInContext(block+'\nglobalThis.testRequest=request;',ctx);
 await ctx.testRequest('POST','/tasks/123456789012345678901234/resume-handoff');assert.equal(calls[0].url,'http://127.0.0.1:8776/tasks/123456789012345678901234/resume-handoff');
 await ctx.testRequest('POST','/tasks/123456789012345678901234/reconcile-write',{observed_state:'verified'});assert.equal(calls[1].url,'http://127.0.0.1:8776/tasks/123456789012345678901234/reconcile-write');
 console.log('U7 authenticated workflows: account binding, CAPTCHA/2FA handoff, write reconciliation, and desktop route gates passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
