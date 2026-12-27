const {test}=require('node:test');const assert=require('node:assert/strict');
const {runObservationTask,taskRoute,VERSION}=require('../desktop/conversation-core/task-controller.cjs');
function fixture(actions,provider='gemini'){
 const calls=[];let count=0;
 const call=async(m,p,b)=>{calls.push({p,b});if(p==='/controller/start')return {id:'task'};if(p==='/controller/action')return {url:'https://example.com',title:'Example',text:'untrusted'};if(p==='/controller/finish')return {receipt_version:VERSION,status:b.status,reason:b.reason,provider,model:'test',assistant_reply:'recorded',executed:count>1};};
 const adapterOverride={complete:async()=>{const output=actions[Math.min(count++,actions.length-1)];return {output:provider==='chatgpt'?{reply:JSON.stringify(output)}:output};}};
 return {calls,args:{call,provider,model:'test',chatId:'a',text:'Read example',requestId:'request',signal:new AbortController().signal,adapterOverride}};
}
for(const provider of ['gemini','ollama','chatgpt'])test(provider+' structured loop',async()=>{
 const f=fixture([{action:'open',url:'https://example.com'},{action:'finish'}],provider);const r=await runObservationTask(f.args);
 assert.equal(r.status,'observed');assert.equal(f.calls.filter(c=>c.p==='/controller/action').length,1);assert.equal(f.calls.find(c=>c.p==='/controller/action').b.action_id,'task:0');
});
test('unsupported tool never dispatched',async()=>{const f=fixture([{action:'upload'}]);assert.equal((await runObservationTask(f.args)).status,'failed');assert(!f.calls.some(c=>c.p==='/controller/action'));});
test('blocked compound task no browser actions',async()=>{const f=fixture([{action:'blocked'}]);assert.equal((await runObservationTask(f.args)).status,'blocked');assert.equal(f.calls.filter(c=>c.p!=='/controller/phase').length,2);});
test('empty finish cannot claim observation',async()=>{const f=fixture([{action:'finish'}]);assert.equal((await runObservationTask(f.args)).status,'blocked');});
test('unchanged observations stop without exhausting the budget',async()=>{const f=fixture([{action:'observe'}]);assert.equal((await runObservationTask(f.args)).status,'partial');assert.equal(f.calls.filter(c=>c.p==='/controller/action').length,2);});
test('model failure no replay',async()=>{const f=fixture([]);f.args.adapterOverride.complete=async()=>{throw Error('offline');};assert.equal((await runObservationTask(f.args)).status,'failed');assert.equal(f.calls.filter(c=>c.p!=='/controller/phase').length,2);});
test('abort during non-cooperative model persists cancellation',async()=>{const f=fixture([]),a=new AbortController();f.args.signal=a.signal;f.args.adapterOverride.complete=()=>new Promise(()=>{});const p=runObservationTask(f.args);setImmediate(()=>a.abort());assert.equal((await p).status,'cancelled');assert(!f.calls.some(c=>c.p==='/controller/action'));});
test('admission replay returns status, not actions',async()=>{const f=fixture([]);f.args.call=async(m,p)=>{f.calls.push(p);return p==='/controller/start'?{id:'same',reused:true}:{status:'interrupted'};};assert.equal((await runObservationTask(f.args)).status,'interrupted');assert.deepEqual(f.calls,['/controller/start','/controller/status']);});
test('retry resolves goal from scoped durable record',async()=>{const f=fixture([{action:'blocked'}]);const base=f.args.call;f.args.taskId='old';f.args.call=async(m,p,b)=>p==='/controller/get'?{goal:'Original goal',status:'failed'}:base(m,p,b);await runObservationTask(f.args);assert.equal(f.calls[0].b.goal,'Original goal');});
test('routing distinguishes explanation status retry and cancellation',()=>{
 for(const s of ['Explain how to open a browser','Do not create a folder','Hello'])assert.equal(taskRoute(s).kind,'chat');
 assert.equal(taskRoute('Read https://example.com').kind,'task');assert.equal(taskRoute('continue').kind,'status');assert.equal(taskRoute('Where did you save it?').kind,'file_status');assert.equal(taskRoute('cancel').kind,'cancel');
 const route=taskRoute('try again',[{role:'assistant',execution_receipt:{task_id:'old'}}]);assert.deepEqual(route,{kind:'followup',taskId:'old'});
});
