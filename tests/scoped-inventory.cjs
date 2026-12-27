const test=require('node:test'),assert=require('node:assert/strict');
const {describe}=require('../desktop/conversation-core/scoped-tabs.cjs');
const {deliberateTaskTurn,executeDeliberatedTaskTurn}=require('../desktop/conversation-core/cognitive-task-arbiter.cjs');
test('current app owns the tab question despite earlier Device Manager context',()=>{
 const history=[{role:'user',text:'open device manager and take ss'}];
 assert.equal(deliberateTaskTurn('ok how many notepad tabs are opened',{history}).scope,'notepad');
 assert.equal(deliberateTaskTurn('is there any ChatGPT tab opened',{history}).tabQuery.toLowerCase(),'chatgpt');
});
test('same title in separate windows counts twice and unknown window stays unknown',()=>{
 const result=describe([{title:'one',process:'chrome',tabs:['A','A']},{title:'two',process:'chrome',tabs:['A']},{title:'three',process:'msedge',tabs:[]}],'browser','');
 assert.match(result.summary,/3 accessible tab/);assert.match(result.summary,/exact total is unknown/);
});
test('failed first action stops compound workflow',async()=>{
 const r=await executeDeliberatedTaskTurn({kind:'compound_cognitive_skill_chain',steps:[{kind:'copy_artifact_to_drive_or_folder',sourcePath:'/missing-source-013763'},{kind:'execute_screenshot'}]});
 assert.equal(r.ok,false);assert.doesNotMatch(r.summary,/Workflow Complete/);
});
test('copy step consumes the verified document on another drive',async()=>{
 const fs=require('fs'),os=require('os'),path=require('path');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'drive-copy-'));
 try{
 const plan=deliberateTaskTurn('open a blank notepad write an article about trees and save to D drive then copy it to C drive');
 const r=await executeDeliberatedTaskTurn(plan,{outputDir:dir});
 assert.equal(r.ok,true);assert.equal(path.dirname(r.saved_file),path.join(dir,'Drive_C'));assert.deepEqual(fs.readFileSync(r.saved_file),fs.readFileSync(path.join(dir,path.basename(r.saved_file))));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('concurrent explicit desktop requests wait and run in order',async()=>{
 const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
 const session=Object.create(TextSession.prototype);session.current={};session.nativeToolAgent=true;session.store={list:()=>({active:'a'})};
 const seen=[];let inFlight=0;
 session.send=async body=>{session.current={};assert.equal(inFlight++,0);seen.push(body.text);await new Promise(r=>setImmediate(r));inFlight--;session.current=null;return {status:'replied'};};
 const requests=['take ss of my one tab','take ss of my two tab'];
 const pending=requests.map(text=>session.submitTurn({text}));
 assert.equal(seen.length,0);session.current=null;session.drainDesktopQueue();await Promise.all(pending);assert.deepEqual(seen,requests);
});
