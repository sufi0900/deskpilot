const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),esbuild=require('esbuild'),{JSDOM}=require('jsdom');
(async()=>{
 const file=path.resolve('tests/.voice-text-build.cjs');await esbuild.build({stdin:{contents:"export {ChatMessages} from './ui/ChatSurface.jsx'",resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'node',external:['react','react-dom'],outfile:file});
 const dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.invalid'});global.window=dom.window;global.document=dom.window.document;global.navigator=dom.window.navigator;global.IS_REACT_ACT_ENVIRONMENT=true;
 let clock=0,next=0;const frames=new Map(),listeners=new Set(),media={matches:false,addEventListener:(n,f)=>listeners.add(f),removeEventListener:(n,f)=>listeners.delete(f)};
 global.matchMedia=()=>media;global.requestAnimationFrame=f=>{frames.set(++next,f);return next;};global.cancelAnimationFrame=id=>frames.delete(id);
 const React=require('react'),{act}=React,{createRoot}=require('react-dom/client'),{ChatMessages}=require(file);const root=createRoot(document.getElementById('root'));
 let oldReads=0;const previous={role:'assistant',get text(){oldReads++;return 'Previous answer';}},full='A browser tab holds one page. Another tab holds another page.',messages=[previous,{role:'assistant',text:full,voiceKey:'v'}];let view={key:'v',text:full,characters:10,phase:'playing'};
 const render=()=>act(async()=>root.render(React.createElement(ChatMessages,{messages,voiceView:view,onCopy:()=>{}}))),tick=()=>act(async()=>{clock+=32;const batch=[...frames.values()];frames.clear();batch.forEach(f=>f(clock));});
 try{
  await render();oldReads=0;assert(document.querySelector('.voice-reply-text').textContent.includes('Preparing'));
  let prior=0;for(let i=0;i<12;i++){await tick();const node=document.querySelector('.voice-reply-text'),s=node.querySelector('.voice-reply-wait')?'':node.textContent;assert(s.length>=prior&&s.length<=10);prior=s.length;}
  assert.equal(prior,10);assert.equal(frames.size,0,'No animation frames when target is reached');assert.equal(oldReads,0,'Animating one reply must not render old messages');
  view={...view,characters:30};await render();await tick();assert(document.querySelector('.voice-reply-text').textContent.length<=30);assert.equal(oldReads,0,'Playback target update must not render old messages');
  media.matches=true;await act(async()=>listeners.forEach(f=>f()));assert.equal(document.querySelector('.voice-reply-text').textContent,full.slice(0,30));assert.equal(frames.size,0,'Reduced motion must stop catch-up frames');
  media.matches=false;await act(async()=>listeners.forEach(f=>f()));view={...view,characters:full.length};await render();assert(frames.size>0);view={...view,phase:'finished'};await render();assert.equal(frames.size,0,'Finished playback must cancel animation');assert(document.body.textContent.includes(full));assert.equal(document.querySelector('.voice-reply-text'),null);
  const css=fs.readFileSync('ui/style.css','utf8');assert(css.includes('@media(prefers-reduced-motion:reduce)'));assert(css.includes('voice-word-appear 150ms'));
  await act(async()=>root.unmount());assert.equal(listeners.size,0);assert.equal(frames.size,0);
  console.log('Voice text: bounded smooth reveal, no idle frame loop, old-row render isolation, reduced motion, completion fallback and lifecycle cleanup passed.');
 }finally{await act(async()=>root.unmount());dom.window.close();fs.unlinkSync(file);delete global.matchMedia;delete global.requestAnimationFrame;delete global.cancelAnimationFrame;}
})().catch(e=>{console.error(e);process.exitCode=1;});
