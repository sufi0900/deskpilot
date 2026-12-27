const assert=require('node:assert/strict');const {toolSummary}=require('../desktop/gemini.cjs');
const ref='fresh-control';const result={task:{id:'task',status:'completed',plan:{text:'unused duplication'},log:[{tool:'chrome.observe',output:{content:{controls:[{ref}],text:'x'.repeat(40000)}}}]},observations:{current_folder:null}};
const payload=toolSummary(result);assert.equal(payload.task.log[0].output.content.controls[0].ref,ref);assert.equal(payload.task.log[0].output.content.text.length,40000);assert.equal(payload.task.plan,undefined);assert.equal(typeof payload,'object');
console.log('Structured tool results preserve complete controls and text without truncating JSON.');
