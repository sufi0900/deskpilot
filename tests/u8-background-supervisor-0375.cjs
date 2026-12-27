const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {ResourceLeaseManager,validateTaskVersionPin,runFaultInjectedSoakCheck}=require('../desktop/conversation-core/background-supervisor.cjs');
(async()=>{
 const soak=runFaultInjectedSoakCheck();
 assert.equal(soak.passed,true);
 assert.equal(soak.concurrent_reads_allowed,true);
 assert.equal(soak.conflicting_writes_serialized,true);
 assert.equal(soak.uncertain_write_replay_blocked,true);
 assert.equal(soak.version_mismatch_paused,true);

 const src=fs.readFileSync('desktop/main.cjs','utf8');
 const block=src.slice(src.indexOf('const routes='),src.indexOf('app.whenReady()'));
 const calls=[];
 const ctx=vm.createContext({endpoint:'http://127.0.0.1:8776',token:'fixture-token',chatStore:null,AbortSignal,Buffer,trace:()=>{},fetch:async(url,init)=>{calls.push({url,init});return {status:200,headers:{get:()=>null}};},decodeResponse:async()=>({passed:true})});
 vm.runInContext(block+'\nglobalThis.testRequest=request;',ctx);
 await ctx.testRequest('GET','/supervisor/status');assert.equal(calls[0].url,'http://127.0.0.1:8776/supervisor/status');
 await ctx.testRequest('POST','/supervisor/soak-run');assert.equal(calls[1].url,'http://127.0.0.1:8776/supervisor/soak-run');
 console.log('U8 background supervisor: resource leases, concurrent reads, serialized writes, version pin recovery, and CP6 soak check passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
