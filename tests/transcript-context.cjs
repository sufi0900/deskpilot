const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {TEXT_CHAT_DEFAULTS}=require('../desktop/conversation-core/text-profile.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};

function fixture(t){
 const py=process.env.PCVA_TEST_PYTHON||(process.platform==='win32'?path.resolve('.venv/Scripts/python.exe'):'python3');
 const worker=spawn(py,[path.join(__dirname,'context_fixture.py'),...(process.env.PCVA_REAL_CHROME==='1'?['--chrome']:[])],{stdio:['pipe','pipe','inherit']});
 const lines=createInterface({input:worker.stdout})[Symbol.asyncIterator]();
 t.after(()=>{worker.stdin.end();worker.kill();});
 const request=async(method,route,body)=>{
  worker.stdin.write(JSON.stringify([route,body])+'\n');
  const {value}=await lines.next();const result=JSON.parse(value);
  if(result.error)throw Error(result.error);
  return result.ok;
 };
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-chat-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return {request,dir};
}

test('0.56.1 owner transcript crosses desktop routing, Python execution and SQLite receipt recall',async t=>{
 const {request,dir}=fixture(t);
 const store=new ChatStore(dir,safe);
 const opts={store,...TEXT_CHAT_DEFAULTS,requestImpl:request,fetchImpl:()=>{throw Error('Unexpected language model call');}};
 let session=new TextSession(opts);
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off',archiveSearch:'off'});
 let result=await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 30 number line from Hacker News and paste on Google search bar and hit Enter.');
 assert.match(result.reply,/chatgpt\.com.*news\.ycombinator\.com/i);
 assert.match(result.reply,/story 30.*Headline 30/i);
 assert.match(result.reply,/human verification/i);
 assert.doesNotMatch(result.reply,/secret-fixture-token|\/sorry\//);
 session=new TextSession({...opts,store:new ChatStore(dir,safe)});
 result=await send('try in new tab');
 assert.match(result.reply,/Headline 30.*new Google tab.*verification/);
 const tabs=()=>request('GET','/inspect',{});
 assert.equal((await tabs()).filter(t=>t.host==='www.google.com').length,2);
 result=await send('now copy the 17 line from Hacker News and put in the chatgpt');
 assert.match(result.reply,/story 17.*Headline 17.*draft/);
 let tab=(await tabs()).find(t=>t.host==='chatgpt.com');
 assert.equal(tab.value,'Headline 17');assert.deepEqual(tab.sent,[]);
 result=await send('ok on the chatgpt send him hi');
 assert.match(result.reply,/sent “hi”/);
 tab=(await tabs()).find(t=>t.host==='chatgpt.com');
 assert.deepEqual(tab.sent,['hi']);
 result=await send('try again');
 assert.match(result.reply,/Hello from the fixture/);
 assert.deepEqual((await tabs()).find(t=>t.host==='chatgpt.com').sent,['hi']);
 await session.newChat();
 result=await send('try in new tab');
 assert.match(result.reply,/Which page or search/);
 assert.equal((await tabs()).length,4);
});

test('generic Ollama draft and identical rewrite never enter the transcript',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-pause-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const store=new ChatStore(dir,safe);
 const session=new TextSession({store,...TEXT_CHAT_DEFAULTS,requestImpl:async()=>({}),fetchImpl:async(url,opt)=>{
  const model='qwen3:8b';
  if(url.endsWith('/api/generate'))return {ok:true,json:async()=>({model,done:true})};
  return {ok:true,json:async()=>({model,done:true,message:{content:"I'm here if you need anything."}})};
 }});
 for(const text of ['oh','hmmm','hmmm2']){
  const r=await session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
  assert.equal(r.status,text==='oh'?'replied':'listening');
 }
 assert(!store.history(store.list().active).messages.some(m=>m.text.includes('need anything')));
});

test('unfamiliar follow-up uses a bounded model decision tied to the saved query',async()=>{
 const {resolveContextualRead}=require('../desktop/conversation-core/task-controller.cjs');
 const options={text:'Would you give that another shot in a separate tab?',history:[],packet:{last_task:{goal:'Search a headline',search_query:'saved headline'}},
  provider:'ollama',model:'qwen3:8b',signal:new AbortController().signal,fetchImpl:async(url,opt)=>{
   const body=JSON.parse(opt.body);
   assert(body.format.properties.choice.enum.includes('clarify'));
   return {ok:true,json:async()=>({done:true,model:'qwen3:8b',message:{content:JSON.stringify({choice:'repeat_search'})}})};
  }};
 const plan=await resolveContextualRead(options);
 assert.deepEqual(plan.steps,[{action:'open',url:'https://www.google.com/search?q=saved%20headline'}]);
 assert.equal(await resolveContextualRead({...options,text:"Don't try that again in a new tab"}),null);
 const ambiguous=await resolveContextualRead({...options,packet:{last_task:{goal:'An unrelated task'}}});
 assert.equal(ambiguous.kind,'clarify_clause');
});

test('human intervention rechecks the same tab, across clarifications, without rerunning the search',async t=>{
 const {request,dir}=fixture(t),calls=[];
 const opts={...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:async(m,p,b)=>{
  if(p==='/controller/action')calls.push(b.kind);
  return request(m,p,b);
 },fetchImpl:async()=>{throw Error('No language model needed for this continuation');}};
 let session=new TextSession(opts);
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off',archiveSearch:'off'});
 const first=await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 13 number line from Hacker News and paste on Google search bar and hit Enter.');
 assert.match(first.reply,/story 13.*human verification/i);
 calls.length=0;
 const stillBlocked=await send('i pas the human verfication now check');
 assert.match(stillBlocked.reply,/still shows the human-verification/i);
 // A no-op clarification must not replace the journal's last observed task.
 const chat=opts.store.list().active;
 const noop=await request('POST','/controller/start',{chat_id:chat,goal:'show it',request_id:'clarification'});
 await request('POST','/controller/finish',{chat_id:chat,id:noop.id,status:'partial',reason:'An instruction in the sequence could not be resolved.',summary:'Which page did you mean?'});
 await request('POST','/manual',{host:'www.google.com',query:'Headline 13'});
 session=new TextSession({...opts,store:new ChatStore(dir,safe)});
 for(const text of ['i told u that i hve done it','show it >','Headline 13']){
  const r=await send(text);
  assert.equal(r.inline_execution.status,'observed',JSON.stringify(r));
  assert.match(r.reply,/Headline 13.*visible/i);
  assert.match(r.reply,/Field measurement network.*example\.org\/field/);
 }
 assert.deepEqual(calls,Array(4).fill('inspect_task_page'));
 assert.equal((await request('GET','/inspect',{})).length,3);
 await request('POST','/manual',{host:'www.google.com',query:'Different subject'});
 assert.match((await send('check again')).reply,/could not verify results for “Headline 13”/);
});

test('failed send, ungrounded generated claim, same-message retry and duplicate protection',async t=>{
 const {request,dir}=fixture(t),calls=[];
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:async(m,p,b)=>{
  if(p==='/controller/action')calls.push(b.kind);
  return request(m,p,b);
 },fetchImpl:async(url)=>{
  const model='qwen3:8b';
  return {ok:true,json:async()=>url.endsWith('/api/generate')?{model,done:true}:{model,done:true,message:{content:"Sure! I've sent that to the ChatGPT tab."}}};
 }});
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off',archiveSearch:'off'});
 await send('Open chatgpt.com and news.ycombinator.com in separate tabs');
 await request('POST','/manual',{host:'chatgpt.com',hide:true});
 assert.match((await send('now send Hello Rowan to chatgpt')).reply,/did not send/);
 calls.length=0;
 assert.match((await send('what happened to my message?')).reply,/stopped before sending/);
 assert.deepEqual(calls,[]);
 await request('POST','/manual',{host:'chatgpt.com',hide:false});
 assert.match((await send('you can still send Hello Rowan')).reply,/I sent “Hello Rowan”/);
 assert.match((await send('you can still send Hello Rowan')).reply,/No additional message/);
 assert.deepEqual(calls,['chatgpt_prompt']);
 assert.deepEqual((await request('GET','/inspect',{})).find(p=>p.host==='chatgpt.com').sent,['Hello Rowan']);
});

test('editor discovery works with independent guest layouts and declines equally likely editors',()=>{
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<main></main>',{url:'https://chatgpt.com',runScripts:'outside-only'});
 try{
  const w=dom.window,main=w.document.querySelector('main');
  // JSDOM has no layout/interactive editing engine. Supply the two browser predicates only.
  w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}];};
  Object.defineProperty(w.HTMLElement.prototype,'isContentEditable',{get(){return !!this.closest('[contenteditable="true"],[contenteditable="plaintext-only"]');}});
  const discover=w.eval('('+fs.readFileSync(path.join(__dirname,'../agent/chat_composer.js'),'utf8')+')');
  for(const editor of ['<textarea placeholder="Ask ChatGPT"></textarea>',
   '<label id="caption">Ask anything</label><textarea aria-labelledby="caption"></textarea>',
   '<div role="textbox" contenteditable="plaintext-only"><p data-placeholder="Message ChatGPT"></p></div>',
   '<form><textarea></textarea><button aria-label="Send message"></button></form>']){
   main.innerHTML='<textarea hidden id="prompt-textarea"></textarea><input aria-label="Search chats">'+editor;
   assert.equal(discover().matches('textarea:not([hidden]),[contenteditable="plaintext-only"]'),true);
  }
  main.innerHTML='<textarea placeholder="Ask ChatGPT"></textarea>'.repeat(2);
  assert.equal(discover(),false);assert.equal(discover(true).top,2);
  main.innerHTML='<input aria-label="Search chats"><textarea readonly placeholder="Ask ChatGPT"></textarea>';
  assert.equal(discover(),false);
 }finally{dom.window.close();}
});

test('fresh Google results use linked headings in page order, excluding navigation',()=>{
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<main id="search"><nav><h3><a href="https://example.org/nav">Nav</a></h3></nav><div class="g"><a href="https://example.net/one"><h3>First observed entry</h3></a><p class="VwiC3b">Observed snippet</p></div><h3><a href="https://example.net/two">Second observed entry</a></h3></main>',{url:'https://www.google.com/search?q=something',runScripts:'outside-only'});
 try{
  const fn=dom.window.eval('('+fs.readFileSync(path.join(__dirname,'../agent/page_text.js'),'utf8')+')');
  const rows=Array.from(fn().search_results);
  assert.deepEqual(rows.map(r=>r.title),['First observed entry','Second observed entry']);
  assert.equal(rows[0].snippet,'Observed snippet');
 }finally{dom.window.close();}
});

test('delivery claims in ordinary chat are distinguished from requested drafts',()=>{
 const {claimsMessageDelivery}=require('../desktop/conversation-core/durable-work.cjs');
 for(const claim of ['Sure! I’ve sent “hi” to ChatGPT.','Your message was delivered.','Done! Sent it.','I already posted your reply.'])assert(claimsMessageDelivery(claim,'what happened?'));
 assert.equal(claimsMessageDelivery('I have sent the revised report.','Draft a note to my manager'),false);
 assert.equal(claimsMessageDelivery('I can send a message when asked.','what can you do?'),false);
});

test('an uncertain send is never repeated on encouragement and an unrelated topic stays separate',()=>{
 const {resolveRecordedTurn,summarizePageCheck}=require('../desktop/conversation-core/page-continuation.cjs');
 for(const state of ['confirmed','uncertain','unconfirmed']){
  const f={delivery:{site:'ChatGPT',requested_send:true,text:'Test another phrase',state}};
  const route=resolveRecordedTurn('you can still send Test another phrase',f);
  assert(route.reply);assert.equal(route.plan,undefined);
 }
 const focus={task_id:'t',page_ref:{id:'p',gate:true,title:'Original search'},search_query:'Sample'};
 assert.equal(resolveRecordedTurn('I passed my exam yesterday',focus),null);
 assert.equal(resolveRecordedTurn("don't show it",focus),null);
 assert.equal(resolveRecordedTurn('show it',focus,[{role:'user',text:'New topic: write a poem'}]),null);
 const r=summarizePageCheck({url:'https://www.google.com/search?q=Sample',checked_query:'Sample',previously_blocked:true,search_results:[]});
 assert.equal(r.status,'partial');assert.doesNotMatch(r.reply,/verification screen is gone/);
});

test('message evidence requires a distinct user bubble and excludes draft and hidden text',()=>{
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<main><form><textarea>hi</textarea></form><section data-turn="user"><div data-testid="user-message">hi</div></section><div hidden data-message-author-role="user">hi</div><div data-message-author-role="assistant">hi</div></main>',{runScripts:'outside-only'});
 try{
  const w=dom.window;
  w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}];};
  const fn=w.eval('('+fs.readFileSync(path.join(__dirname,'../agent/chat_message_evidence.js'),'utf8')+')');
  assert.equal(fn({text:'hi'}).count,1);
  assert.equal(fn({text:'hi',occurrence:2}).matched,false);
  w.document.querySelector('main').insertAdjacentHTML('beforeend','<div data-message-author-role="user">hi</div>');
  assert.equal(fn({text:'hi',occurrence:2}).matched,true);
 }finally{dom.window.close();}
});

test('paste, later Enter, explain the last reply, and recheck by site across focus and restart',async t=>{
 const {request,dir}=fixture(t),actions=[];
 const options={...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:(m,p,b)=>{
  if(p==='/controller/action')actions.push(b.kind);
  return request(m,p,b);
 },fetchImpl:async()=>{throw Error('This task has sufficient observed evidence');}};
 let session=new TextSession(options);
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off',archiveSearch:'off'});
 await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 21 number line from Hacker News and paste on Google search bar');
 await request('POST','/manual',{host:'chatgpt.com',focus:true});
 const key=await send('No, hit Enter');
 assert.equal(key.inline_execution.status,'partial',JSON.stringify(key));
 assert.match(key.reply,/confirm you’re human/);
 assert.doesNotMatch(key.reply,/https?:|Source:|sorry\/|token|\[\[/i);
 session=new TextSession({...options,store:new ChatStore(dir,safe)});
 const why=await send('what this mean');
 assert.match(why.reply,/confirm you’re human.*task stopped/);
 assert.equal(why.executed,false);
 assert.deepEqual(actions,['open_tabs','copy_from_tab','paste_to_tab','key']);
 await request('POST','/manual',{host:'www.google.com',query:'Headline 21'});
 const check=await send('check again the last google tab now its opened');
 assert.equal(check.inline_execution.status,'observed',JSON.stringify(check));
 assert.match(check.reply,/verification screen is gone.*Headline 21.*visible/i);
 assert.match(check.reply,/\[Field measurement network\]\(https:\/\/example.org\/field\)/);
 assert.doesNotMatch(check.reply,/Source:|sca_esv|sxsrf|secret-fixture-token|Web results Web results/);
 assert.deepEqual(actions,['open_tabs','copy_from_tab','paste_to_tab','key','inspect_task_page']);
 assert.deepEqual((await request('GET','/inspect',{})).find(p=>p.host==='chatgpt.com').sent,[]);
});

test('different wording and a manually edited draft cannot submit a different search',async t=>{
 const {request,dir}=fixture(t);
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:request,fetchImpl:async()=>{throw Error('Unexpected model call')}});
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off',archiveSearch:'off'});
 await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 7 number line from Hacker News and paste on Google search bar');
 await request('POST','/manual',{host:'www.google.com',draft:'my different draft'});
 const r=await send('please submit the search');
 assert.match(r.reply,/could not verify the requested text/i);
 const google=(await request('GET','/inspect',{})).find(p=>p.host==='www.google.com');
 assert.equal(new URL(google.url).pathname,'/');
});

test('legacy tab references recover actual result entries from the live search and keep explicit questions distinct',()=>{
 const {asksAboutReply,resolveRecordedTurn,summarizePageCheck}=require('../desktop/conversation-core/page-continuation.cjs');
 const check=summarizePageCheck({url:'https://www.google.com/search?q=unrelated+test&sca_esv=opaque',text:'Web results titles dumped together',search_results:[{title:'Independent result',url:'https://example.org/result'}]});
 assert.match(check.reply,/unrelated test.*visible/);assert.match(check.reply,/Independent result/);assert.doesNotMatch(check.reply,/opaque|dumped together/);
 const focus={task_id:'a',page_ref:{host:'www.bing.com',id:'one',gate:true}};
 const history=[{role:'assistant',text:'Check in Bing.',execution_receipt:{task_id:'a'}}];
 assert.match(resolveRecordedTurn('Could you explain this?',focus,history)?.reply||'',/Bing asked/);
 assert.equal(asksAboutReply('What does synchronization mean?'),false);
 assert.equal(resolveRecordedTurn('what this mean',focus,[...history,{role:'assistant',text:'We were discussing tides.'}]),null);
});

test('short replies reject current-input echoes, repeated invitations and defensive feedback',async t=>{
 const {dir}=fixture(t),responses=[];
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:async()=>({}),fetchImpl:async(url,opt)=>{
  const model='qwen3:8b';
  if(url.endsWith('/api/generate'))return {ok:true,json:async()=>({model,done:true})};
  const messages=JSON.parse(opt.body).messages,last=messages.at(-1).content.trim();
  const revision=messages.some(m=>m.role==='system'&&m.content.includes('rejected draft'));
  const answer=last==='okay'?(revision?'Take your time.':'Okay!'):
    last==='hmm'?(revision?'Take your time.':'Hmmm.'):/copying me/.test(last)?"I'm not copying you.":'Glad to help! What can I assist you with today?';
  return {ok:true,json:async()=>({model,done:true,message:{content:answer}})};
 }});
 for(const text of ['okay','hmm','why u copying me','g--d','g00d']){
  const r=await session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
  assert(['replied','listening'].includes(r.status));
  if(r.reply)responses.push(r.reply);
 }
 assert(responses.includes('Take your time.'));
 assert(responses.some(s=>s.includes('room to think')));
 assert.equal(new Set(responses).size,responses.length);
 assert(!responses.some(s=>/^(okay|hmm+)[.!?]*$|not copying|assist you with today/i.test(s)));
});

test('an ordinary model echo is rewritten and a requested verbatim repetition is kept',async t=>{
 const {dir}=fixture(t);
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:async()=>({}),fetchImpl:async(url,opt)=>{
  const model='qwen3:8b';
  if(url.endsWith('/api/generate'))return {ok:true,json:async()=>({model,done:true})};
  const messages=JSON.parse(opt.body).messages;
  const content=messages[0].content.includes('merely repeated')?'Tides rise and fall as the Moon and Sun pull on the oceans.':messages.at(-1).content;
  return {ok:true,json:async()=>({model,done:true,message:{content}})};
 }});
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
 assert.match((await send('Can you explain tides?')).reply,/Moon and Sun/);
 const quote='Repeat this whole instruction verbatim.';
 assert.equal((await send(quote)).reply,quote);
});

test('do not press Enter again on an unresolved prior search submission',()=>{
 const {resolveRecordedTurn}=require('../desktop/conversation-core/page-continuation.cjs');
 const focus={task_id:'xyz',page_ref:{host:'www.google.com',gate:true},search_query:'a different query',steps:[{kind:'key'}]};
 assert.equal(resolveRecordedTurn('now hit enter',focus).plan.steps[0].action,'inspect_task_page');
 assert.equal(resolveRecordedTurn("don't hit Enter",focus),null);
});

test('a delayed guest exchange is read on an uncertain-send retry without sending twice',async t=>{
 const {request,dir}=fixture(t),actions=[];
 const opts={...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:(m,p,b)=>{
  if(p==='/controller/action')actions.push(b.kind);
  return request(m,p,b);
 },fetchImpl:async()=>{throw Error('No generated action claims');}};
 let session=new TextSession(opts);
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off',archiveSearch:'off'});
 await send('open chatgpt.com and news.ycombinator.com in separate tabs');
 await request('POST','/manual',{host:'chatgpt.com',outcome:{visible:false,reply:'Welcome from this particular thread.',interrupt:true}});
 const first=await send('okay now send greeting to chatgpt');
 assert.equal(first.inline_execution.status,'partial',first.reply);
 assert.match(first.reply,/couldn’t verify/);
 assert.deepEqual((await request('GET','/inspect',{})).find(t=>t.host==='chatgpt.com').sent,['greeting']);
 await request('POST','/manual',{host:'chatgpt.com',outcome:{visible:true,reply:'Welcome from this particular thread.'}});
 await request('POST','/manual',{host:'news.ycombinator.com',focus:true});
 session=new TextSession({...opts,store:new ChatStore(dir,safe)});
 for(const followup of ['try agin','what did ChatGPT say?','try again']){
  const r=await send(followup);
  assert.match(r.reply,/I found “greeting”.*ChatGPT replied:/);
  assert.match(r.reply,/> Welcome from this particular thread\./);
 }
 assert.deepEqual(actions,['open_tabs','chatgpt_prompt','inspect_task_page','inspect_task_page','inspect_task_page']);
 assert.deepEqual((await request('GET','/inspect',{})).find(t=>t.host==='chatgpt.com').sent,['greeting']);
});

test('paired guest turns support accessible labels, repeated greetings, streaming and intervening users',()=>{
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<main></main>',{url:'https://chatgpt.com/uc/t',runScripts:'outside-only'});
 try{
  const w=dom.window;
  w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}];};
  const observe=w.eval('('+fs.readFileSync(path.join(__dirname,'../agent/chat_message_evidence.js'),'utf8')+')');
  const main=w.document.querySelector('main');
  const user=(id,text)=>'<article data-message-id="'+id+'"><h5 class="sr-only">You said:</h5><div>'+text+'</div></article>';
  const answer=text=>'<article aria-label="ChatGPT said:"><div class="markdown"><p>'+text+'</p></div><button aria-label="Copy response">Copy</button></article>';
  main.innerHTML='<form><div>hi</div></form>'+user('a','hi')+answer('old answer')+user('b','hi')+answer('a new answer');
  const r=observe({text:'hi',occurrence:2});
  assert.equal(r.message_id,'b');assert.equal(r.reply,'a new answer');assert.equal(r.complete,true);
  main.lastChild.setAttribute('aria-busy','true');
  assert.equal(observe({text:'hi',messageId:'b'}).streaming,true);
  main.innerHTML=user('b','hi')+user('c','another request')+answer('unrelated response');
  assert.equal(observe({text:'hi',messageId:'b'}).reply,undefined);
  assert.equal(observe({text:'hi',messageId:'a'}).matched,false);
 }finally{dom.window.close();}
});

test('outcome reporting distinguishes pending, partial and visible replies',()=>{
 const {describeDelivery,resolveRecordedTurn}=require('../desktop/conversation-core/page-continuation.cjs');
 assert.match(describeDelivery({submission_status:'confirmed',reply_state:'pending'},'“Hi”'),/I sent.*wasn’t visible/);
 assert.match(describeDelivery({submission_status:'confirmed',reply_state:'partial',reply_text:'Still writing'},'“Hi”'),/visible so far.*\n\n> Still writing/);
 assert.doesNotMatch(describeDelivery({submission_status:'visible_pair',reply_text:'Hi back'},'“Hi”',true),/I sent/);
 const file={task_id:'f',output_name:'A saved note.txt',steps:[{kind:'save_to_disk'}]};
 assert.deepEqual(resolveRecordedTurn('give it another look',file).plan.steps,[{action:'inspect_output',source_task_id:'f'}]);
});

test('unlabelled guest turns need an adjacent exact message and a response-specific toolbar',()=>{
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<main><button>greeting</button><section><div><span>greeting</span></div><div><p>Hello!</p><p>How can I help?</p><button aria-label="Copy"></button><button aria-label="Share response"></button></div></section></main>',{url:'https://chatgpt.com/uc/test',runScripts:'outside-only'});
 try{
  const w=dom.window;
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  const fn=w.eval('('+fs.readFileSync(path.join(__dirname,'../agent/chat_message_evidence.js'),'utf8')+')');
  const result=fn({text:'greeting',occurrence:1});
  assert.equal(result.count,1);assert.match(result.reply,/Hello!\s+How can I help/);
  w.document.querySelector('[aria-label="Share response"]').remove();
  assert.equal(fn({text:'greeting',occurrence:1}).matched,false);
 }finally{dom.window.close();}
});

test('the first receipt includes the observed answer even when dispatch acknowledgement was interrupted',async t=>{
 const {request,dir}=fixture(t),actions=[];
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:(m,p,b)=>{
  if(p==='/controller/action')actions.push(b.kind);return request(m,p,b);
 },fetchImpl:async()=>{throw Error('No model response expected');}});
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
 await send('open chatgpt.com and news.ycombinator.com in separate tabs');
 await request('POST','/manual',{host:'chatgpt.com',outcome:{visible:true,interrupt:true,reply:'Welcome! We can start with your draft.'}});
 const r=await send('now send hey there to ChatGPT');
 assert.equal(r.inline_execution.status,'observed');
 assert.match(r.reply,/I sent “hey there”/);assert.match(r.reply,/> Welcome! We can start with your draft/);
 assert.deepEqual(actions,['open_tabs','chatgpt_prompt']);
});

test('0.59 owner turns submit the stored field, report observed results and send a different rank once',async t=>{
 const {request,dir}=fixture(t),actions=[];
 const options={...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:(m,p,b)=>{
  if(p==='/controller/action')actions.push({kind:b.kind,target:b.args.target});return request(m,p,b);
 },fetchImpl:async()=>{throw Error('An unexecuted model promise must not be necessary');}};
 let session=new TextSession(options);
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off',archiveSearch:'off'});
 await send('okay can u Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 29 number line from Hacker News and paste on Google search bar');
 let r=await send('have u saerched?');
 assert.match(r.reply,/Headline 29.*haven’t submitted/);assert.equal(r.executed,false);
 await request('POST','/manual',{host:'www.google.com',next_results:true});
 await request('POST','/manual',{host:'chatgpt.com',focus:true});
 session=new TextSession({...options,store:new ChatStore(dir,safe)});
 r=await send('now search it and tell me what u see');
 assert.match(r.reply,/Headline 29.*visible/);assert.match(r.reply,/Field measurement network/);
 r=await send('plz search the typed input on google search bar');
 assert.match(r.reply,/Headline 29/);assert.match(r.reply,/Field measurement network/);
 r=await send('have u saerched?');assert.match(r.reply,/searched for “Headline 29”/);assert.equal(r.executed,false);
 r=await send('okay now copy the  21 line from hacker news and send to chatgpt');
 assert.match(r.reply,/sent Hacker News story 21.*Headline 21/);assert.match(r.reply,/Hello from the fixture/);
 assert.deepEqual(actions.map(a=>a.kind),['open_tabs','copy_from_tab','paste_to_tab','key','inspect_task_page','copy_from_tab','chatgpt_prompt']);
 const tabs=await request('GET','/inspect',{});
 assert.deepEqual(tabs.find(p=>p.host==='chatgpt.com').sent,['Headline 21']);
 assert.equal(new URL(tabs.find(p=>p.host==='www.google.com').url).searchParams.get('q'),'Headline 29');
});

test('semantic interpretation receives the actual pending object, and a model cannot replace its arguments',async t=>{
 const {request,dir}=fixture(t),choices=[];
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:request,
  fetchImpl:async(url,opt)=>{
   const body=JSON.parse(opt.body);
   assert(body.format.properties.choice.enum.includes('submit_draft'));
   const data=JSON.parse(body.messages.at(-1).content);
   choices.push(data);
   return {ok:true,json:async()=>({model:'qwen3:8b',done:true,message:{content:JSON.stringify({choice:'submit_draft'})}})};
  }});
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
 await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 12 number line from Hacker News and paste on Google search bar');
 await request('POST','/manual',{host:'www.google.com',next_results:true});
 const r=await send('Let’s see what comes back for that one');
 assert.match(r.reply,/results for “Headline 12”/i);
 assert.equal(choices.length,1);assert.equal(choices[0].recorded_state.query,'Headline 12');
});

test('malformed semantic choices require a bounded clarification; yes resolves only the same pending draft',async t=>{
 const {request,dir}=fixture(t),acts=[];
 const opts={...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:(m,p,b)=>{
  if(p==='/controller/action')acts.push(b.kind);return request(m,p,b);
 },fetchImpl:async()=>({ok:true,json:async()=>({model:'qwen3:8b',done:true,message:{content:'{"choice":"submit_draft","query":"made up"}'}})})};
 let session=new TextSession(opts);
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
 await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 8 number line from Hacker News and paste on Google search bar');
 const clarification=await send('Let’s see what comes back for that one');
 assert.match(clarification.reply,/Headline 8.*submit that query/);assert.equal(acts.length,3);
 session=new TextSession({...opts,store:new ChatStore(dir,safe)});
 const r=await send('yes please');
 assert.match(r.reply,/human|confirm you’re human/i);assert.deepEqual(acts.slice(3),['key']);
});

test('stale, negative, read-only and new-literal turns cannot silently submit a saved draft',async()=>{
 const {resolveSearchTurn}=require('../desktop/conversation-core/search-turn.cjs');
 const state={task_id:'t',stage:'prepared',query:'Signal timing',host:'www.google.com'};
 const focus={task_id:'t',steps:[{kind:'paste_to_tab'}]},h=[{role:'assistant',text:'It is in the box.',execution_receipt:{task_id:'t'}}];
 const turn=(text,more={})=>resolveSearchTurn({state,focus,history:h,text,choose:async()=> 'submit_draft',...more});
 for(const text of ['Don’t run that search.','If you submit that, what happens?','What is a search field?','Search for coffee prices on Google','search for "typed input" on Google','Search it on Bing instead','Did you look it up yet?']){
  assert(!(await turn(text))?.plan,'Unexpected action for '+text);
 }
 const different={task_id:'x',steps:[{kind:'chatgpt_prompt'}]};
 const question=await turn('look it up',{focus:different});
 assert.equal(question.confirmSearch,'t');assert(!question.plan);
 assert.equal((await turn('submit the typed input on Google',{focus:different})).plan.steps[0].source_task_id,'t');
 assert(!(await turn('yes',{state:{...state,task_id:'new'},history:[{role:'assistant',confirm_search:'t'}]})).plan);
 assert(!(await turn('search it',{history:[...h,{role:'user',text:'New topic: help me cook dinner'}]})).plan);
 assert.equal((await turn('have you searched?',{state:{...state,stage:'uncertain'}})).reply.includes('couldn’t confirm'),true);
 const external=await turn('did you search it?',{history:[...h,{role:'assistant',search:{used:true,query:'Different web topic'},sources:[{url:'https://example.org/'}]}]});
 assert.match(external.reply,/web sources for “Different web topic”/);
});

test('rank transfer binds the user’s ordinal, preserves explicit draft intent and keeps quoted messages literal',async()=>{
 const {multiTabOrFileGoal,resolveRankedTransferTurn}=require('../desktop/conversation-core/task-controller.cjs');
 for(const prompt of ['copy #21 from Hacker News and send it to ChatGPT','from hacker news copy the twenty-first headline and forward it to ChatGPT','send the twenty-first headline from HN to ChatGPT']){
  const p=multiTabOrFileGoal(prompt);assert(p.steps[0].target.includes('21'));assert.equal(p.steps[0].tab_id,'hacker news');assert.deepEqual(p.steps[1],{action:'chatgpt_prompt',submit:true});
 }
 const drafted=multiTabOrFileGoal('copy story 21 from Hacker News and paste into ChatGPT');
 assert.equal(drafted.steps[1].submit,false);
 assert.equal(multiTabOrFileGoal('send "story 21 from Hacker News" to ChatGPT').steps[0].text,'story 21 from Hacker News');
 assert.equal(multiTabOrFileGoal('copy line 21 or 23 from Hacker News and send to ChatGPT').kind,'clarify_clause');
 const s='Take the 18th HN headline and get it into ChatGPT as a draft';
 const blocked=await resolveRankedTransferTurn({text:s,choose:async options=>{assert(!options.send_item);return 'send_item';}});
 assert(!blocked.plan);
 const plan=await resolveRankedTransferTurn({text:'Take HN headline 18 and deliver it to ChatGPT',choose:async(options,state)=>{assert.equal(state.rank,18);return 'send_item';}});
 assert.equal(plan.plan.steps[0].target,'18 line');assert.equal(plan.plan.steps[1].submit,true);
});

test('ordinary chat cannot finish with an unsupported search promise or success claim',async t=>{
 const {dir}=fixture(t);
 let draft='Okay, let me search for that.';
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:async()=>({}),
  fetchImpl:async url=>({ok:true,json:async()=>url.endsWith('/api/generate')?{model:'qwen3:8b',done:true}:{model:'qwen3:8b',done:true,message:{content:draft}}})});
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off',archiveSearch:'off'});
 assert.match((await send('How are things coming along?')).reply,/don’t have a verified browser search/);
 draft="Yes, I've searched for the words in the box.";
 assert.match((await send('Any news on that?')).reply,/don’t have a verified browser search/);
 assert.equal((await send('Quote an example status message exactly.')).reply,draft);
});

test('explicit field references survive eviction of the original receipt from rolling dialogue',async t=>{
 const {request,dir}=fixture(t),actions=[];
 const store=new ChatStore(dir,safe);
 const opts={...TEXT_CHAT_DEFAULTS,store,requestImpl:(m,p,b)=>{if(p==='/controller/action')actions.push(b.kind);return request(m,p,b);},fetchImpl:async()=>{throw Error('Use the recorded field.');}};
 let session=new TextSession(opts);
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
 await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 16 number line from Hacker News and paste on Google search bar');
 await request('POST','/manual',{host:'www.google.com',next_results:true});
 const chat=store.list().active;
 for(let i=0;i<56;i++){
  store.append(chat,{role:'user',text:'Discuss a diagram, step '+i});
  store.append(chat,{role:'assistant',text:'Diagram note '+i});
 }
 assert(!store.history(chat).messages.some(m=>m.execution_receipt));
 session=new TextSession({...opts,store:new ChatStore(dir,safe)});
 const result=await send('please submit the already typed text in the Google search field');
 assert.match(result.reply,/Headline 16.*visible/);
 assert.equal(actions.at(-1),'key');
 await session.newChat();
 const fresh=await send('have u saerched?');
 assert.match(fresh.reply,/don’t have a verified browser search/);
 assert(!fresh.reply.includes('Headline 16'));
});

test('different object descriptions bind the recorded search without inventing a query',async()=>{
 const {resolveSearchTurn,ungroundedSearchWording}=require('../desktop/conversation-core/search-turn.cjs');
 const focus={task_id:'t',steps:[{kind:'paste_to_tab'}]},state={task_id:'t',host:'www.google.com',query:'Glass harbors',stage:'prepared'};
 for(const text of ['search it','please run the query','look that up','run what you typed','submit what is in the field','google that headline','look up the text you entered','search for the pasted words','could you run the current query','please search the existing input','run it and tell me what you find','submit the search and show me the results','search the headline in the Google search bar','search that and give me the top match','execute the current query']){
  const r=await resolveSearchTurn({text,state,focus});
  assert.deepEqual(r?.plan?.steps,[{action:'key',key:'Enter',source_task_id:'t'}],text);
 }
 assert(ungroundedSearchWording('Sure. Let me search for you.','do the lookup'));
 assert(!ungroundedSearchWording('I can search the web when requested.','what can you do?'));
 const result=await resolveSearchTurn({text:'My favorite color is blue.',state,focus,choose:async ops=>{assert(!ops.submit_draft);return 'chat';}});
 assert(!result?.plan);
});

test('a missing rank stops a send even when the clipboard holds a previous headline',async t=>{
 const {request,dir}=fixture(t);
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:request,fetchImpl:async()=>{throw Error('No model necessary');}});
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
 await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 9 number line from Hacker News and paste on Google search bar');
 const r=await send('copy the 99th headline from Hacker News and send to ChatGPT');
 assert.equal(r.inline_execution.status,'failed');assert.match(r.reply,/could not verify the requested item/i);
 assert.deepEqual((await request('GET','/inspect',{})).find(p=>p.host==='chatgpt.com').sent,[]);
});

test('a search already submitted manually is read without another Enter or a claim of agent submission',async t=>{
 const {request,dir}=fixture(t);
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:request,fetchImpl:async()=>{throw Error('No generated search statements');}});
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
 await send('Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 25 number line from Hacker News and paste on Google search bar');
 await request('POST','/manual',{host:'www.google.com',query:'Headline 25'});
 const r=await send('please run the query');assert.match(r.reply,/Field measurement network/);
 const packet=await request('POST','/controller/context',{chat_id:session.store.list().active});
 assert.equal(packet.last_search.attempted,false);assert.equal(packet.last_search.stage,'results');
 assert.match((await send('have you searched?')).reply,/saw results.*can’t verify who submitted/i);
});

test('an affirmative to a ranked-transfer clarification resolves the saved rank after a reload',async t=>{
 const {request,dir}=fixture(t);
 const opts={...TEXT_CHAT_DEFAULTS,store:new ChatStore(dir,safe),requestImpl:request,
  fetchImpl:async()=>({ok:true,json:async()=>({model:'qwen3:8b',done:true,message:{content:'{"choice":"clarify"}'}})})};
 let session=new TextSession(opts);
 const send=text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
 await send('open chatgpt.com and news.ycombinator.com in separate tabs');
 const q=await send('Take HN headline 18 and deliver it to ChatGPT');
 assert.match(q.reply,/send Hacker News item 18/);
 session=new TextSession({...opts,store:new ChatStore(dir,safe)});
 assert.match((await send('yes please')).reply,/sent Hacker News story 18.*Headline 18/);
 assert.deepEqual((await request('GET','/inspect',{})).find(p=>p.host==='chatgpt.com').sent,['Headline 18']);
});

const prepareChatDraft='Open chatgpt.com and news.ycombinator.com in separate tabs, then copy the 29 number line from Hacker News and paste on ChatGPT';
function draftSession(t){
 const {request,dir}=fixture(t),actions=[];
 const opts={...TEXT_CHAT_DEFAULTS,requestImpl:async(m,p,b)=>{
  if(p==='/controller/action')actions.push({kind:b.kind,args:b.args});
  return request(m,p,b);
 },fetchImpl:async()=>{throw Error('Unexpected model fallback for a bound request');}};
 const make=()=>new TextSession({...opts,store:new ChatStore(dir,safe)});
 let session=make();
 return {request,actions,send:text=>session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'}),
  restart:()=>{session=make();},newChat:()=>session.newChat(),tabs:()=>request('GET','/inspect',{}),
  manual:body=>request('POST','/manual',body),chatId:()=>session.store.list().active};
}

for(const phrase of ['good now send it','i said send it','send the typed msg to chatgpt']){
 test('draft survives focus and session changes; sends once for '+phrase,async t=>{
  const f=draftSession(t);
  assert.match((await f.send(prepareChatDraft)).reply,/story 29.*draft/);
  await f.manual({host:'chatgpt.com',duplicate:true});
  await f.manual({host:'news.ycombinator.com',focus:true});
  f.restart(); f.actions.length=0;
  const sent=await f.send(phrase);
  assert.match(sent.reply,/sent “Headline 29”.*ChatGPT replied/s);
  assert.match(sent.reply,/Hello from the fixture/);
  assert.deepEqual(f.actions.map(a=>a.kind),['chatgpt_prompt']);
  assert.ok(f.actions[0].args.draft_task_id);
  assert.equal(f.actions[0].args.text,undefined);
  assert.match((await f.send('I said send it')).reply,/found “Headline 29”.*fixture/s);
  const chats=(await f.tabs()).filter(p=>p.host==='chatgpt.com');
  assert.deepEqual(chats.map(p=>p.sent),[['Headline 29'],[]]);
  if(chats[0].fills)assert.deepEqual(chats[0].fills,['Headline 29'],'send cannot overwrite the composer before checking it');
  assert.deepEqual(f.actions.map(a=>a.kind),['chatgpt_prompt','inspect_task_page']);
 });
}

test('a fresh named source and search destination override the active ChatGPT conversation',async t=>{
 const f=draftSession(t);
 await f.send(prepareChatDraft); await f.send('good now send it');
 await f.manual({host:'chatgpt.com',draft:'An unrelated draft to preserve'});
 f.actions.length=0;
 const challenged=await f.send('now copy the 20 number line from hacker news and search on google');
 assert.match(challenged.reply,/story 20.*Headline 20.*human verification/is);
 assert.deepEqual(f.actions.map(a=>a.kind),['copy_from_tab','paste_to_tab']);
 assert.equal(f.actions[0].args.tab_id,'hacker news');
 assert.equal(f.actions[1].args.tab_id,'google');
 assert.ok(f.actions[1].args.source_action_id);
 // Restore the Google home form, as though the user completed the prior interaction.
 await f.manual({host:'www.google.com',navigate:'https://www.google.com/'});
 await f.manual({host:'www.google.com',next_results:true});
 await f.manual({host:'chatgpt.com',focus:true});
 const result=await f.send('From HN copy the twenty-first headline and look it up on Google');
 assert.match(result.reply,/Headline 21/);
 assert.match(result.reply,/Field measurement network/);
 const pages=await f.tabs(),chat=pages.find(p=>p.host==='chatgpt.com'),google=pages.filter(p=>p.host==='www.google.com');
 assert.equal(google.length,1);
 assert.equal(new URL(google[0].url).searchParams.get('q'),'Headline 21');
 assert.deepEqual(chat.sent,['Headline 29']);assert.equal(chat.value,'An unrelated draft to preserve');
});

for(const change of [{draft:'A different message'}, {draft:''}, {navigate:'https://chatgpt.com/c/someone-else'}, {close:true}]){
 test('draft continuation leaves changed or missing composer alone '+JSON.stringify(change),async t=>{
  const f=draftSession(t);
  await f.send(prepareChatDraft);await f.manual({host:'chatgpt.com',...change});
  const result=await f.send('send the typed msg to chatgpt');
  assert.match(result.reply,/no longer matches|could not find the requested tab/i);
  const chat=(await f.tabs()).find(p=>p.host==='chatgpt.com');
  if(chat){assert.deepEqual(chat.sent,[]);assert.equal(chat.value,change.draft??'Headline 29');}
 });
}

test('missing draft, different chat and an explicitly quoted literal are distinct',async t=>{
 const f=draftSession(t);
 assert.match((await f.send('send the typed msg to ChatGPT')).reply,/Which draft/);
 await f.send(prepareChatDraft);
 await f.newChat();
 assert.match((await f.send('good now send it')).reply,/Which draft/);
 assert.deepEqual((await f.tabs()).find(p=>p.host==='chatgpt.com').sent,[]);
 await f.manual({host:'chatgpt.com',draft:''});
 const r=await f.send('send “the typed msg” to ChatGPT');
 assert.match(r.reply,/sent “the typed msg”/);
});

test('a transfer with a missing rank or ambiguous source cannot write to either destination',async t=>{
 const f=draftSession(t);
 await f.send(prepareChatDraft);
 for(const [text,duplicate] of [['copy story 99 from HN and search Google for it',false],['copy story 20 from HN and search on Google',true]]){
  if(duplicate)await f.manual({host:'news.ycombinator.com',duplicate:true});
  f.actions.length=0;
  const result=await f.send(text);
  assert.match(result.reply,/could not verify the requested item|Several tabs match/i);
  assert.deepEqual(f.actions.map(a=>a.kind),['copy_from_tab']);
  const pages=await f.tabs();assert(!pages.some(p=>p.host==='www.google.com'));
  assert.equal(pages.find(p=>p.host==='chatgpt.com').value,'Headline 29');
 }
});

test('pressing Enter after a chat draft returns to its editor while a Google tab is focused',async t=>{
 const f=draftSession(t);
 await f.send('Open chatgpt.com, www.google.com and news.ycombinator.com in separate tabs');
 await f.send('copy the 14 line from Hacker News and paste on ChatGPT');
 await f.manual({host:'www.google.com',focus:true});
 f.actions.length=0;
 const result=await f.send('now hit enter');
 assert.match(result.reply,/sent “Headline 14”/);
 assert.deepEqual(f.actions.map(a=>a.kind),['chatgpt_prompt']);
 assert.deepEqual((await f.tabs()).find(p=>p.host==='chatgpt.com').sent,['Headline 14']);
});

test('thinking emoji and so stay in conversation when a model offers the same generic reply',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-reaction-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const store=new ChatStore(dir,safe),id=store.list().active;
 store.append(id,{role:'user',text:'what u can do'});
 store.append(id,{role:'assistant',text:'I can read from one browser tab and work in another.'});
 const actions=[];
 const session=new TextSession({...TEXT_CHAT_DEFAULTS,store,requestImpl:async(m,p)=>{if(p==='/controller/action')actions.push(p);return {};},
  fetchImpl:async url=>({ok:true,json:async()=>url.endsWith('/api/generate')?{model:'qwen3:8b',done:true}:{model:'qwen3:8b',done:true,message:{content:"So? I'm here to help with anything you need!"}}})});
 for(const text of ['🤔','so','really']){
  const r=await session.send({text,provider:'ollama',model:'qwen3:8b',webSearch:'off'});
  assert.doesNotMatch(r.reply||'',/anything you need|^so\?/i);
  if(text==='really')assert.match(r.reply,/page and a row/);
 }
 assert.deepEqual(actions,[]);
});
