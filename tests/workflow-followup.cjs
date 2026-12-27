const assert=require('node:assert/strict'),{outcome,needsFollowup}=require('../desktop/workflow-followup.cjs');
const p=outcome({status:'completed',message:'Done—the draft is updated.'},2);
assert(needsFollowup(p,2,0));assert(!needsFollowup(p,3,0));assert(!needsFollowup(p,2,1));p.spoken=true;assert(!needsFollowup(p,2,0));p.spoken=false;p.retried=true;assert(!needsFollowup(p,2,0));assert.equal(outcome({status:'dispatched',message:'Requested'},2),null);
console.log('Workflow follow-up: terminal outcome only, same turn, no pending tools, one retry, no duplicate speech.');
