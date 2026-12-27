const assert=require('node:assert/strict'),vm=require('vm'),fs=require('fs');const event=()=>({addListener(){}});
const tabs=Array.from({length:1300},(_,i)=>({id:i+1,index:i,windowId:2,active:i===0,title:i===1299?'Target Gmail':'Other',url:i===1299?'https://mail.google.com/mail/u/1/#inbox':'https://example.com/'+i}));
let focused=true,sent=[],removed=false;const storage={enabled:true,control:true,browserSessionId:'11111111-1111-1111-1111-111111111111',profileLabel:'Work',browserName:'Chrome'};
const chrome={storage:{local:{get:async()=>storage,set:async x=>Object.assign(storage,x)},onChanged:event()},permissions:{contains:async()=>false,onAdded:event(),onRemoved:event()},tabs:{query:async()=>tabs,get:async id=>{if(removed)throw Error('No tab');return tabs.find(t=>t.id===id);},update:async id=>{for(const t of tabs)t.active=t.id===id;},onUpdated:event(),onRemoved:event(),onActivated:event(),onCreated:event()},windows:{getLastFocused:async()=>({id:2}),update:async()=>{},get:async()=>({focused})},runtime:{connectNative:()=>({postMessage:x=>sent.push(x),onMessage:event(),onDisconnect:event()}),onInstalled:event(),onStartup:event(),onMessage:event()},alarms:{onAlarm:event()}};
const ctx=vm.createContext({crypto:require('crypto').webcrypto,chrome,URL,Date,TextEncoder,setTimeout,importScripts(){}});vm.runInContext(fs.readFileSync('tab-extension/worker.js','utf8'),ctx);
async function run(kind,text='',tab){ctx.c={id:'a'.repeat(24),kind,text,tab,expires:Date.now()/1000+20};await vm.runInContext('command(c)',ctx);return sent.at(-1).result;}
(async()=>{
 await vm.runInContext('publish()',ctx);assert.equal(sent.at(-1).tabs.length,500);
 const found=await run('discover',JSON.stringify({query:'Gmail'}));assert(found.ok);assert.equal(found.content.tabs[0].id,1300);assert.equal(found.content.inventory_total,1300);
 const target=found.content.tabs[0];let result=await run('select','',target);assert(result.verified&&result.content.window_focused);assert(tabs[1299].active);assert(sent.at(-1).tabs.some(t=>t.id===1300),'Selected tab beyond initial snapshot must be retained');
 tabs[1299].url='https://mail.google.com/mail/u/0/#inbox';result=await run('select','',target);assert(!result.ok&&/destination changed|Tab changed/.test(result.error));
 const current=(await run('discover',JSON.stringify({query:'Gmail'}))).content.tabs[0];focused=false;result=await run('select','',current);assert(result.ok&&result.content.tab_selected&&!result.content.window_focused);
 const page=await run('discover',JSON.stringify({query:'Other'}));assert.equal(page.content.next_offset,12);tabs[3].title='Changed';result=await run('discover',JSON.stringify({query:'Other',offset:12,revision:page.content.revision}));assert(!result.ok&&result.error.includes('DISCOVERY_CHANGED'));
 console.log('Navigation extension: source search across 1300 tabs, exact URL identity, active-tab retention, foreground distinction and pagination revision passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
