const assert=require('node:assert/strict'),fs=require('node:fs'),esbuild=require('esbuild'),{JSDOM}=require('jsdom');
const file=require('node:path').resolve('tests/.storage-overview.cjs');esbuild.buildSync({entryPoints:['ui/StorageOverview.jsx'],bundle:true,platform:'node',external:['react'],outfile:file});
const dom=new JSDOM('<div id="root"></div>',{url:'https://app.invalid'});Object.assign(global,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client'),Component=require(file).default;
(async()=>{const root=createRoot(document.getElementById('root'));let calls=0,fail=false;
 try{
  const call=async(m,p)=>{calls++;assert.equal(m,'GET');assert.equal(p,'/storage/inventory');if(fail)throw Error('secret path');return {usage:{bytes:123,status:'partial'},volume:null,data_root:'D:\\Data',desktop_profile:'D:\\App\\data\\DesktopProfile',profile_outside_data:true,piper_default:'D:\\App\\models\\piper',scope:'Data root only',items:[],measured_at:'fixture'};};
  await act(async()=>root.render(React.createElement(Component,{call})));assert.equal(calls,0,'No startup scan');await act(async()=>document.querySelector('button').click());assert.equal(calls,1);assert(document.body.textContent.includes('lower bound'));assert(document.body.textContent.includes('not enforced'));assert(document.body.textContent.includes('separate location'));assert(document.body.textContent.includes('Unknown'));
  fail=true;await act(async()=>document.querySelector('button').click());assert(document.querySelector('[role="alert"]'));assert(!document.body.textContent.includes('secret path'));
  const session=fs.readFileSync('desktop/conversation-core/text-session.cjs','utf8');assert.equal((session.match(/this.lastCoverage=null;return this.state\(\)/g)||[]).length,3,'New, activated and deleted chats clear stale diagnostics');
  console.log('Storage UI: opt-in inspection, partial/unknown/proposal labels, sanitized failure and chat diagnostic reset passed.');
 }finally{await act(async()=>root.unmount());dom.window.close();fs.rmSync(file,{force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
