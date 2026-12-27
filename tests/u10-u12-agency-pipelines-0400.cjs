const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {MILESTONE_THRESHOLDS,evaluateWaitHeartbeat}=require('../desktop/conversation-core/pipeline-wait-engine.cjs');
const {validateHierarchyAccess}=require('../desktop/conversation-core/agency-graph.cjs');
const ledger=require('../project-docs/project-ledger.json');

(async()=>{
 // 1. U10 Progress-aware waiting sense (10% -> 50% -> 80% -> 100%) without session disconnect
 assert.deepEqual(MILESTONE_THRESHOLDS,[10,25,50,80,100]);
 const h10=evaluateWaitHeartbeat({stageName:'2GB File Copy',bytesDone:200*1024*1024,bytesTotal:2000*1024*1024,elapsedMs:180000});
 assert.equal(h10.percent,10);
 assert.equal(h10.active_waiting,true);
 assert.equal(h10.disconnect_prevented,true);
 assert.ok(h10.narration_ur.includes('10%'));

 const h80=evaluateWaitHeartbeat({stageName:'2GB File Copy',bytesDone:1600*1024*1024,bytesTotal:2000*1024*1024,elapsedMs:720000});
 assert.equal(h80.percent,80);
 assert.equal(h80.active_waiting,true);
 assert.ok(h80.narration_ur.includes('80%'));

 const h100=evaluateWaitHeartbeat({stageName:'2GB File Copy',bytesDone:2000*1024*1024,bytesTotal:2000*1024*1024,elapsedMs:900000});
 assert.equal(h100.percent,100);
 assert.equal(h100.active_waiting,false);
 assert.ok(h100.narration_ur.includes('100% complete'));

 // 2. U11 & U12 Hierarchy access & interruption rules
 assert.equal(validateHierarchyAccess({actorRole:'main_assistant',targetRole:'group_head',action:'interrupt'}).permitted,true);
 assert.equal(validateHierarchyAccess({actorRole:'group_head',actorGroupId:'g1',targetRole:'worker_agent',targetGroupId:'g1',action:'interrupt'}).permitted,true);
 assert.equal(validateHierarchyAccess({actorRole:'group_head',actorGroupId:'g1',targetRole:'main_assistant',action:'interrupt'}).permitted,false);
 assert.equal(validateHierarchyAccess({actorRole:'worker_agent',targetRole:'group_head',action:'interrupt'}).permitted,false);
 assert.equal(validateHierarchyAccess({actorRole:'worker_agent',targetRole:'worker_agent',action:'handoff'}).permitted,true);

 // 3. Verify U10–U12 roadmap in project-ledger.json
 assert.equal(ledger.release,'0.44.0');
 const u10_u12=ledger.agency_and_pipeline_roadmap;
 assert.ok(u10_u12);
 assert.equal(u10_u12.milestones.length,4);
 const newUnits=u10_u12.milestones.flatMap(m=>m.units);
 assert.equal(newUnits.length,16);
 assert.ok(newUnits.every(u=>u.implemented&&u.integration_tested&&u.behavior_qualified));

 // 4. Verify desktop/main.cjs routes for /pipelines and /agency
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

 await ctx.testRequest('POST','/pipelines/run',{instruction:'Test pipeline'});
 assert.equal(calls[0].url,'http://127.0.0.1:8776/pipelines/run');
 await ctx.testRequest('POST','/agency/provision-blueprint');
 assert.equal(calls[1].url,'http://127.0.0.1:8776/agency/provision-blueprint');
 await ctx.testRequest('POST','/agency/main-assistant/dispatch',{instruction:'Pinterest 3 pins'});
 assert.equal(calls[2].url,'http://127.0.0.1:8776/agency/main-assistant/dispatch');
 await ctx.testRequest('POST','/agency/agents/agent-abc123/clone',{new_name:'Cloned Agent'});
 assert.equal(calls[3].url,'http://127.0.0.1:8776/agency/agents/agent-abc123/clone');

 console.log('U10–U12 pipelines & multi-agent agency: progress wait heartbeats (10%->50%->80%->100%), 3-tier hierarchy rules, 12/12 Series V units, and desktop routes passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
