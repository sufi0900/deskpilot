const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {locations,scan,createInventory}=require('../desktop/storage-inventory.cjs');
const {textContext}=require('../desktop/conversation-core/text-context.cjs');
const {ConversationService}=require('../desktop/conversation-core/service.cjs');
(async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'pcva-storage-'));
 try{
  const root=path.join(temp,'data'),profile=path.join(temp,'legacy','DesktopProfile');await fs.mkdir(root);await fs.writeFile(path.join(root,'note'),Buffer.alloc(11));await fs.mkdir(path.join(root,'sub'));await fs.writeFile(path.join(root,'sub','other'),Buffer.alloc(7));
  const manifest=locations({appRoot:temp,dataRoot:root,desktopProfile:profile});assert(manifest.profile_outside_data);assert(manifest.items.every(x=>x.path.startsWith(root+path.sep)));assert(!locations({appRoot:temp,dataRoot:root,desktopProfile:path.join(root,'DesktopProfile')}).profile_outside_data);
  let usage=await scan(root);assert.equal(usage.bytes,18);assert.equal(usage.status,'complete');assert.equal((await scan(root,{maxEntries:1})).status,'partial');assert.equal((await scan(path.join(temp,'missing'))).status,'missing');
  await fs.symlink(temp,path.join(root,'escape'),'dir');usage=await scan(root);assert.equal(usage.bytes,18);assert.equal(usage.links,1);assert.equal(usage.status,'partial');assert.equal((await scan(path.join(root,'escape'))).status,'skipped_link');
  const inventory=createInventory({appRoot:temp,dataRoot:root,desktopProfile:profile});const a=inventory.inspect(),b=inventory.inspect();assert.equal(a,b,'Concurrent scans coalesce');const report=await a;assert.equal(report.budget.enforced,false);assert.equal(report.migration_performed,false);assert.equal(report.history.durable_archive,false);assert.equal(await fs.readFile(path.join(root,'note'),'utf8'),'\0'.repeat(11));assert.equal(report.usage.bytes,18);assert(!JSON.stringify(report).includes('api_key'));assert(report.volume===null||report.volume.available_bytes>=0);
  const history=[{role:'user',text:'z'.repeat(9000)},...Array.from({length:14},(_,i)=>({role:i%2?'assistant':'user',text:'Short '+i}))];
  const c=textContext(history);assert(c.metadata.omitted_messages>0);assert.equal(c.metadata.available_messages,15);assert.equal(c.metadata.token_admission_verified,false);assert.equal(c.messages.length+c.metadata.earlier_user_messages.length+c.metadata.omitted_messages,15);
  let request;const service=new ConversationService({adapters:[{id:'ollama',complete:async r=>{request=r;return {provider:'ollama',model:'fixture',output:{reply:'Answer'}};}}],catalog:{snapshot:()=>({})},policy:'Unchanged policy',responseSchema:{},validateOutput:()=>true,historyAssembler:textContext,omitCapabilityJson:true});
  const result=await service.turn({provider:'ollama',model:'fixture',text:'Follow up',history,session_id:'s',chat_id:'c',turn_id:'t'});
  assert.equal(result.status,'replied');assert.equal(result.context_coverage.omitted_messages,c.metadata.omitted_messages);assert.equal(result.execution_authorized,false);assert.deepEqual(request.messages,[{role:'system',content:'Unchanged policy\n\n'+c.earlierSummary},...c.messages,{role:'user',content:'Follow up'}]);
  const main=await fs.readFile('desktop/main.cjs','utf8');assert(main.includes("if(method==='GET'&&p==='/storage/inventory')return storageInventory.inspect()"));assert(main.indexOf("throw Error('Untrusted sender.')")<main.indexOf("p==='/storage/inventory'"));
  console.log('Storage/context: actual bytes, partial limits, missing paths, link exclusion, split profile, coalescing, no mutation, exact selected context and unchanged provider prompt passed.');
 }finally{await fs.rm(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
