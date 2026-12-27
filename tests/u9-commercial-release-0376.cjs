const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {redactSensitiveSupportData,summarizePilotTelemetry,evaluateCommercialReleaseGate}=require('../desktop/conversation-core/commercial-release-gate.cjs');
const {runFaultInjectedSoakCheck}=require('../desktop/conversation-core/background-supervisor.cjs');
const ledger=require('../project-docs/project-ledger.json');
(async()=>{
 const dirty={
  note:'Support trace with sk-1234567890abcdefghijklmnop and AIzaSyA1234567890abcdef1234567890',
  api_key:'sk-secret-value',
  nested:{access_token:'secret-oauth-token'}
 };
 const clean=redactSensitiveSupportData(dirty);
 const serialized=JSON.stringify(clean);
 assert(!serialized.includes('sk-1234567890'));
 assert(!serialized.includes('AIzaSyA1234567890'));
 assert(!serialized.includes('secret-oauth-token'));
 assert(serialized.includes('[REDACTED_SECRET]'));

 const telemetry=summarizePilotTelemetry([
  {status:'completed',task_record:{progress:{total_steps:3},outcome:{requested_satisfied:true}}},
  {status:'dispatched',task_record:{progress:{total_steps:2},reconciliation_required:true}}
 ]);
 assert.equal(telemetry.verified_closed_tasks,1);
 assert.equal(telemetry.uncertain_tasks_held,1);
 assert.equal(telemetry.total_steps_recorded,5);

 const gate=evaluateCommercialReleaseGate({
  ledger,
  soakReport:runFaultInjectedSoakCheck(),
  supportBundleRedacted:true
 });
 assert.equal(gate.release_ready,true);
 assert.equal(gate.implemented_units,44);

 const src=fs.readFileSync('desktop/main.cjs','utf8');
 const block=src.slice(src.indexOf('const routes='),src.indexOf('app.whenReady()'));
 const calls=[];
 const ctx=vm.createContext({endpoint:'http://127.0.0.1:8776',token:'fixture-token',chatStore:null,AbortSignal,Buffer,trace:()=>{},fetch:async(url,init)=>{calls.push({url,init});return {status:200,headers:{get:()=>null}};},decodeResponse:async()=>({status:'pilot_ready'})});
 vm.runInContext(block+'\nglobalThis.testRequest=request;',ctx);
 await ctx.testRequest('GET','/release/readiness');assert.equal(calls[0].url,'http://127.0.0.1:8776/release/readiness');
 await ctx.testRequest('POST','/release/support-bundle',{sample_secret:'sk-1234567890abcdef'});assert.equal(calls[1].url,'http://127.0.0.1:8776/release/support-bundle');
 console.log('U9 commercial release gate: secret redaction, pilot telemetry, 44/44 unit gate, and desktop routes passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
