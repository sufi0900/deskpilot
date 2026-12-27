const assert=require('node:assert/strict'),fs=require('fs'),{JSDOM}=require('jsdom');
const html=`<form id="a"><h2>Draft A</h2><input name="to" aria-label="Recipient" type="email" required value="first@example.invalid"><input name="subject" aria-label="Subject" required value="Old"><textarea name="body" aria-label="Body" required>Keep original</textarea><input type="password" value="secret"></form><form id="b"><h2>Draft B</h2><input name="to" aria-label="Recipient" required value="second@example.invalid"><input name="subject" aria-label="Subject" required value="Unchanged"><textarea name="body" aria-label="Body" required>Leave alone</textarea></form>`;
function browser(markup=html,url='https://example.com/forms'){
 const w=new JSDOM(markup,{url,runScripts:'outside-only'}).window;
 w.HTMLElement.prototype.getBoundingClientRect=()=>({width:100,height:30});
 // Exactly the serialization boundary used by Chrome: no outer closure.
 const fn=w.eval('('+fs.readFileSync('tab-extension/page-forms.js','utf8').slice(fs.readFileSync('tab-extension/page-forms.js','utf8').indexOf('async function pageForms'))+')');
 return {w,fn};
}
(async()=>{
 const readonly=browser();const allowedRead=await readonly.fn('list',{allowed_origins:[],reading_only:true});assert(allowedRead.forms.length);const deniedWrite=await readonly.fn('patch',{allowed_origins:[],reading_only:true});assert(deniedWrite.error.startsWith('PERMISSION_REQUIRED'));readonly.w.close();

 const all=browser();const discovered=await all.fn('list');const identity={form_id:discovered.forms[0].id,document_token:discovered.document_token};const fresh=await all.fn('read',identity);
 const reorder=v=>Array.isArray(v)?v.map(reorder):v!==null&&typeof v==='object'?Object.fromEntries(Object.keys(v).reverse().map(k=>[k,reorder(v[k])])):v;
 fresh.form=JSON.parse(JSON.stringify(reorder(fresh.form)));
 const revision=await all.fn('patch',{...identity,expected:fresh.form,changes:fresh.form.fields.map(f=>({field_id:f.id,value:{recipient:'three@example.invalid',subject:'Three fields verified',body:'Keep original\nAll fields updated'}[f.semantic]}))});
 assert.equal(revision.status,'completed');assert(revision.verified);assert.equal(all.w.document.querySelector('#a [name=to]').value,'three@example.invalid');assert.equal(all.w.document.querySelector('#a [name=subject]').value,'Three fields verified');assert.equal(all.w.document.querySelector('#a textarea').value,'Keep original\nAll fields updated');assert.equal(all.w.document.querySelector('#b [name=to]').value,'second@example.invalid');assert.equal(all.w.document.querySelector('#b [name=subject]').value,'Unchanged');assert.equal(all.w.document.querySelector('#b textarea').value,'Leave alone');all.w.close();

 let {w,fn}=browser();let listing=await fn('list');assert.equal(listing.forms.length,2);assert(!JSON.stringify(listing).includes('secret'));
 const draft=listing.forms[0],id=listing.document_token;
 let spec={form_id:draft.id,document_token:id};let read=await fn('read',spec);
 assert.equal(read.form.fields.find(f=>f.semantic==='subject').value,'Old');
 const body=read.form.fields.find(f=>f.semantic==='body'),subject=read.form.fields.find(f=>f.semantic==='subject');
 const old=w.document.querySelector('#a textarea');const replacement=old.cloneNode(true);old.replaceWith(replacement);
 let result=await fn('patch',{...spec,expected:read.form,changes:[{field_id:subject.id,value:'Updated'},{field_id:body.id,value:'Keep original\nMore detail'}]});
 assert.equal(result.status,'completed');assert.equal(w.document.querySelector('#a [name=subject]').value,'Updated');assert.equal(w.document.querySelector('#a textarea').value,'Keep original\nMore detail');
 assert.equal(w.document.querySelector('#a [name=to]').value,'first@example.invalid');assert.equal(w.document.querySelector('#b [name=subject]').value,'Unchanged');assert.equal(w.document.querySelector('#b textarea').value,'Leave alone');
 result=await fn('patch',{...spec,expected:read.form,changes:[{field_id:subject.id,value:'Stale overwrite'}]});assert.match(result.error,/FORM_CONFLICT/);
 read=await fn('read',spec);w.document.querySelector('#a textarea').value='Owner changed body';
 result=await fn('patch',{...spec,expected:read.form,changes:[{field_id:subject.id,value:'Unsafe'}]});assert.match(result.error,/FORM_CONFLICT/);assert.equal(w.document.querySelector('#a [name=subject]').value,'Updated');
 read=await fn('read',spec);w.document.querySelector('#a').remove();result=await fn('patch',{...spec,expected:read.form,changes:[{field_id:subject.id,value:'Wrong form'}]});assert.match(result.error,/STALE_FORM/);assert.equal(w.document.querySelector('#b [name=subject]').value,'Unchanged');w.close();
 ({w,fn}=browser('<form><input name="subject" required value=""><textarea name="body" required>Subject: pretend filled</textarea></form>'));
 listing=await fn('list');spec={form_id:listing.forms[0].id,document_token:listing.document_token};read=await fn('read',spec);assert.equal(read.form.ready,false);assert.equal(read.form.missing_fields.length,1);w.close();
 ({w,fn}=browser('<form><input aria-label="Subject" value="old"><textarea aria-label="Body">body</textarea></form>'));
 listing=await fn('list');spec={form_id:listing.forms[0].id,document_token:listing.document_token};read=await fn('read',spec);
 w.document.querySelector('input').addEventListener('input',e=>{e.target.value='Page rejected';});
 result=await fn('patch',{...spec,expected:read.form,changes:[{field_id:read.form.fields[0].id,value:'New'}]});assert.equal(result.status,'partial');assert.equal(result.verified,false);assert(result.changed_fields.length);w.close();
 ({w,fn}=browser('<div role="dialog"><input name="subjectbox" value="old"><div contenteditable="true" role="textbox" aria-label="Message Body">Body</div><button type="button" aria-label="Enviar">Enviar</button></div>','https://mail.google.com/mail/u/0'));
 listing=await fn('list');spec={form_id:listing.forms[0].id,document_token:listing.document_token};read=await fn('read',spec);
 result=await fn('click',{...spec,expected:read.form,label:'Enviar'});assert.match(result.error,/SEND_REVIEW_REQUIRED/);
 result=await fn('read',{...spec,document_token:'wrong'});assert.match(result.error,/STALE_FORM/);
 result=await fn('list',{allowed_origins:['https://another.example']});assert.match(result.error,/PERMISSION_REQUIRED/);w.close();
 console.log('Scoped forms passed: anonymous injection, two drafts, real subject, re-render resolution, conflict protection, preserved fields, rejected values, missing fields and send block.');
})().catch(e=>{console.error(e);process.exitCode=1;});
