const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {assertAllowed}=require('../desktop/backend-routes.cjs');const {ChatStore}=require('../desktop/chat-store.cjs');const {taskRoute}=require('../desktop/conversation-core/task-controller.cjs');
test('desktop admits controller lifecycle and cancel, rejects unlisted paths',()=>{
 for(const route of ['start','action','finish','get','status','phase','context'])assert.doesNotThrow(()=>assertAllowed('POST','/controller/'+route));
 assert.doesNotThrow(()=>assertAllowed('POST','/agent/unified-cancel'));
 for(const [m,p] of [['GET','/controller/start'],['POST','/controller/delete'],['POST','/controller/start/other']])assert.throws(()=>assertAllowed(m,p),{code:'BACKEND_ROUTE_UNSUPPORTED'});
 const main=fs.readFileSync(path.join(__dirname,'../desktop/main.cjs'),'utf8');assert(main.includes("require('./backend-routes.cjs')"));assert(main.includes('assertAllowed(method,p)'));
});
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
test('101 new chats preserve old history; receipts survive reload for retries',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-boundary-'));try{
  let store=new ChatStore(dir,safe);store.load();const id=store.list().active,tid='a'.repeat(32);
  store.append(id,{role:'assistant',text:'Observed page',execution_receipt:{task_id:tid,status:'observed',receipt_version:'phase2-0.44.3',secret:'discard'}});
  for(let i=0;i<101;i++)store.create();
  store=new ChatStore(dir,safe);assert.equal(store.list().chats.length,102);const history=store.history(id).messages;
  assert.equal(history[0].text,'Observed page');assert.equal(history[0].execution_receipt.secret,undefined);assert.equal(taskRoute('try again',history).taskId,tid);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
