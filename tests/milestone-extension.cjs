const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'),crypto=require('node:crypto');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('tests/fixtures/page-note/river.html','utf8');
const url='http://example.org/river';
const dom=new JSDOM(html,{url});
const fixture=Array.from(dom.window.document.querySelectorAll('h1,p'),el=>el.textContent).join('\n');
function bridge(){
  let sent,permit=true,active=true;
  const event={addListener(){}};
  const tab={id:2,windowId:1,active:true,title:'River Notebook',url};
  const {window}=new JSDOM(html,{url});
  const document=window.document;
  Object.defineProperty(document,'readyState',{get:()=>'complete'});
  const chrome={storage:{local:{get:async()=>({enabled:true,control:false}),set:async()=>{}},onChanged:event},
    tabs:{get:async()=>({...tab,active}),query:async()=>[tab],onUpdated:event,onRemoved:event,onActivated:event,onCreated:event},
    windows:{getLastFocused:async()=>({id:1})},permissions:{contains:async()=>permit,onAdded:event,onRemoved:event},
    scripting:{executeScript:async({func,args})=>[{result:func(...args),documentId:'doc1'}]},
    runtime:{connectNative:()=>({postMessage:m=>sent=m,onMessage:event,onDisconnect:event}),onInstalled:event,onStartup:event,onMessage:event},
    alarms:{onAlarm:event}};
  const c=vm.createContext({crypto:crypto.webcrypto,TextEncoder,URL,Date,chrome,document,getComputedStyle:window.getComputedStyle.bind(window),location:new URL(tab.url),importScripts(){}});
  for(const name of ['page-controls.js','worker.js'])vm.runInContext(fs.readFileSync('tab-extension/'+name,'utf8'),c);
  return {deny:()=>permit=false,unselect:()=>active=false,change:()=>document.body.append('changed'),async read(spec){
    c.packet={kind:'read',id:'1'.repeat(24),tab:{...tab,url_key:crypto.createHash('sha256').update(tab.url).digest('hex')},expires:Date.now()/1000+20,text:JSON.stringify({scope:'page_note',...spec})};
    await vm.runInContext('command(packet)',c);return sent.result;
  }};
}
test('extension worker and page extractor return all long fixture text in bounded chunks',async()=>{
  const b=bridge();let all='',hash;
  do{const r=await b.read({offset:Array.from(all).length,sha256:hash,current:true});
    assert.equal(r.ok,true,r.error);assert.ok(r.content.text.length<=16000);
    hash=r.content.sha256;all+=r.content.text;
  }while(all.length<fixture.length);
  assert.equal(all,fixture);assert.equal(hash,crypto.createHash('sha256').update(all).digest('hex'));
  assert.match(all,/Final marker: the blue gauge read 42 centimetres/);
});
test('extension rejects changed content, lost active tab, and denied site read',async()=>{
  const b=bridge(),first=await b.read({offset:0});b.change();
  assert.equal((await b.read({offset:16000,sha256:first.content.sha256})).ok,false);
  b.unselect();assert.equal((await b.read({offset:0,current:true})).ok,false);
  b.deny();assert.equal((await b.read({offset:0})).ok,false);
});

test('chat entry through Python tab lookup, extension packets, and disk readback',async t=>{
  const os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
  const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'page-note-integration-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const b=bridge(),packets={};
  let offset=0;
  while(offset<fixture.length){
    const r=await b.read({offset,current:true});assert.equal(r.ok,true,r.error);
    packets[offset]=r;offset+=Array.from(r.content.text).length;
  }
  const reader=[
    'import asyncio,json,sys,time',
    'from pathlib import Path',
    'from agent.chrome_control import atomic_write',
    'from agent.personal_tabs import personal_tabs',
    'root=Path(sys.argv[1]); request,packets=json.load(sys.stdin)',
    'cid="a"*36; now=time.time()',
    'tab=dict(id=2,windowId=1,title="River Notebook",url="http://example.org/river",url_key="1"*64,active=True,windowFocused=True)',
    'atomic_write(root/"browser-connections"/cid/"snapshot.json",dict(connection_id=cid,browser_session_id=cid,connected_at=now,updated=now,tabs=[tab]))',
    'class Bridge:',
    ' async def run(self,kind,target,spec,*,bound):',
    '  assert kind=="read" and target=="2" and bound[1]["title"]=="River Notebook"',
    '  return packets[str(json.loads(spec)["offset"])]',
    'print(json.dumps(asyncio.run(personal_tabs(root,Bridge(),request))))'
  ].join('\n');
  const messages=[];
  const session=new TextSession({nativeToolAgent:true,store:{list:()=>({active:'one'}),history:()=>({messages}),append:(_,m)=>messages.push(m)},
    requestImpl:async(method,url,body)=>{
      if(url==='/folders')return {workspace:tmp};
      assert.equal(url,'/browser/personal-tabs');
      const python=process.platform==='win32'?path.join('.venv','Scripts','python.exe'):'python3';
      const r=spawnSync(python,['-c',reader,tmp],{input:JSON.stringify([body,packets]),encoding:'utf8'});
      assert.equal(r.status,0,r.stderr||String(r.error));return JSON.parse(r.stdout);
    }});
  const r=await session.route('POST','/text-chat/turn',{modality:'voice_note',text:'Save this page in a new folder in my workspace.'});
  assert.equal(r.executed,true,r.reply);
  assert.equal(fs.readFileSync(r.receipt.verified_artifacts[0].path,'utf8'),fixture);
});
