const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),esbuild=require('esbuild'),{JSDOM}=require('jsdom');
const file=path.resolve('tests/.call-scroll.cjs');
(async()=>{let root,dom;try{
 esbuild.buildSync({entryPoints:['ui/useConversationScroll.js'],bundle:true,platform:'node',external:['react'],outfile:file});dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.invalid'});Object.assign(global,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
 const frames=new Map(),observers=[];let id=0,position=700,writes=0,unread=false,api;
 global.requestAnimationFrame=f=>{frames.set(++id,f);return id;};global.cancelAnimationFrame=id=>frames.delete(id);global.ResizeObserver=class{constructor(f){this.f=f;this.disconnected=false;observers.push(this);}observe(){}disconnect(){this.disconnected=true;}};
 const React=require('react'),{act}=React,{createRoot}=require('react-dom/client'),{useConversationScroll}=require(file);
 const el={scrollHeight:1000,clientHeight:300,get scrollTop(){return position;},set scrollTop(n){writes++;position=Math.min(n,this.scrollHeight-this.clientHeight);}};
 function Fixture({chat='a',revision='a'}){const logRef=React.useRef(el),contentRef=React.useRef({}),follow=React.useRef(true);api=useConversationScroll({logRef,contentRef,follow,setUnread:v=>unread=v,chatId:chat,revision});return null;}
 root=createRoot(document.getElementById('root'));const render=p=>act(async()=>root.render(React.createElement(Fixture,p))),flush=async()=>act(async()=>{const batch=[...frames.values()];frames.clear();batch.forEach(f=>f());});
 await render({});await flush();writes=0;
 for(let i=0;i<60;i++)observers[0].f();assert.equal(frames.size,1,'coalesce resize work into one paint');await flush();assert.equal(writes,1);
 api.scrollProps.onWheel({deltaY:-100});position=500;api.scrollProps.onScroll();assert(unread);await render({revision:'new caption'});await flush();assert.equal(position,500,'caption growth does not pull reader down');
 api.latest();await flush();assert.equal(position,700);assert(!unread);
 await render({chat:'b',revision:'new chat'});await flush();assert.equal(position,700);
 observers[0].f();assert.equal(frames.size,1);await act(async()=>root.unmount());root=null;assert.equal(frames.size,0);assert(observers.every(o=>o.disconnected));
 console.log('Call scroll: resize coalescing, stable single scroll owner, user scroll-up retention, explicit latest, chat reset and observer/frame cleanup passed. Simulated dimensions only.');
 }finally{if(root){const {act}=require('react');await act(async()=>root.unmount());}dom?.window.close();delete global.ResizeObserver;delete global.requestAnimationFrame;delete global.cancelAnimationFrame;fs.rmSync(file,{force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
