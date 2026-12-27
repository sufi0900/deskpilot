const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');const {JSDOM}=require('jsdom'),esbuild=require('esbuild');
const dom=new JSDOM('<div id="root"></div>',{url:'https://app.invalid'});global.window=dom.window;global.document=dom.window.document;global.HTMLElement=dom.window.HTMLElement;global.IS_REACT_ACT_ENVIRONMENT=true;
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');const temp=path.join(__dirname,'.c1-ui-bundle.cjs');
esbuild.buildSync({entryPoints:['ui/C1Diagnostics.jsx'],bundle:true,platform:'node',format:'cjs',external:['react'],outfile:temp});const Component=require(temp).default;
(async()=>{const calls=[];let fail=false;const call=async(m,p)=>{calls.push([m,p]);if(fail)throw Error('Backend offline');return p==='/c1/status'?{manifest:{release:'0.33.0',id:'abc'},audit:{events:[],available:true,retention:'bounded'}}:{cleared:true};};const root=createRoot(document.getElementById('root'));try{
 await act(async()=>root.render(React.createElement(Component,{call,ready:false})));assert([...document.querySelectorAll('button')].every(x=>x.disabled));
 await act(async()=>root.render(React.createElement(Component,{call,ready:true})));await act(async()=>document.querySelector('button').click());assert(document.body.textContent.includes('Release 0.33.0'));assert.deepEqual(calls[0],['GET','/c1/status']);
 await act(async()=>document.querySelectorAll('button')[1].click());assert(calls.some(x=>x[0]==='POST'&&x[1]==='/c1/clear'));
 fail=true;await act(async()=>document.querySelector('button').click());assert.equal(document.querySelector('[role=alert]').textContent,'Backend offline');console.log('C1 Diagnostics controls, readiness, metadata status and recoverable error checks passed');
 }finally{await act(async()=>root.unmount());fs.rmSync(temp,{force:true});dom.window.close();}})().catch(e=>{fs.rmSync(temp,{force:true});console.error(e);process.exitCode=1;});
