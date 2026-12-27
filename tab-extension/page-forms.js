// Self-contained isolated-world adapter; Chrome serializes this entire function.
async function pageForms(kind,spec={}) {
 const changed=[];let conflict=null;
 try {
  if(!document.body)throw Error('PAGE_LOADING: The document body is not ready.');
  const host=location.hostname, gmail=host==='mail.google.com';
  if(!(spec.reading_only&&['list','read'].includes(kind))&&spec.allowed_origins&&!spec.allowed_origins.includes(location.origin))throw Error('PERMISSION_REQUIRED: Interaction is not enabled for this frame origin.');
  if(/(^|\.)supabase\.com$/.test(host))throw Error('PERMISSION_REQUIRED: Use the reviewed SQL adapter.');
  const url=location.href, key='__pcVoiceFormsP2';
  let state=globalThis[key];
  if(!state)state=globalThis[key]={url,document_token:crypto.randomUUID(),roots:new WeakMap(),forms:new Map()};
  const visible=n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';};
  const canonical=v=>String(v??'').replace(/\r\n/g,'\n').replace(/\u00a0/g,' ');
  const rich=n=>n.isContentEditable||n.matches('[contenteditable=true],[contenteditable=""],[contenteditable=plaintext-only]');
  const safe=n=>!n.closest('[data-private]')&&!n.matches('[type=password],[type=hidden],[autocomplete=current-password],[autocomplete=new-password]');
  const label=n=>(n.getAttribute('aria-label')||n.labels?.[0]?.textContent||n.getAttribute('placeholder')||n.getAttribute('name')||n.getAttribute('title')||n.id||(n.matches('button,[role=button],a[href]')?n.textContent:'')||'Unlabelled editor').trim().slice(0,180);
  const semantic=n=>{
   const name=(n.getAttribute('name')||'').toLowerCase(),l=label(n).toLowerCase();
   if(name==='subjectbox'||name==='subject'||/\bsubject\b/.test(l))return 'subject';
   if(name==='to'||/^(to|recipient|recipients|to recipients)$/.test(l))return 'recipient';
   if(name==='body'||/^(body|message body|message)$/.test(l))return 'body';
   return '';
  };
  const value=n=>{
   if(n.type==='file')return [...(n.files||[])].map(f=>({name:f.name,size:f.size,type:f.type}));
   if(n.matches('[type=checkbox],[type=radio]'))return !!n.checked;
   return canonical(rich(n)?n.innerText??n.textContent:n.value??'');
  };
  let rawRoots=[...document.querySelectorAll('form,[role=dialog]')].filter(visible);
  // Gmail nests the recipient form inside the compose dialog; the innermost
  // HTML form is not the owner of Subject and Body. Discover the smallest
  // common compose container instead of treating its recipient form as a draft.
  if(gmail){
   const compose=[];
   for(const subject of [...document.querySelectorAll('input[name=subjectbox]')].filter(visible)){
    let root=subject.closest('[role=dialog],.M9')||subject.parentElement;
    while(root&&root!==document.body){
     if(root.querySelectorAll('input[name=subjectbox]').length===1&&[...root.querySelectorAll('[contenteditable=true],[contenteditable=plaintext-only],[role=textbox]')].some(n=>visible(n)&&semantic(n)==='body')){compose.push(root);break;}
     root=root.parentElement;
    }
   }
   rawRoots=[...new Set(compose)];
  }
  // Innermost form/dialog owns its controls; overlapping ancestors aren't targets.
  let roots=rawRoots.filter(r=>r.querySelector('input,textarea,[contenteditable],[role=textbox]'));
  roots=roots.filter(r=>!roots.some(other=>other!==r&&r.contains(other)));
  if(!roots.length&&!gmail&&document.querySelector('input,textarea,[contenteditable],[role=textbox]'))roots=[document.body];
  if(roots.length>12)throw Error('FORM_LIMIT: More than twelve forms are visible; narrow the page first.');
  function describe(root) {
   let id=state.roots.get(root);
   if(!id){id=crypto.randomUUID();state.roots.set(root,id);state.forms.set(id,{root,keys:new Map()});}
   const entry=state.forms.get(id),counts=new Map();
   const nodes=[...root.querySelectorAll('input,textarea,select,[contenteditable=true],[contenteditable=""],[contenteditable=plaintext-only],[role=textbox]')].filter(n=>safe(n)&&(visible(n)||n.type==='file'));
   const unique=nodes.filter(n=>!nodes.some(parent=>parent!==n&&parent.contains(n)));
   if(unique.length>40)throw Error('FORM_LIMIT: More than forty fields; this adapter will not truncate editable state.');
   const fields=unique.map(n=>{
    const signature=JSON.stringify([n.tagName,n.type||'',n.getAttribute('role')||'',n.getAttribute('name')||'',label(n),semantic(n)]);
    const ordinal=counts.get(signature)||0;counts.set(signature,ordinal+1);
    const identity=signature+'#'+ordinal;
    if(!entry.keys.has(identity))entry.keys.set(identity,crypto.randomUUID());
    const content=value(n);
    if(typeof content==='string'&&content.length>32000)throw Error('FORM_LIMIT: An editor exceeds the 32000-character read limit.');
    return {id:entry.keys.get(identity),label:label(n),semantic:semantic(n),signature,ordinal,value:content,type:n.type||'richtext',editable:!n.disabled&&!n.readOnly&&!n.matches('select,[type=checkbox],[type=radio],[type=file]'),required:!!n.required||(gmail&&['recipient','subject','body'].includes(semantic(n))),node:n};
   });
   const recipient_chips=gmail?[...root.querySelectorAll('[email],[data-hovercard-id]')].map(n=>n.getAttribute('email')||n.getAttribute('data-hovercard-id')).filter(x=>/^[^\s@]+@[^\s@]+$/.test(x||'')):[];
   const attachments=gmail?[...root.querySelectorAll('[download_url],.aQH .aV3')].map(n=>(n.getAttribute('download_url')?.split(':').slice(1,-1).join(':')||n.textContent||'').trim()).filter(Boolean):[];
   const uploading=!!root.querySelector('[role=progressbar],[aria-label^="Uploading"],.aQH .aZb');
   const title=(root.getAttribute('aria-label')||root.querySelector('legend,h1,h2,h3,[role=heading]')?.textContent||root.id||'Visible form').trim().slice(0,180);
   const publicFields=fields.map(({node,...f})=>f);
   const missing=publicFields.filter(f=>f.required&&!String(f.value??'').trim()&&!(f.semantic==='recipient'&&recipient_chips.length)).map(f=>f.id);
   if(gmail)for(const semantic of ['recipient','subject','body'])if(!fields.some(f=>f.semantic===semantic)&&!(semantic==='recipient'&&recipient_chips.length))missing.push('missing:'+semantic);
   const has_unsaved_values=fields.some(f=>f.editable&&(gmail?!!String(f.value??'').trim():rich(f.node)?!!String(f.value??'').trim():canonical(f.node.value)!==canonical(f.node.defaultValue)));
   return {id,title,has_unsaved_values,fields:publicFields,recipient_chips,attachments,uploading,missing_fields:missing,ready:!missing.length&&!uploading,root,nodes:fields,account_hint:gmail?location.pathname.match(/\/mail\/u\/([^/]+)/)?.[1]||null:null};
  }
  const publicForm=f=>{const {root,nodes,...out}=f;return out;};
  const identity={document_token:state.document_token,url,adapter_version:'0.31.0',remote_saved:false,note:'Actual permitted form values. Retained in the DOM is distinct from server saved or sent.'};
  for(const [id,entry] of state.forms)if(!entry.root.isConnected){state.forms.delete(id);state.roots.delete(entry.root);}
  const forms=roots.map(describe);
  if(kind==='create'){
   if(spec.document_token!==state.document_token)throw Error('STALE_FORM: Document changed before creation.');
   const matches=[...document.querySelectorAll('button,[role=button],a[href]')].filter(n=>visible(n)&&label(n)===spec.label&&!n.disabled&&n.getAttribute('aria-disabled')!=='true');
   if(matches.length!==1)throw Error('INVALID_TARGET: Creation control is missing or ambiguous.');
   const n=matches[0],description=[label(n),n.title,n.getAttribute('data-tooltip')].join(' ');
   if(n.type==='submit'||/\b(send|submit|publish|delete|discard|pay|purchase)\b/i.test(description))throw Error('SEND_REVIEW_REQUIRED: This route only creates an ordinary compose/dialog.');
   if(gmail&&!/^compose$/i.test(spec.label))throw Error('INVALID_TARGET: Use the observed Gmail Compose control.');
   n.click();return {...identity,dispatched:true,note:'Creation clicked once; compare fresh form identities before declaring success or retrying.'};
  }
  if(kind==='list')return {...identity,creation_controls:[...document.querySelectorAll('button,[role=button],a[href]')].filter(n=>visible(n)&&!n.disabled&&n.getAttribute('aria-disabled')!=='true'&&(gmail?/^compose$/i.test(label(n)):/\b(new|create|compose|add)\b/i.test(label(n)))&&!/\b(send|submit|publish|delete|discard|pay|purchase)\b/i.test([label(n),n.title,n.getAttribute('data-tooltip')].join(' '))).map(n=>({label:label(n)})).slice(0,20),forms:forms.map(f=>({id:f.id,title:f.title,has_unsaved_values:f.has_unsaved_values,account_hint:f.account_hint,ready:f.ready,missing_fields:f.missing_fields,field_count:f.fields.length,fields:f.fields.slice(0,12).map(({value,signature,ordinal,...field})=>({...field,has_value:!!String(value??'').trim(),preview:typeof value==='string'?value.slice(0,180):value})),recipient_chips:f.recipient_chips.slice(0,20),attachments:f.attachments.slice(0,20)}))};
  if(spec.document_token!==state.document_token)throw Error('STALE_FORM: The document changed. Inspect forms again.');
  const form=forms.find(f=>f.id===spec.form_id);
  if(!form)throw Error('STALE_FORM: The exact compose/form no longer exists. Do not substitute another draft.');
  if(kind==='read')return {...identity,form:publicForm(form)};
  if(kind==='close'){
   const matches=[...form.root.querySelectorAll('button,[role=button]')].filter(n=>visible(n)&&/^(save\s*(?:&|and)\s*close|close)$/i.test(label(n))&&!n.disabled);
   if(matches.length!==1)throw Error('INVALID_TARGET: A unique non-discard close control is required.');
   if(!gmail&&form.fields.some(f=>f.editable&&String(f.value??'').trim()))throw Error('UNSAVED_FORM: Populated generic forms must be reviewed before closing.');
   matches[0].click();return {...identity,dispatched:true,note:'Close clicked once; verify the exact form disappeared. Remote save is not established.'};
  }
  if(!['patch','upload','click'].includes(kind))throw Error('INVALID_ARGUMENTS: Unknown scoped form operation.');
  // JSON transport may reorder object keys. Preserve array order and every
  // identity/value property, but compare object members structurally.
  const normalized=value=>Array.isArray(value)?value.map(normalized):value!==null&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalized(value[key])])):value;
  const same=(a,b)=>JSON.stringify(normalized(a))===JSON.stringify(normalized(b));
  const fieldState=fields=>fields.map(f=>({id:f.id,type:f.type,semantic:f.semantic,editable:f.editable,value:f.value})).sort((a,b)=>a.id.localeCompare(b.id));
  const equalFields=(a,b)=>a.length===b.length&&new Set(a.map(f=>f.id)).size===a.length&&same(fieldState(a),fieldState(b));
  const expected=spec.expected;
  if(!expected||expected.id!==form.id||(expected.account_hint??null)!==(form.account_hint??null)||!equalFields(expected.fields||[],form.fields)||!same(expected.recipient_chips,form.recipient_chips)||!same(expected.attachments,form.attachments)){
   const expectedById=new Map((expected?.fields||[]).map(f=>[f.id,f]));
   const ids=form.fields.filter(f=>!expectedById.has(f.id)||!same(fieldState([f]),fieldState([expectedById.get(f.id)]))).map(f=>f.id);
   conflict={phase:'preflight',kind:!expected||expected.id!==form.id?'form_identity':(expected.account_hint??null)!==(form.account_hint??null)?'account':!same(expected.recipient_chips,form.recipient_chips)?'recipient_chips':!same(expected.attachments,form.attachments)?'attachments':'field_state',field_ids:ids,expected_count:expected?.fields?.length||0,actual_count:form.fields.length,expected_account_present:expected?.account_hint!=null,actual_account_present:form.account_hint!=null};
   throw Error('FORM_CONFLICT: '+conflict.kind+' differs before writing. No fields changed; inspect the exact form.');
  }
  if(kind==='click'){
   const matches=[...form.root.querySelectorAll('button,[role=button],a[href]')].filter(n=>visible(n)&&label(n)===spec.label&&!n.disabled&&n.getAttribute('aria-disabled')!=='true');
   if(matches.length!==1)throw Error('INVALID_TARGET: Scoped button is missing or ambiguous.');
   const n=matches[0],description=[label(n),n.textContent,n.title,n.getAttribute('data-tooltip')].join(' ');
   if(gmail||n.type==='submit'||/\b(send|submit|publish|delete|discard)\b/i.test(description))throw Error('SEND_REVIEW_REQUIRED: Consequential form submission is not enabled by this editing route.');
   n.click();return {...identity,dispatched:true,form_id:form.id,note:'Scoped button dispatched; inspect the result before reporting completion.'};
  }
  if(kind==='upload'){
   const row=form.nodes.find(f=>f.id===spec.field_id&&f.type==='file');
   if(!row)throw Error('INVALID_TARGET: Use a file-input identity from this exact form.');
   if(form.uploading)throw Error('UPLOAD_PENDING: Existing upload is still running.');
   const bytes=Uint8Array.from(atob(spec.base64),c=>c.charCodeAt(0));
   if(bytes.length>524288)throw Error('UPLOAD_LIMIT: Personal-tab artifact upload limit is 512 KiB.');
   const file=new File([bytes],spec.filename,{type:spec.mime||'application/octet-stream'}),transfer=new DataTransfer();transfer.items.add(file);
   row.node.files=transfer.files;row.node.dispatchEvent(new Event('change',{bubbles:true}));
   await new Promise(resolve=>setTimeout(resolve,350));
   const after=describe(form.root),retained=after.fields.find(f=>f.id===row.id)?.value;
   const ui_confirmed=gmail&&after.attachments.includes(spec.filename)&&!after.uploading;
   return {...identity,form:publicForm(after),status:ui_confirmed?'completed':'dispatched',attachment:{name:spec.filename,bytes:bytes.length,input_retained:Array.isArray(retained)&&retained.some(f=>f.name===spec.filename&&f.size===bytes.length),ui_confirmed},note:ui_confirmed?'Attachment filename visible and no upload progress remains; message remains unsent.':'Upload dispatched; remote acceptance is not verified. Inspect this form before continuing.'};
  }
  if(!Array.isArray(spec.changes)||!spec.changes.length||spec.changes.length>12)throw Error('INVALID_ARGUMENTS: Patch requires one to twelve exact fields.');
  if(gmail&&form.recipient_chips.length&&spec.changes.some(c=>form.fields.find(f=>f.id===c.field_id)?.semantic==='recipient'))throw Error('RECIPIENT_CHIPS_REQUIRE_REVIEW: This compose has committed recipient chips; input replacement cannot remove them safely. No fields changed.');
  const used=new Set(),writes=spec.changes.map(change=>{
   const f=form.nodes.find(f=>f.id===change.field_id);
   if(!f||!f.editable||used.has(f.id)||typeof change.value!=='string'||change.value.length>16000)throw Error('INVALID_ARGUMENTS: Unknown, repeated, readonly or oversized field.');
   used.add(f.id);return {id:f.id,value:canonical(change.value),before:f.value};
  });
  const wanted=JSON.parse(JSON.stringify(publicForm(form)));
  for(const write of writes)wanted.fields.find(f=>f.id===write.id).value=write.value;
  for(const write of writes){
   // Re-resolve within the same root immediately before every write, including re-renders.
   if(!form.root.isConnected)throw Error('STALE_FORM: Form disappeared during editing. Inspect before retrying.');
   const current=describe(form.root),f=current.nodes.find(f=>f.id===write.id);
   if(!f||!f.editable||f.value!==write.before){conflict={phase:'during_write',kind:'field_state',field_ids:[write.id]};throw Error('FORM_CONFLICT: A field changed during editing. No blind retry.');}
   f.node.focus();
   if(!f.node.isConnected||!form.root.contains(f.node)||value(f.node)!==write.before){conflict={phase:'after_focus',kind:'field_state',field_ids:[write.id]};throw Error('FORM_CONFLICT: The field changed on focus; no overwrite attempted.');}
   if(f.node.matches('input,textarea')){
    const prototype=f.node.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype,'value').set.call(f.node,write.value);
   }else{
    const selection=getSelection(),range=document.createRange();range.selectNodeContents(f.node);selection.removeAllRanges();selection.addRange(range);
    if(!document.execCommand?.('insertText',false,write.value))f.node.textContent=write.value;
   }
   f.node.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:write.value}));f.node.dispatchEvent(new Event('change',{bubbles:true}));f.node.blur();changed.push(write.id);
   await new Promise(resolve=>setTimeout(resolve,80));
  }
  let after;
  for(let attempt=0;attempt<3;attempt++){
   await new Promise(resolve=>setTimeout(resolve,150));
   if(!form.root.isConnected)throw Error('STALE_FORM: Form disappeared after editing. Outcome requires reconciliation.');
   after=describe(form.root);
   const actual=publicForm(after);
   if(equalFields(actual.fields,wanted.fields)&&same(actual.recipient_chips,wanted.recipient_chips)&&same(actual.attachments,wanted.attachments)){
    return {...identity,verified:true,status:'completed',form:actual,changed_fields:changed,verification:'All fields re-read after update; unrelated fields and attachments preserved.',ready:actual.ready};
   }
  }
  return {...identity,status:'partial',verified:false,error:'FORM_VERIFICATION_FAILED: The page did not retain all expected values or changed another field.',form:publicForm(after),changed_fields:changed,reconciliation_required:true};
 }catch(error){return {status:changed.length?'partial':'failed',verified:false,error:String(error.message||error).slice(0,500),changed_fields:changed,conflict,reconciliation_required:!!changed.length};}
}
