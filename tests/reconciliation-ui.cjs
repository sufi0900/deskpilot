const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{JSDOM}=require('jsdom'),esbuild=require('esbuild');
const out=path.join(__dirname,'.reconciliation-ui.cjs');
esbuild.buildSync({entryPoints:['ui/TaskReconciliation.jsx'],bundle:true,platform:'node',external:['react'],outfile:out});
const dom=new JSDOM('<div id="root"></div>',{url:'https://app.invalid'});Object.assign(global,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client'),Component=require(out).default;
(async()=>{
 const src=fs.readFileSync('desktop/main.cjs','utf8'),block=src.slice(src.indexOf('const routes='),src.indexOf('app.whenReady()'));const transported=[];
 const ctx=vm.createContext({endpoint:'http://127.0.0.1:8776',token:'fixture',chatStore:null,AbortSignal,Buffer,trace:()=>{},fetch:async(url,init)=>{transported.push({url,init});return {status:200,headers:{get:()=>null}};},decodeResponse:async()=>({})});vm.runInContext(block+'\nglobalThis.requestForTest=request;',ctx);
 const id='a'.repeat(24);await ctx.requestForTest('GET','/tasks/'+id+'/reconciliation');await ctx.requestForTest('POST','/tasks/'+id+'/reconcile',{snapshot:'fixture',decision:'hold'});assert.equal(transported.length,2);assert.equal(transported[1].init.headers['X-Agent-Token'],'fixture');
 for(const [method,route] of [['POST','/tasks/'+id+'/reconciliation'],['GET','/tasks/'+id+'/reconcile'],['POST','/tasks/bad/reconcile'],['POST','/tasks/'+id+'/reconcile/extra']])await assert.rejects(()=>ctx.requestForTest(method,route),/Unsupported request/);assert.equal(transported.length,2);
 let reads=0,fail=true,updated=[];const calls=[];const task={id,status:'interrupted'};
 const review=()=>({snapshot:'snapshot-'+reads,verified_steps:1,uncertain_effects_remain:true,operations:[{step_index:0,state:'verified'},{step_index:1,state:'uncertain'}],available_decisions:['hold','abandon'],eligible:true});
 const call=async(m,p,b)=>{calls.push({m,p,b});if(m==='GET'){reads++;return review();}if(fail){fail=false;throw Error('STALE_RECONCILIATION: Refresh review.');}assert.equal(b.snapshot,'snapshot-2');assert.deepEqual(Object.keys(b).sort(),['decision','snapshot']);return {task:{...task,status:b.decision==='abandon'?'cancelled':'interrupted'},review:{...review(),last_decision:{decision:b.decision},eligible:b.decision!=='abandon',available_decisions:b.decision==='abandon'?[]:['hold','abandon']}};};
 const root=createRoot(document.getElementById('root')),button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text),click=async text=>{assert(button(text),text);await act(async()=>button(text).click());};
 try{
  await act(async()=>root.render(React.createElement(Component,{task,call,onTask:t=>updated.push(t)})));
  assert(!button('Close without replay'));await click('Review recovery options');assert(document.body.textContent.includes('Uncertain effects remain.'));await click('Keep on hold');assert(document.querySelector('[role="alert"]').textContent.includes('STALE_RECONCILIATION'));assert(!button('Close without replay'));assert.equal(updated.length,0);
  await click('Review recovery options');await click('Keep on hold');assert(document.body.textContent.includes('Last recorded decision: hold'));await click('Close without replay');assert.equal(updated.at(-1).status,'cancelled');assert(!button('Close without replay'));assert(document.body.textContent.includes('Uncertain effects remain.'));
  assert(calls.every(c=>!c.p.endsWith('/approve')&&!c.p.endsWith('/resume-fixture')));
  await act(async()=>root.render(React.createElement(Component,{task:{...task,status:'completed'},call,onTask:()=>{}})));assert.equal(document.getElementById('root').textContent,'');
  console.log('Recovery UI: inspect first, stale refresh, hold/close, retained uncertainty, no execution request; exact desktop routes reach authenticated simulated transport.');
 }finally{await act(async()=>root.unmount());dom.window.close();fs.rmSync(out,{force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
