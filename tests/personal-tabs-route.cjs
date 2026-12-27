const test=require('node:test');
const assert=require('node:assert/strict');
const {personalTabFrame,interpretTabQuestion}=require('../desktop/conversation-core/personal-tab-frame.cjs');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const turns=[
 ['can u see chatgpt in the tab','presence','chatgpt'],
 ['can u see ahref on my browser','presence','ahref'],
 ['open the browser and switch to chatgpt tab','select','chatgpt'],
 ['is there any chatgpt tab opened','presence','chatgpt'],
 ['give me screenshot of my doitwithai - Google Gemini"','capture','doitwithai - google gemini'],
 ['take ss of my Pinterest tab opened in my browser','capture','pinterest'],
 ['how many browser and browser tabs are opened','count',''],
 ['close the analytics tab','close','analytics'],
 ['read the Gmail tab','read','gmail']
];
for(const [text,operation,query] of turns)test(text,()=>assert.deepEqual(personalTabFrame(text),{operation,query}));
test('correction preserves target without replaying a mutation',()=>{
 const turn={role:'user',text:'can u see chatgpt in the tab'};
 assert.deepEqual(personalTabFrame('u can see on my browser it already opened',[turn]),{operation:'presence',query:'chatgpt'});
 assert.equal(personalTabFrame('try again',[{role:'user',text:'close the analytics tab'}]),null);
});
test('app and file namespaces stay separate',()=>{
 for(const q of ['how mnay notepad tabs are opened','count explorer tabs','open Screenshot (1310)','what is a browser extension'])assert.equal(personalTabFrame(q),null);
});
test('model frame cannot authorize mutation or invent a target',async()=>{
 for(const row of [{operation:'close',query:'work'},{operation:'presence',query:'invented'}]){
 const mock=async()=>({ok:true,json:async()=>({message:{content:JSON.stringify(row)}})});
 assert.equal(await interpretTabQuestion('Any sign of work in my tabs?',[],'test',mock),null);
 }
});
test('text entry queries connected profiles before Ollama or web research',async()=>{
 const messages=[];
 const session=new TextSession({store:{list:()=>({active:'test'}),history:()=>({messages}),append:(_,m)=>messages.push(m)},nativeToolAgent:true,fetchImpl:()=>{throw Error('unexpected inference')},requestImpl:async(method,url,body)=>{
 assert.equal(url,'/browser/personal-tabs');assert.equal(body.query,'chatgpt');return {ok:true,summary:'Located in Work profile.'};
 }});
 assert.equal((await session.send({text:turns[0][0]})).reply,'Located in Work profile.');
});
test('ordinal references the actual choices shown in this conversation',()=>{
 const choice={connection:'a',window:2,tab:9,url_key:'key'};
 const history=[{role:'assistant',execution_receipt:{tab_choices:[{},choice]}}];
 assert.deepEqual(personalTabFrame('switch to the second one',history),{operation:'select',query:'',choice});
 assert.equal(personalTabFrame('switch to the Gmail tab and take a screenshot of it').operation,'capture');
});
