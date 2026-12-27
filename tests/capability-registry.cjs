const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const {capabilityRegistrySummary}=require('../desktop/conversation-core/capability-registry.cjs');
const root=path.resolve(__dirname,'..'),summary=capabilityRegistrySummary({includeNames:true});
assert.equal(summary.plan_operations,60);assert.equal(summary.operation_ids.length,60);assert.equal(summary.execution_authorized,false);assert.equal(summary.live_availability,'not_checked');assert.equal(summary.sha256,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'tool-registry.json'))).digest('hex'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-registry-'));try{
 const file=path.join(dir,'registry.json');fs.writeFileSync(file,'{}');assert.equal(capabilityRegistrySummary({file}).status,'unavailable');
 const data=JSON.parse(fs.readFileSync(path.join(root,'tool-registry.json')));fs.writeFileSync(file,JSON.stringify(data));assert.equal(capabilityRegistrySummary({file}).version,'0.35.57');
 data.version='updated';fs.writeFileSync(file,JSON.stringify(data));assert.equal(capabilityRegistrySummary({file}).version,'updated','No stale registry cache');
 data.operations.push(data.operations[0]);fs.writeFileSync(file,JSON.stringify(data));assert.equal(capabilityRegistrySummary({file}).status,'unavailable');
 console.log('Capability discovery: canonical digest, live refresh, duplicate/missing contract fail-closed and no authorization inference passed.');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
