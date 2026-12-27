const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const {multiTabOrFileGoal,runObservationTask} = require('../desktop/conversation-core/task-controller.cjs');
const goal = 'open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 30 number line from Hacker News and paste on google search bar and hit enter';

test('extracts displayed Hacker News rank independently of filtered link order',()=>{
 const rows = Array.from({length:30},(_,i)=>
  `<tr class="athing" id="post${i}"><td class="rank">${i+1}.</td><td class="titleline"><a href="https://example.com/${i}">Story ${i+1}</a></td></tr>`).join('');
 const dom = new JSDOM('<table>'+rows+'</table>',{url:'https://news.ycombinator.com/',runScripts:'outside-only'});
 const source = fs.readFileSync(require.resolve('../agent/page_text.js'),'utf8');
 const observation = dom.window.eval('('+source+')()');
 assert.equal(observation.links.length,25);
 assert.deepEqual({...observation.ranked_stories[29]}, {rank:30,id:'post29',title:'Story 30',url:'https://example.com/29'});
 dom.window.close();
});

test('a failed copy after opening tabs cannot trigger a paste from stale clipboard',async()=>{
 const plan = multiTabOrFileGoal(goal);
 assert.deepEqual(plan.steps.map(s=>s.action),['open_tabs','copy_from_tab','paste_to_tab']);
 assert.equal(plan.steps[2].tab_id,'google');
 const actions=[];
 const receipt=await runObservationTask({text:goal,provider:'ollama',model:'fixture',chatId:'chat',signal:new AbortController().signal,
  adapterOverride:{},call:async(method,path,body)=>{
   if(path==='/controller/start')return {id:'one'};
   if(path==='/controller/finish')return body;
   if(path==='/controller/action'){
    actions.push(body.kind);
    if(body.kind==='open_tabs')return {url:'https://news.ycombinator.com/',opened_tabs:[]};
    throw Error('RANK_UNAVAILABLE: Missing story');
   }
   return {};
  }});
 assert.deepEqual(actions,['open_tabs','copy_from_tab']);
 assert.equal(receipt.status,'partial');
});

const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {VERSION}=require('../desktop/conversation-core/task-controller.cjs');
const {TEXT_CHAT_DEFAULTS}=require('../desktop/conversation-core/text-profile.cjs');
const path=require('node:path'),os=require('node:os');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};

test('desktop chat runs every action for both Windows transcript prompts and identifies a failed paste',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-transfer-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let failPaste=false,actions=[];
 const session=new TextSession({store:new ChatStore(dir,safe),...TEXT_CHAT_DEFAULTS,requestImpl:async(method,route,body)=>{
  if(route==='/controller/start')return {id:'c'.repeat(32)};
  if(route==='/controller/action'){
   actions.push(body.kind);
   if(body.kind==='open_tabs')return {action_performed:body.kind,opened_tabs:body.args.urls.map(url=>({url})),url:body.args.urls.at(-1)};
   if(body.kind==='copy_from_tab'){
    assert.equal(body.args.target,'30 number line');
    assert.equal(body.args.tab_id,'hacker news');
    return {action_performed:body.kind,url:'https://news.ycombinator.com/',title:'Hacker News',copied_text:'Fixture headline',source_story:{rank:30}};
   }
   assert.equal(body.kind,'paste_to_tab');
   assert.deepEqual(body.args,{tab_id:'google',target:'search box',submit_key:'Enter',source_action_id:body.id+':'+actions.indexOf('copy_from_tab')});
   if(failPaste)throw Error('BROWSER_ACTION_FAILED: Simulated Google field failure');
   return {action_performed:body.kind,url:'https://www.google.com/search?q=Fixture+headline',pasted_text:'Fixture headline',verified:true,submission_status:'confirmed'};
  }
  if(route==='/controller/finish')return {receipt_version:VERSION,task_id:'c'.repeat(32),status:body.status,executed:actions.length>0,assistant_reply:body.summary};
  throw Error('Unexpected route '+route);
 }});
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'auto'});
 const first=await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 30 number line from Hacker News and paste on Google search bar and hit Enter.');
 assert.deepEqual(actions,['open_tabs','copy_from_tab','paste_to_tab']);
 assert.match(first.reply,/Google search URL confirmed/);
 actions=[];failPaste=true;
 const second=await send('now copy the 30 number line from Hacker News and paste on Google search bar and hit Enter.');
 assert.deepEqual(actions,['copy_from_tab','paste_to_tab']);
 assert.equal(second.inline_execution.status,'partial');
 assert.match(second.reply,/could not verify the paste/);
 actions=[];
 const third=await send('open chatgpt.com and news.ycombinator.com in separate tabs, then shuffle the alphabet sideways');
 assert.deepEqual(actions,[]);
 assert.match(third.reply,/rephrase.*shuffle/i);
});

test('capabilities and reactions use model wording from the current chat',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-reactions-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const turns=[];
 const session=new TextSession({store:new ChatStore(dir,safe),...TEXT_CHAT_DEFAULTS,
  requestImpl:async()=>{throw Error('Unexpected browser action');},
  searchImpl:async()=>{throw Error('Unexpected search');},
  fetchImpl:async(url,opt)=>{
   const model='qwen3:8b';
   if(url.endsWith('/api/generate'))return {ok:true,json:async()=>({model,done:true})};
   const messages=JSON.parse(opt.body).messages;
   const text=messages.at(-1).content;
   turns.push(text);
   assert.doesNotMatch(messages[0].content,/specific angle on|dive deeper into what|rough idea you want/);
   const reply=text==='what u can do'?'I can take a headline from one tab and search for it in another.':
    text==='oh'?'That saves some switching back and forth.':'Quite a few steps for one line.';
   if(text==='wow')assert(messages.some(m=>m.role==='assistant'&&m.content==='That saves some switching back and forth.'));
   return {ok:true,json:async()=>({model,done:true,message:{content:reply}})};
  }});
 for(const text of ['what u can do','oh','wow']){
  const result=await session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'auto'});
  assert.equal(result.status,'replied');assert.equal(result.identity.effective_provider,'ollama');
  if(text==='wow')assert.equal(result.reply,'Quite a few steps for one line.');
 }
 assert.deepEqual(turns,['what u can do','oh','wow']);
});

test('a conflicting plan or a wrong source observation cannot trigger a named field write',async()=>{
 const command='now copy the 20 number line from hacker news and search on google';
 const valid=multiTabOrFileGoal(command);
 for(const [label,plan,evidence,expected] of [
  ['wrong tabs',{kind:'sequence',steps:[{action:'copy_from_tab',tab_id:'chatgpt',target:'20 line'},{action:'paste_to_tab',tab_id:'chatgpt'}]},null,[]],
  ['missing roles',{kind:'sequence',steps:[{action:'copy_from_tab'},{action:'paste_to_tab'}]},null,[]],
  ['unrelated site',valid,{url:'https://chatgpt.com/',copied_text:'Unrelated conversation'},['copy_from_tab']],
  ['different row',valid,{url:'https://news.ycombinator.com/',copied_text:'Twenty-one',source_story:{rank:21,title:'Twenty-one'}},['copy_from_tab']],
  ['substituted contents',valid,{url:'https://news.ycombinator.com/',copied_text:'Stale clipboard',source_story:{rank:20,title:'The actual title'}},['copy_from_tab']]
 ]){
  const actions=[];
  const receipt=await runObservationTask({text:command,provider:'ollama',model:'fixture',chatId:'case',signal:new AbortController().signal,
   memoryContext:{boundPlan:plan},adapterOverride:{},call:async(method,route,body)=>{
    if(route==='/controller/start')return {id:'fault'};
    if(route==='/controller/action'){actions.push(body.kind);return evidence;}
    if(route==='/controller/finish')return body;
    return {};
   }});
  assert.deepEqual(actions,expected,label);assert.equal(receipt.status,'partial',label);
 }
});

test('ranked search variants bind roles and decline unrelated clauses or ambiguous numbers',()=>{
 for(const [text,src,engine,rank] of [
  ['pull the twenty-third headline from HN and run it through Google','hacker news','google',23],
  ['from example.org, grab item #5 and search Google for it','example.org','google',5],
  ['take row 3 from tab 2 and google that','2','google',3],
  ['copy line 11 from GitHub and look that up on Bing','github','bing',11]
 ]){
  const steps=multiTabOrFileGoal(text).steps;
  assert.deepEqual(steps,[{action:'copy_from_tab',tab_id:src,target:rank+' line'},{action:'paste_to_tab',tab_id:engine,target:'search box',submit_key:'Enter'}]);
 }
 for(const text of ['copy row 20 or 21 from HN and search on Google','do not copy row 20 from HN and search on Google',
  'copy story 20 from HN and search on Google or Bing','copy story 20 from HN and search on Google then message someone']){
  assert.equal(multiTabOrFileGoal(text).kind,'clarify_clause',text);
 }
});

test('unfamiliar draft wording only offers operations on the recorded object',async()=>{
 const {resolveComposerTurn,resolveRecordedTurn}=require('../desktop/conversation-core/page-continuation.cjs');
 const focus={task_id:'saved',delivery:{text:'Original draft',state:'not_requested',draft_ref:{id:'tab-1',url:'https://chatgpt.com/'}}};
 const base={focus,composer:focus,history:[],text:'please dispatch the words sitting in the composer'};
 let count=0;
 const choose=async(choices,state)=>{count++;assert.deepEqual(Object.keys(choices),['submit_draft','clarify','chat']);assert.equal(state.preview,'Original draft');return 'submit_draft';};
 assert.deepEqual((await resolveComposerTurn({...base,choose})).plan.steps,[{action:'chatgpt_prompt',draft_task_id:'saved',submit:true}]);
 assert.match((await resolveComposerTurn({...base,choose:async()=>({text:'invented',tab:'elsewhere'})})).reply,/Do you mean the ChatGPT draft/);
 for(const text of ["don't dispatch the words sitting in the composer",'did you dispatch the words sitting in the composer?','dispatch the words sitting in the composer to Maya']){
  assert.equal(await resolveComposerTurn({...base,text,choose}),null);
 }
 assert.equal(count,1);
 const shifted=[{role:'assistant',execution_receipt:{task_id:'saved'}},{role:'user',text:'write a different message for Sam'}];
 assert.match(resolveRecordedTurn('good now send it',focus,shifted,focus).reply,/Which draft/);
});
