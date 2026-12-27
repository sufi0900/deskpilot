const {test}=require('node:test'),assert=require('node:assert/strict');
const {simpleGoal,runObservationTask,taskRoute}=require('../desktop/conversation-core/task-controller.cjs');
const {progressView}=require('../ui/execution-progress.cjs');
function setup(goal,answer){
 const calls=[];let modelCalls=0;
 const source='North Korea is considered a powerhouse in women’s football. The article describes the national teams and competitions.';
 const call=async(m,p,b)=>{require('../desktop/backend-routes.cjs').assertAllowed(m,p);calls.push({p,b});if(p==='/controller/start')return {id:'a'.repeat(32)};if(p==='/controller/phase')return {};if(p==='/controller/action')return {url:b.args.url||'https://example.com',title:'Example',text:source};if(p==='/controller/finish')return b;};
 const args={call,chatId:'chat',text:goal,provider:'ollama',model:'qwen3:8b',signal:new AbortController().signal,adapterOverride:{complete:async req=>{modelCalls++;return answer?answer(req,source):{output:{action:'observe'}};}}};
 return {args,calls,count:()=>modelCalls,source};
}
test('reported Wikipedia read captures once and selects grounded passages',async()=>{
 const f=setup("ok can u now read https://en.wikipedia.org/wiki/Women's_football_in_North_Korea",(req,text)=>({output:{points:[text.slice(0,57),'invented passage absent from source']}}));
 const out=await runObservationTask(f.args);assert.equal(out.status,'observed');assert.equal(f.calls.filter(c=>c.p==='/controller/action').length,1);assert.equal(f.count(),1);assert.equal(out.points.length,1);assert(f.source.includes(out.points[0]));assert.equal(f.calls.find(c=>c.p==='/controller/phase').b.stage,'summarizing');
});
test('open-only primitive ends on navigation evidence without another model call',async()=>{
 const f=setup('Can you open a new tab, caregpd.com?');const r=await runObservationTask(f.args);assert.equal(r.status,'observed');assert.equal(f.count(),0);assert.equal(f.calls.find(c=>c.p==='/controller/action').b.args.url,'https://caregpd.com');
});
test('unresponsive optional key-point model cannot invalidate successful capture',async()=>{
 const f=setup('Read https://example.com',()=>new Promise(()=>{}));f.args.summaryTimeoutMs=10;
 // Keep process alive while native AbortSignal timeout is pending.
 const hold=setTimeout(()=>{},200);try{assert.equal((await runObservationTask(f.args)).status,'observed');}finally{clearTimeout(hold);}
});
test('repeat navigation stops before opening a second identical tab',async()=>{
 const f=setup('Inspect these browser pages',()=>({output:{action:'open',url:'https://example.com',purpose:'Find the relevant page text'}}));assert.equal((await runObservationTask(f.args)).status,'partial');assert.equal(f.calls.filter(c=>c.p==='/controller/action').length,1);
});
test('model failure after capture preserves partial evidence',async()=>{
 let n=0;const f=setup('Inspect browser pages',()=>{if(n++)throw Error('offline');return {output:{action:'observe'}};});assert.equal((await runObservationTask(f.args)).status,'partial');
});
test('compound requests and explanation are not misclassified as simple navigation',()=>{
 for(const goal of ['Open https://example.com and download the image','Read https://example.com and https://other.com','Explain how to open https://example.com','Read https://example.com then save it'])assert.equal(simpleGoal(goal),null);
 assert.equal(taskRoute('what u can do').kind,'capabilities');
});
test('progress rejects stale tasks and preserves lifecycle/timing without empty seconds',()=>{
 const p={active:true,created_at:10,current_highlight:'Opening example.com',steps:[{label:'Opening example.com',state:'running',at_seconds:0,purpose:'Read the requested page'}]};
 assert.equal(progressView(p,20000).steps.length,0);let v=progressView(p,10000);assert.equal(v.steps[0].time,'0.0s');assert.equal(v.steps[0].state,'running');delete p.steps[0].at_seconds;assert.equal(progressView(p,10000).steps[0].time,null);p.active=false;assert.equal(progressView(p,10000).steps.length,0);
});
test('page reader prefers main content over navigation and reports truncation',()=>{
 const fs=require('node:fs');const read=fs.readFileSync(require('node:path').join(__dirname,'../agent/page_text.js'),'utf8');
 let JSDOM;try{({JSDOM}=require('jsdom'));}catch{}
 if(JSDOM){
  const dom=new JSDOM('<body><nav>Navigation noise</nav><main><aside>Toolbar noise</aside><p>'+('Article text '.repeat(5000))+'</p></main></body>',{runScripts:'outside-only'});
  Object.defineProperty(dom.window.HTMLElement.prototype,'innerText',{get(){return this.textContent;}});
  const packet=dom.window.eval('('+read+')()');assert(packet.text.startsWith('Article text'));assert(!packet.text.includes('Navigation noise'));assert(!packet.text.includes('Toolbar noise'));assert.equal(packet.text.length,48000);assert.equal(packet.text_truncated,true);assert.equal(packet.text_scope,'loaded main content');dom.window.close();
 }else{
  const mainNode={textContent:'Article text '.repeat(5000),parentElement:null,cloneNode(){return {textContent:this.textContent,querySelectorAll(sel){if(sel.includes('nav,header'))return [{remove(){}}];if(sel.includes('img[alt]'))return [];if(sel.includes('h1,h2'))return [{textContent:mainNode.textContent,parentElement:null}];return [];}};}};
  const vm=require('node:vm');const packet=vm.runInNewContext('('+read+')()',{document:{body:{},documentElement:{scrollHeight:2000},querySelector(s){return s==='main'?mainNode:null;},createTextNode(t){return t;}},window:{scrollY:0,innerHeight:800}});
  assert(packet.text.startsWith('Article text'));assert.equal(packet.text.length,48000);assert.equal(packet.text_truncated,true);assert.equal(packet.text_scope,'loaded main content');
 }
});
