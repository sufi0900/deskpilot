const assert=require('node:assert/strict');const {networkDiagnostic,decodeResponse}=require('../desktop/network-diagnostics.cjs');
(async()=>{
 const d=networkDiagnostic({error:{name:'Error',message:'wss://private?key=secret',cause:{code:'ECONNRESET',name:'Error',message:'secret'}}});assert.equal(d.errors[1].code,'ECONNRESET');assert(!JSON.stringify(d).includes('secret'));
 await assert.rejects(()=>decodeResponse({status:500,ok:false,text:async()=> 'Internal Server Error secret'}),/HTTP 500 with a non-JSON/);
 await assert.rejects(()=>decodeResponse({status:503,ok:false,text:async()=>JSON.stringify({detail:'Connection failed'})}),/Connection failed/);
 assert.deepEqual(await decodeResponse({status:200,ok:true,text:async()=>'{"models":[]}'}),{models:[]});
 console.log('Network cause codes, credential exclusion and JSON/non-JSON responses passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
