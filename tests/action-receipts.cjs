const assert=require('node:assert/strict'),{receipt,matching,finalReceipt,merge}=require('../desktop/action-receipts.cjs');
assert.equal(receipt('inspect_browser_tab',{verified:true,status:'completed'}),null);
assert.equal(receipt('record_task_intent',{status:'completed'}),null);
assert.equal(receipt('close_browser_tab',{status:'dispatched'}).verified,false);
assert.equal(receipt('close_browser_tab',{status:'completed'}).verified,false);
assert.equal(receipt('close_browser_tab',{verified:true}).verified,true);
assert.equal(receipt('revise_browser_form',{requested_satisfied:true,interaction_state:'completed',message:'Cleared the subject.'}).message,'Cleared the subject.');
assert.equal(receipt('revise_browser_form',{verified:true,status:'partial',message:'Only one field changed.'}).verified,false);
assert.equal(matching('The tab remains open!','The tab remains open.'),true);
assert.equal(matching('The tab is closed.','The tab remains open.'),false);
assert(finalReceipt({input:'close tab',replyText:'I closed it.'}).includes('haven’t verified'));
console.log('Action receipts: reads, intent metadata, dispatch, partial failure, verified clear and unsupported claims passed.');

assert.equal(merge({message:'First action failed.',verified:false},{message:'Second action finished.',verified:true}).verified,false,'A later success cannot erase an earlier failure');
const observed=receipt('report_browser_result',{result_observed:true,verified:true,message:'The page currently shows: Volume 100',evidence:{kind:'fresh_page_excerpts'}});

assert.equal(observed.observationOnly,true);assert.equal(observed.verified,false);assert.equal(merge({message:'Uncertain write',verified:false},observed).message,observed.message);
assert.equal(finalReceipt({input:'Do you know about the update checker tool?',replyText:'It checks installed versions.'}),null);
assert.equal(finalReceipt({statusReport:{message:'The last attempt stopped because browser control is disabled.'},actionReceipt:{message:'Old generic failure'}}),'The last attempt stopped because browser control is disabled.');
assert(receipt('fill_browser_field',{errorCode:'PERMISSION_REQUIRED'}).message.includes('not enabled'));
