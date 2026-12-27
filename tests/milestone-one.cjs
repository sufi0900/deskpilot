'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { TextSession } = require('../desktop/conversation-core/text-session.cjs');
const { ChatStore } = require('../desktop/chat-store.cjs');
const { UnifiedCall } = require('../desktop/conversation-core/unified-call.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-note-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dest = path.join(root, 'Research');
  fs.mkdirSync(dest);
  const safe = { isEncryptionAvailable: () => true, encryptString: Buffer.from, decryptString: b => b.toString() };
  const store = new ChatStore(path.join(root, 'chats'), safe);
  const text = 'BEGIN\n' + 'sample '.repeat(4100) + '\nFinal observation: the river rose.';
  const calls = [];
  const page = { ok: true, text, sha256: require('node:crypto').createHash('sha256').update(text).digest('hex'), title: 'River Δ', url: 'https://example.org/river' };
  const session = new TextSession({ store, nativeToolAgent: true, fetchImpl: async () => { throw Error('unexpected inference'); },
    requestImpl: async (method, route, body) => {
      if (route === '/folders') return {workspace:dest,roots:[{path:dest,enabled:true,exists:true}]};
      assert.equal(route, '/browser/personal-tabs'); calls.push(body);
      if (body.operation === 'list') return {ok:true,summary:'The River and Weather tabs are open.'};
      assert.equal(body.operation, 'note'); return page;
    } });
  return { root,dest,session,calls,page,text,send:text=>session.route('POST','/text-chat/turn',{ text }) };
}

test('typed turn saves one complete page and subsequent turns do not write', async t => {
  const f=fixture(t);
  assert.equal((await f.send('How would I save this page as a note?')).executed,false);
  const r=await f.send('Read this browser tab and save a note in a new folder in my Research folder.');
  assert.equal(r.executed,true,r.reply);
  const file=r.receipt.verified_artifacts[0].path;
  assert.equal(fs.readFileSync(file,'utf8'),f.text);
  assert.match((await f.send('What did the author say at the end?')).reply,/the river rose/);
  assert.match((await f.send('retry')).reply,/already|saved/i);
  await f.send('hi');
  await f.send('list my browser tabs');
  assert.equal(fs.readdirSync(f.dest).length,1);
  assert.equal(f.calls.filter(x=>x.operation==='note').length,1);
});

test('finalized voice call uses the same writer for a named tab', async t=>{
  const f=fixture(t),call=new UnifiedCall(f.session);
  const settings={provider:'ollama',model:'qwen3.5:9b-q4_K_M',tone:'professional',webSearch:'off'};
  const c=call.start({chat_id:f.session.store.list().active,preferences:settings});
  const r=await call.turn(c.id,{text:'Save the River tab as a note in my Research folder.'});
  assert.equal(r.executed,true,r.reply);assert.equal(f.calls[0].query,'River');
  assert.equal(fs.readFileSync(r.receipt.verified_artifacts[0].path,'utf8'),f.text);
});

test('an interrupted or incomplete browser read never creates an empty note', async t=>{
  const f=fixture(t);Object.assign(f.page,{ok:false,summary:'Page changed.'});
  const r=await f.send('Save this tab to my Research folder.');
  assert.equal(r.executed,false);assert.deepEqual(fs.readdirSync(f.dest),[]);
});

test('disk mismatch, an unavailable destination, and cancellation cannot create a note',async t=>{
  const f=fixture(t);
  const absent=path.join(f.root,'absent');
  assert.equal((await f.send('Save this page to '+absent)).receipt.status,'failed');
  assert.equal(f.calls.length,0);
  f.page.sha256='0'.repeat(64);
  assert.equal((await f.send('Save this page to my Research folder')).executed,false);
  let release,started;
  const gate=new Promise(r=>started=r);
  const request=f.session.requestImpl;
  f.session.requestImpl=async(...args)=>{if(args[1]==='/browser/personal-tabs'){started();await new Promise(r=>release=r);}return request(...args)};
  const pending=f.send('Save this page to my Research folder');
  await gate;f.session.cancel();release();
  assert.equal((await pending).status,'cancelled');
  assert.deepEqual(fs.readdirSync(f.dest),[]);
});

test('an immediate follow-up can accept an offer; quoted or negative instructions never save',async t=>{
  const f=fixture(t);
  for(const msg of ['What if I said “save this tab”?','Do not save this page.','How can I save this page?']) {
    assert.equal((await f.send(msg)).executed,false);
  }
  assert.equal(f.calls.length,0);
  assert.equal((await f.send('Go ahead and save it in my Research folder.')).executed,true);
  assert.equal(fs.readdirSync(f.dest).length,1);
});

test('clarifies a duplicate title before writing and binds the numbered choice',async t=>{
  const f=fixture(t);const normal=f.session.requestImpl;
  const choice=n=>({connection:'a'.repeat(36),session:'b'.repeat(36),window:2,tab:n,url_key:'c'.repeat(64)});
  f.session.requestImpl=(method,route,body)=>{
    if(route==='/browser/personal-tabs'&&!body.choice)return {ok:false,summary:'Which tab?',tab_choices:[choice(5),choice(8)]};
    if(route==='/browser/personal-tabs')assert.deepEqual(body.choice,choice(8));
    return normal(method,route,body);
  };
  assert.equal((await f.send('Export the River tab to my Research folder')).executed,false);
  assert.equal(fs.readdirSync(f.dest).length,0);
  assert.equal((await f.send('2')).executed,true);
});

test('missing source buffer copies the original bytes without overwriting an existing note',async t=>{
  const {executeCleanDesktopAction}=require('../desktop/conversation-core/clean-tool-bus.cjs');
  const f=fixture(t),original=path.join(f.root,'original.txt');
  const prev=process.cwd(),env=process.env.PC_AGENT_HEADLESS_TEST;
  process.chdir(f.root);process.env.PC_AGENT_HEADLESS_TEST='1';
  t.after(()=>{process.chdir(prev);if(env===undefined)delete process.env.PC_AGENT_HEADLESS_TEST;else process.env.PC_AGENT_HEADLESS_TEST=env});
  const bytes=Buffer.from('Costs €25\r\nEnd\r\n');
  fs.writeFileSync(original,bytes);
  const opts={chatId:'copy-test',customSnapshot:{windows:[],browserTabs:[],notepadTabs:[{id:'N3',title:'Budget.txt',savedPath:original,tabIndex:1,fullText:'',contentPreview:''}]}};
  const act={intent:'focus_or_switch_target',scope:'notepad',symbolicId:'N3',saveToDrive:'D'};
  const result=await executeCleanDesktopAction(act,opts);
  assert.equal(result.ok,true,result.summary);assert.deepEqual(fs.readFileSync(result.artifact.path),bytes);
  assert.equal((await executeCleanDesktopAction(act,opts)).ok,false);
});

test('normal multi-tab entry reaches live-index refresh and a failed read cannot report success',async t=>{
  const f=fixture(t);
  const idx=require('../desktop/conversation-core/aci-world-state-index.cjs').globalAciWorldStateIndex;
  const snap={windows:[],browserTabs:[],notepadTabs:[]};
  const refresh=t.mock.method(idx,'refreshIndex',async()=>snap);
  const r=await f.send('switch to B7 and B8 and take ss of both');
  assert.ok(refresh.mock.callCount()>0,r.reply);assert.doesNotMatch(r.reply,/customTabStateDir is not defined/);
  t.mock.method(idx,'readActiveTabOrWindowContent',async()=>({ok:false,content:''}));
  const bus=require('../desktop/conversation-core/clean-tool-bus.cjs');
  const result=await bus.executeCleanDesktopAction({intent:'inspect_specific_tab_content',symbolicId:'N1',scope:'notepad'},
    {customSnapshot:{...snap,notepadTabs:[{id:'N1',title:'abc.txt',tabIndex:1}]}});
  assert.equal(result.ok,false);
});

test('current focus wins over the first ID mentioned in a historical list',()=>{
  const {globalTurnArtifactCache,resolveCleanDesktopAction}=require('../desktop/conversation-core/clean-tool-bus.cjs');
  const chatId='two-focus';
  globalTurnArtifactCache.setActiveFocus(chatId,{id:'B2',title:'Report',scope:'browser'});
  const action=resolveCleanDesktopAction('read it',{chatId,history:[{role:'assistant',text:'[B1] Home; [B2] Report.'}]});
  assert.equal(action.symbolicId,'B2');
  globalTurnArtifactCache.clear(chatId);
});

test('alternate wording, drive letters and informational questions',()=>{
  const {pageNoteIntent}=require('../desktop/conversation-core/page-note.cjs');
  for (const [text,target] of [
    ['Read the current browser tab and save a note in a new folder on my F drive.',''],
    ['Save a note from the current page to F drive',''],
    ['Create a note from the Rainfall Δ tab in my Documents folder','Rainfall Δ'],
    ['Save the tab titled Rainfall Δ to F drive','Rainfall Δ']
  ]) assert.equal(pageNoteIntent(text).query,target,text);
  for(const text of ['Can you tell me how to save this page?','Save this page but do not write anything yet']){
    assert.equal(pageNoteIntent(text).kind,'reply');
  }
});
