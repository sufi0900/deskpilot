const assert=require('node:assert/strict');const {verifyVoiceWording}=require('../desktop/reply-grounding.cjs');
(async()=>{
 const options={key:'fixture',candidate:'Equivalent transcript fixture',expected:'Approved reply fixture',language:'Pakistani Urdu'};
 const verdict=supported=>async(url,o)=>{const b=JSON.parse(o.body);assert(!b.tools);assert(b.systemInstruction.parts[0].text.includes('missing blockers'));return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({supported})}]}}]})};};
 assert.equal(await verifyVoiceWording({...options,fetchImpl:verdict(true)}),true);assert.equal(await verifyVoiceWording({...options,fetchImpl:verdict(false)}),false);assert.equal(await verifyVoiceWording({...options,fetchImpl:async()=>{throw Error('offline');}}),false);assert.equal(await verifyVoiceWording({...options,candidate:options.expected,fetchImpl:async()=>{throw Error('must not call');}}),true);console.log('Speech semantic-verdict boundary accepts only supported wording and fails closed on mismatch/offline.');
})().catch(e=>{console.error(e);process.exitCode=1;});
