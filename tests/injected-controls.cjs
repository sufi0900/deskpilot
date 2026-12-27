const assert=require('node:assert/strict'),fs=require('fs'),{JSDOM}=require('jsdom');
const w=new JSDOM('<div contenteditable="true" role="textbox" aria-label="Body">Old draft</div><input aria-label="Subject" value="Preserved"><button aria-label="Save">Save</button>',{url:'https://example.com/editor',runScripts:'outside-only'}).window;
w.HTMLElement.prototype.getBoundingClientRect=()=>({width:50,height:25});
// Simulate Chrome copying the function body into an anonymous injection wrapper.
const source=fs.readFileSync('tab-extension/page-controls.js','utf8');const fn=w.eval('('+source.slice(source.indexOf('function pageControls'),source.indexOf('function pageText')).replace('function pageControls(','function (')+')');
assert.equal(fn('draft','',JSON.stringify({label:'Body'})).draft,'Old draft');
let result=fn('compose','',JSON.stringify({label:'Body',expected:'Old draft',text:'Improved draft'}));assert(result.verified);assert.equal(w.document.querySelector('div').textContent,'Improved draft');assert.equal(w.document.querySelector('input').value,'Preserved');
result=fn('compose','',JSON.stringify({label:'Body',expected:'Old draft',text:'Overwrite'}));assert(result.error.includes('EDITOR_CONFLICT'));assert.equal(w.document.querySelector('div').textContent,'Improved draft');
let clicks=0;w.document.querySelector('button').onclick=()=>clicks++;assert(fn('act','',JSON.stringify({label:'Save'})).dispatched);assert.equal(clicks,1);assert(fn('act','',JSON.stringify({label:'Missing'})).error.includes('INVALID_TARGET'));
assert(fn('compose','',JSON.stringify({label:'Body',expected:'Improved draft',text:''})).verified);assert.equal(w.document.querySelector('div').textContent,'');console.log('Anonymous injected function: rich editor read/replace/clear, preserved subject, conflict and explicit click errors passed.');
