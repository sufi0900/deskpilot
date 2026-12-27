const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');

const {ProviderVault,detectProviderFromKey,maskApiKey}=require('../desktop/provider-vault.cjs');
const {openaiCompatAdapter,anthropicAdapter}=require('../desktop/conversation-core/adapters.cjs');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');

function mockSafeStorage(){
 return {
  isEncryptionAvailable:()=>true,
  encryptString:s=>Buffer.from('ENC:'+Buffer.from(s,'utf8').toString('base64'),'utf8'),
  decryptString:b=>{
   const str=Buffer.from(b).toString('utf8');
   if(!str.startsWith('ENC:'))throw Error('bad enc');
   return Buffer.from(str.slice(4),'base64').toString('utf8');
  }
 };
}

test('detectProviderFromKey identifies major provider key prefixes',()=>{
 assert.equal(detectProviderFromKey('AIzaSyD1234567890abcdefghijk').provider,'gemini');
 assert.equal(detectProviderFromKey('sk-ant-api03-1234567890abcdefghijk').provider,'anthropic');
 assert.equal(detectProviderFromKey('gsk_1234567890abcdefghijklmnop').provider,'groq');
 assert.equal(detectProviderFromKey('sk-or-v1-1234567890abcdefghijk').provider,'openrouter');
 assert.equal(detectProviderFromKey('xai-1234567890abcdefghijklmnop').provider,'xai');
 assert.equal(detectProviderFromKey('sk-proj-1234567890abcdefghijk').provider,'openai');
 assert.equal(detectProviderFromKey('not-a-key'),null);
});

test('ProviderVault encrypts keys, reloads cleanly, and computes Smart Auto order',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'deskpilot-vault-'));
 try{
  const safe=mockSafeStorage();
  const v1=new ProviderVault({root:dir,safeStorage:safe});
  v1.save({provider:'openai',key:'sk-proj-1234567890abcdefghijk',model:'gpt-4.1-mini',setAsDefault:true,markSetupComplete:true});
  v1.save({provider:'anthropic',key:'sk-ant-api03-1234567890abcdefghijk',model:'claude-sonnet-4-5'});
  assert.deepEqual(v1.getConfiguredCloudOrder(),['openai','anthropic']);

  const v2=new ProviderVault({root:dir,safeStorage:safe});
  assert.equal(v2.getKey('openai'),'sk-proj-1234567890abcdefghijk');
  assert.equal(v2.getKey('anthropic'),'sk-ant-api03-1234567890abcdefghijk');
  assert.equal(v2.config.defaultProvider,'openai');
  assert.equal(v2.config.setupCompleted,true);
  assert.equal(maskApiKey('AIzaSyD1234567890abcdefghijk'),'AIza••••hijk');
  assert.equal(v2.statusSync().providers.openai.keyHint,'sk-proj-••••hijk');

  v2.clear({provider:'openai'});
  assert.equal(v2.getKey('openai'),'');
  assert.deepEqual(v2.getConfiguredCloudOrder(),['anthropic']);
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('openaiCompatAdapter calls /chat/completions with Bearer auth and parses reply',async()=>{
 let captured=null;
 const fetchImpl=async(url,opts)=>{
  captured={url,opts,body:JSON.parse(opts.body)};
  return {
   ok:true,
   status:200,
   json:async()=>({
    model:'gpt-4.1-mini-2026',
    choices:[{message:{content:'Hello from OpenAI!'}}],
    usage:{prompt_tokens:12,completion_tokens:5}
   })
  };
 };
 const adapter=openaiCompatAdapter({id:'openai',baseUrl:'https://api.openai.com/v1',key:'sk-proj-secret1234567890',fetchImpl,ordinaryText:true});
 const res=await adapter.complete({model:'gpt-4.1-mini',messages:[{role:'system',content:'Be brief.'},{role:'user',content:'Hi'}]});
 assert.equal(captured.url,'https://api.openai.com/v1/chat/completions');
 assert.equal(captured.opts.headers.Authorization,'Bearer sk-proj-secret1234567890');
 assert.equal(res.provider,'openai');
 assert.equal(res.output.reply,'Hello from OpenAI!');
 assert.equal(res.reported_model_version,'gpt-4.1-mini-2026');
});

test('anthropicAdapter calls /messages with x-api-key and merges system/user cleanly',async()=>{
 let captured=null;
 const fetchImpl=async(url,opts)=>{
  captured={url,opts,body:JSON.parse(opts.body)};
  return {
   ok:true,
   status:200,
   json:async()=>({
    model:'claude-sonnet-4-5',
    content:[{type:'text',text:'Hello from Claude!'}],
    usage:{input_tokens:10,output_tokens:4}
   })
  };
 };
 const adapter=anthropicAdapter({key:'sk-ant-secret1234567890',fetchImpl,ordinaryText:true});
 const res=await adapter.complete({model:'claude-sonnet-4-5',messages:[{role:'system',content:'Sys'},{role:'user',content:'A'},{role:'user',content:'B'}]});
 assert.equal(captured.url,'https://api.anthropic.com/v1/messages');
 assert.equal(captured.opts.headers['x-api-key'],'sk-ant-secret1234567890');
 assert.equal(captured.body.system,'Sys');
 assert.equal(captured.body.messages.length,1);
 assert.equal(captured.body.messages[0].content,'A\n\nB');
 assert.equal(res.output.reply,'Hello from Claude!');
});

test('TextSession Smart Auto automatically uses user-configured OpenRouter key first',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'deskpilot-chat-'));
 try{
  const safe=mockSafeStorage();
  const vault=new ProviderVault({root:dir,safeStorage:safe});
  vault.save({provider:'openrouter',key:'sk-or-v1-1234567890abcdefghijk',model:'deepseek/deepseek-chat-v3-0324:free',setAsDefault:true,markSetupComplete:true});
  let hitUrl='';
  const fetchImpl=async(url)=>{
   hitUrl=String(url);
   return {
    ok:true,
    status:200,
    json:async()=>({
     model:'deepseek/deepseek-chat-v3-0324:free',
     choices:[{message:{content:'OpenRouter reply works!'}}],
     usage:{prompt_tokens:15,completion_tokens:6}
    })
   };
  };
  const store=new ChatStore(path.join(dir,'chat'),safe);
  const session=new TextSession({store,providerVault:vault,fetchImpl,enableAutoWebSearch:false,autoFailover:true});
  const out=await session.send({text:'Explain what an API is in one sentence.',provider:'auto',model:'auto',webSearch:'off'});
  assert.equal(out.status,'replied');
  assert.equal(hitUrl,'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(out.reply,'OpenRouter reply works!');
  const savedHist=store.history(store.list().active).messages;
  const lastAssistant=savedHist.at(-1);
  assert.equal(lastAssistant.provider_used,'openrouter');
  assert.equal(lastAssistant.model_used,'deepseek/deepseek-chat-v3-0324:free');
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('TextSession Standalone works with Anthropic Claude and Local LM Studio',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'deskpilot-multi-'));
 try{
  const safe=mockSafeStorage();
  const vault=new ProviderVault({root:dir,safeStorage:safe});
  vault.save({provider:'anthropic',key:'sk-ant-api03-1234567890abcdefghijk',model:'claude-sonnet-4-5'});
  vault.save({provider:'lmstudio',baseUrl:'http://127.0.0.1:1234/v1',model:'llama-3.2-3b-instruct'});
  const hits=[];
  const fetchImpl=async(url)=>{
   const u=String(url);
   hits.push(u);
   if(u.includes('anthropic.com')){
    return {ok:true,status:200,json:async()=>({model:'claude-sonnet-4-5',content:[{type:'text',text:'Claude standalone OK!'}]})};
   }
   return {ok:true,status:200,json:async()=>({model:'llama-3.2-3b-instruct',choices:[{message:{content:'LM Studio local OK!'}}]})};
  };
  const store=new ChatStore(path.join(dir,'chat'),safe);
  const session=new TextSession({store,providerVault:vault,fetchImpl,enableAutoWebSearch:false});
  const r1=await session.send({text:'Say hello from Claude.',provider:'anthropic',model:'claude-sonnet-4-5',webSearch:'off',fallback:false});
  assert.equal(r1.status,'replied');
  assert.equal(r1.reply,'Claude standalone OK!');
  const r2=await session.send({text:'Say hello locally.',provider:'lmstudio',model:'llama-3.2-3b-instruct',webSearch:'off',fallback:false});
  assert.equal(r2.status,'replied');
  assert.equal(r2.reply,'LM Studio local OK!');
  assert.ok(hits.some(u=>u==='https://api.anthropic.com/v1/messages'));
  assert.ok(hits.some(u=>u==='http://127.0.0.1:1234/v1/chat/completions'));
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('All desktop/main.cjs startup modules load cleanly without missing requires',()=>{
 const startupModules=[
  '../desktop/conversation-controller.cjs',
  '../desktop/reply-grounding.cjs',
  '../desktop/gemini.cjs',
  '../desktop/audit-trace.cjs',
  '../desktop/behavior-manifest.cjs',
  '../desktop/network-diagnostics.cjs',
  '../desktop/backend-routes.cjs',
  '../desktop/backend-log.cjs',
  '../desktop/communication-qualification.cjs',
  '../desktop/chat-store.cjs',
  '../desktop/provider-vault.cjs',
  '../desktop/updater.cjs',
  '../desktop/reasoning-provider.cjs',
  '../desktop/speech-output.cjs',
  '../desktop/piper-output.cjs',
  '../desktop/transcript-refiner.cjs',
  '../desktop/storage-inventory.cjs',
  '../desktop/chromium-socket.cjs',
  '../desktop/conversation-core/text-session.cjs',
  '../desktop/conversation-core/text-transport.cjs',
  '../desktop/conversation-core/text-profile.cjs',
  '../desktop/conversation-core/unified-migration.cjs',
  '../desktop/conversation-core/unified-call.cjs',
  '../desktop/conversation-core/aci-world-state-index.cjs'
 ];
 for(const mod of startupModules){
  assert.doesNotThrow(()=>require(mod),`Failed to load startup module: ${mod}`);
 }
});

test('AppUpdater compares semver, parses SHA256SUMS, and detects newer releases',async()=>{
 const {AppUpdater,isNewerVersion,parseSha256Sums}=require('../desktop/updater.cjs');
 assert.equal(isNewerVersion('2.2.0','2.1.0'),true);
 assert.equal(isNewerVersion('2.1.0','2.1.0'),false);
 assert.equal(isNewerVersion('2.0.9','2.1.0'),false);
 const sampleHash='a'.repeat(64);
 assert.equal(parseSha256Sums(`${sampleHash}  DeskPilot-Setup-2.2.0.exe\n`,'DeskPilot-Setup-2.2.0.exe'),sampleHash);
 const updater=new AppUpdater({
  currentVersion:'2.1.0',
  isPackaged:true,
  fetchImpl:async()=>({
   ok:true,
   status:200,
   json:async()=>({
    tag_name:'v2.2.0',
    html_url:'https://github.com/sufi0900/deskpilot/releases/tag/v2.2.0',
    assets:[
     {name:'DeskPilot-Setup-2.2.0.exe',size:160000000,browser_download_url:'https://example.com/DeskPilot-Setup-2.2.0.exe'},
     {name:'SHA256SUMS.txt',size:90,browser_download_url:'https://example.com/SHA256SUMS.txt'}
    ]
   })
  })
 });
 const st=await updater.check();
 assert.equal(st.status,'available');
 assert.equal(st.updateAvailable,true);
 assert.equal(st.latestVersion,'2.2.0');
 assert.equal(st.assetName,'DeskPilot-Setup-2.2.0.exe');
});

test('Live model discovery, 3-tier Auto ranking, custom models, and 404 self-healing work cleanly',async()=>{
 const {rankModelsForTier}=require('../desktop/provider-vault.cjs');
 const gemIds=['gemini-2.5-pro','gemini-2.5-flash','gemini-2.5-flash-lite','gemini-2.0-flash'];
 assert.equal(rankModelsForTier('gemini',gemIds,'best'),'gemini-2.5-pro');
 assert.equal(rankModelsForTier('gemini',gemIds,'balanced'),'gemini-2.5-flash');
 assert.equal(rankModelsForTier('gemini',gemIds,'fast'),'gemini-2.5-flash-lite');

 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'deskpilot-live-models-'));
 try{
  const safe=mockSafeStorage();
  const fetchImpl=async(url)=>{
   const u=String(url);
   if(u.includes('/models?pageSize=')){
    return {
     ok:true,
     status:200,
     json:async()=>({
      models:[
       {name:'models/gemini-2.5-pro',displayName:'Gemini 2.5 Pro',supportedGenerationMethods:['generateContent']},
       {name:'models/gemini-2.5-flash',displayName:'Gemini 2.5 Flash',supportedGenerationMethods:['generateContent']},
       {name:'models/gemini-2.5-flash-lite',displayName:'Gemini 2.5 Flash Lite',supportedGenerationMethods:['generateContent']},
       {name:'models/text-embedding-004',displayName:'Embedding',supportedGenerationMethods:['embedContent']}
      ]
     })
    };
   }
   if(u.includes('retired-model')){
    return {ok:false,status:404,text:async()=>'{"error":{"message":"not found"}}'};
   }
   return {
    ok:true,
    status:200,
    json:async()=>({
     modelVersion:'gemini-2.5-flash',
     candidates:[{finishReason:'STOP',content:{parts:[{text:'Self-healed reply OK!'}]}}],
     usageMetadata:{promptTokenCount:10,candidatesTokenCount:5}
    })
   };
  };
  const vault=new ProviderVault({root:dir,safeStorage:safe,fetchImpl});
  vault.save({provider:'gemini',key:'AIzaSyD1234567890abcdefghijk',model:'auto:best'});
  const live=await vault.fetchLiveModels({provider:'gemini'});
  assert.equal(live.source,'live');
  assert.equal(live.count,3);
  assert.equal(live.recommended.best,'gemini-2.5-pro');
  assert.equal(live.recommended.balanced,'gemini-2.5-flash');
  assert.equal(live.recommended.fast,'gemini-2.5-flash-lite');

  const resolvedBest=await vault.resolveModelForExecution('gemini','auto:best');
  assert.equal(resolvedBest,'gemini-2.5-pro');
  vault.addCustomModel({provider:'gemini',modelId:'gemini-exp-custom-preview'});
  assert.ok(vault.getMergedModelList('gemini').some(m=>m.id==='gemini-exp-custom-preview'));

  // Test 404 self-healing on a retired model ID
  const store=new ChatStore(path.join(dir,'chat'),safe);
  const session=new TextSession({store,providerVault:vault,fetchImpl,enableAutoWebSearch:false});
  const out=await session.send({text:'Hello after model retirement',provider:'gemini',model:'gemini-retired-model',webSearch:'off',fallback:false});
  assert.equal(out.status,'replied');
  assert.equal(out.reply,'Self-healed reply OK!');
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('AppUpdater supports 2-step download with Range resume, SHA-256 verify, and post-update What\'s New marker',async()=>{
 const crypto=require('node:crypto');
 const {AppUpdater}=require('../desktop/updater.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'deskpilot-upd-'));
 try{
  const payload=Buffer.from('FAKE-INSTALLER-PAYLOAD-DESKPILOT-2.3.0-TEST');
  const expectedSha=crypto.createHash('sha256').update(payload).digest('hex');
  let callNum=0;
  const fetchImpl=async(url,opts={})=>{
   const u=String(url);
   if(u.includes('api.github.com')){
    return {
     ok:true,status:200,
     json:async()=>({
      tag_name:'v2.3.0',
      body:'Added interactive update modal and network resume.',
      html_url:'https://github.com/sufi0900/deskpilot/releases/tag/v2.3.0',
      assets:[
       {name:'DeskPilot-Setup-2.3.0.exe',size:payload.length,browser_download_url:'https://example.com/DeskPilot-Setup-2.3.0.exe'},
       {name:'SHA256SUMS.txt',size:90,browser_download_url:'https://example.com/SHA256SUMS.txt'}
      ]
     })
    };
   }
   if(u.includes('SHA256SUMS.txt')){
    return {ok:true,status:200,text:async()=>`${expectedSha}  DeskPilot-Setup-2.3.0.exe\n`};
   }
   callNum++;
   const range=opts?.headers?.Range||'';
   if(callNum===1){
    // Simulate network drop halfway through first download attempt!
    const half=payload.subarray(0,15);
    return {
     ok:true,status:200,
     headers:{get:k=>k.toLowerCase()==='content-length'?String(payload.length):null},
     body:{getReader:()=>{let sent=false;return {read:async()=>{if(!sent){sent=true;return {done:false,value:half};}throw Error('network ECONNRESET');},cancel:async()=>{}};}}
    };
   }
   // Second attempt must send Range header and complete cleanly!
   assert.equal(range,'bytes=15-');
   const rest=payload.subarray(15);
   return {
    ok:true,status:206,
    headers:{get:k=>k.toLowerCase()==='content-length'?String(rest.length):null},
    body:{getReader:()=>{let sent=false;return {read:async()=>{if(!sent){sent=true;return {done:false,value:rest};}return {done:true};},cancel:async()=>{}};}}
   };
  };
  const up1=new AppUpdater({currentVersion:'2.2.0',dataDir:dir,isPackaged:true,fetchImpl});
  await up1.check();
  const dl=await up1.download();
  assert.equal(dl.status,'ready');
  assert.equal(dl.percent,100);
  assert.equal(dl.verifiedSha256,expectedSha);
  assert.ok(fs.existsSync(dl.downloadedPath));

  // check() must never overwrite an already-ready download
  const recheck=await up1.check();
  assert.equal(recheck.status,'ready');
  assert.equal(recheck.latestVersion,'2.3.0');

  // Simulate post-update marker written before restart and consumed on relaunch
  fs.writeFileSync(path.join(dir,'pending-update.json'),JSON.stringify({fromVersion:'2.2.0',toVersion:'2.3.0',releaseNotes:'Great update!'}),'utf8');
  const up2=new AppUpdater({currentVersion:'2.3.0',dataDir:dir,isPackaged:true});
  const just=up2.getJustUpdated();
  assert.equal(just.succeeded,true);
  assert.equal(just.fromVersion,'2.2.0');
  assert.equal(just.currentVersion,'2.3.0');
  assert.equal(fs.existsSync(path.join(dir,'pending-update.json')),false);
  // Test user-initiated Pause / Cancel never reports a network error
  const up3=new AppUpdater({
   currentVersion:'2.3.0',
   dataDir:dir,
   isPackaged:true,
   fetchImpl:async(url)=>{
    if(String(url).includes('api.github.com')){
     return {ok:true,status:200,json:async()=>({tag_name:'v2.5.0',assets:[{name:'DeskPilot-Setup-2.5.0.exe',size:100,browser_download_url:'https://example.com/setup.exe'}]})};
    }
    return {
     ok:true,status:200,
     headers:{get:k=>k.toLowerCase()==='content-length'?'100':null},
     body:{getReader:()=>({read:()=>new Promise(resolve=>setTimeout(()=>resolve({done:false,value:Buffer.alloc(10)}),80)),cancel:async()=>{}})}
    };
   }
  });
  await up3.check();
  const dlPromise=up3.download();
  await new Promise(r=>setTimeout(r,20));
  const paused=up3.cancelDownload();
  assert.equal(paused.status,'paused');
  assert.equal(paused.error,null);
  const donePaused=await dlPromise;
  assert.equal(donePaused.status,'paused');
  assert.equal(donePaused.error,null);
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
  try{fs.unlinkSync(path.join(os.tmpdir(),'DeskPilot-Update','DeskPilot-Setup-2.3.0.exe'));}catch{}
  try{fs.unlinkSync(path.join(os.tmpdir(),'DeskPilot-Update','DeskPilot-Setup-2.5.0.exe.download'));}catch{}
 }
});
