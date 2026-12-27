const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
// Run the production request gate/function with transport substituted, without launching Electron.
const src=fs.readFileSync('desktop/main.cjs','utf8');
const block=src.slice(src.indexOf('const routes='),src.indexOf('app.whenReady()'));
assert(block.startsWith('const routes=')&&block.includes('async function request('));
const calls=[];
const ctx=vm.createContext({endpoint:'http://127.0.0.1:8776',token:'fixture-token',chatStore:null,AbortSignal,Buffer,trace:()=>{},fetch:async(url,init)=>{calls.push({url,init});return {status:200,headers:{get:()=>null}};},decodeResponse:async()=>({id:'fixture-task',status:'review'})});
vm.runInContext(block+'\nglobalThis.testRequest=request;',ctx);
(async()=>{
 const out=await ctx.testRequest('POST','/demo/sandbox');assert.equal(out.status,'review');assert.equal(calls.length,1);assert.equal(calls[0].url,'http://127.0.0.1:8776/demo/sandbox');assert.equal(calls[0].init.headers['X-Agent-Token'],'fixture-token');assert.equal(calls[0].init.method,'POST');
 for(const [method,route] of [['GET','/demo/sandbox'],['POST','/demo/sandbox/extra'],['POST','/demo/arbitrary'],['POST','/demo/sandbox?bypass=1']])await assert.rejects(()=>ctx.testRequest(method,route),/Unsupported request/);
 assert.equal(calls.length,1,'Invalid routes must not reach transport');
 const ui=fs.readFileSync('ui/app.jsx','utf8');assert(ui.includes("setTask(await call('POST','/demo/sandbox'));setPanel('Tasks');"));
 console.log('Desktop sandbox request reaches authenticated transport; invalid variants remain blocked; successful preparation opens Tasks. Transport simulated; no live Electron acceptance claimed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
