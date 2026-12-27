// Uses disposable state, intercepted fixture pages in local Chrome, and real local Ollama.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {TEXT_CHAT_DEFAULTS}=require('../desktop/conversation-core/text-profile.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
async function main(){
 console.log('PC Voice Agent',require('../package.json').version,'| Local Chrome fixture replay');
 const suite=spawnSync(process.execPath,['--test','tests/transcript-context.cjs'],{stdio:'inherit',env:{...process.env,PCVA_REAL_CHROME:'1'}});
 if(suite.status!==0)process.exitCode=1;
 const model=process.argv[2]||'qwen3:8b';
 const tags=await fetch('http://127.0.0.1:11434/api/tags',{signal:AbortSignal.timeout(5000)}).then(r=>r.json());
 if(!tags.models?.some(m=>m.name===model))throw Error('Ollama model is not installed: '+model);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-local-check-'));
 try{
  const store=new ChatStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()});
  const session=new TextSession({...TEXT_CHAT_DEFAULTS,store});
  console.log('Live dialogue sample |',model);
  const socialReplies=new Set();
  const normalize=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  for(const text of ['hi','what u can help with today','oh','hmmm','ok','hmmm2','why u copying me','g--d','g00d','I meant help with researching headlines. How would that work?']){
   const start=Date.now();
   const r=await session.send({text,provider:'ollama',model,webSearch:'off',archiveSearch:'off'});
   console.log(JSON.stringify({user:text,status:r.status,reply:r.reply||null,error:r.error_code,elapsed_ms:Date.now()-start}));
   if(r.reply && ['oh','hmmm','ok','hmmm2','g--d','g00d'].includes(text)){
    const wording=normalize(r.reply);
    if(wording===normalize(text)||socialReplies.has(wording)){
     console.error('Local conversation check found an echo or duplicate reply.');process.exitCode=1;
    }
    socialReplies.add(wording);
   }
   if(!['replied','listening'].includes(r.status)){process.exitCode=1;break;}
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error('Local check incomplete:',e.message);process.exitCode=1;});
