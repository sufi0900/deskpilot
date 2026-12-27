(diagnostics) => {
 const matches=[];
 const seen=new Set();
 const roots=[document];
 // Open shadow roots are used by some editor widgets.
 for(const root of roots){
  for(const node of root.querySelectorAll('*'))if(node.shadowRoot)roots.push(node.shadowRoot);
  for(const node of root.querySelectorAll('textarea,input:not([type]),input[type="text"],[contenteditable],[role="textbox"]')){
   if(seen.has(node)||node.disabled||node.readOnly||node.getAttribute('aria-disabled')==='true'||node.getAttribute('aria-readonly')==='true')continue;
   if(!['TEXTAREA','INPUT'].includes(node.tagName)&&!node.isContentEditable)continue;
   if(node.tagName==='INPUT'&&!['text',''].includes(node.type))continue;
   if(node.closest('nav,aside,[role="search"],[hidden],[inert],[aria-hidden="true"]'))continue;
   const style=getComputedStyle(node);
   if(!node.getClientRects().length||style.visibility==='hidden'||style.display==='none')continue;
   // A nested editable may inherit its outer editor. Bind only the editor itself.
   if(node.parentElement?.isContentEditable)continue;
   const labelIds=(node.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean);
   const label=[...['aria-label','title','placeholder','data-placeholder'].map(k=>node.getAttribute(k)||''),
    ...labelIds.map(id=>root.getElementById?.(id)?.textContent||''),
    node.querySelector('[data-placeholder]')?.getAttribute('data-placeholder')||''].join(' ').trim();
   if(/search chats?|rename|conversation title|email|password|phone number/i.test(label))continue;
   let score=0;
   if(node.id==='prompt-textarea')score=5;
   else if(/\b(?:ask (?:chatgpt|anything)|(?:message|chat with) (?:chatgpt|the assistant)|(?:send|write|type) (?:a |your )?message)\b/i.test(label))score=4;
   else if(node.closest('[data-testid*="composer" i],form[action*="conversation" i]'))score=3;
   else if(node.closest('form')?.querySelector('[data-testid="send-button"],button[aria-label="Send message" i],button[aria-label="Send prompt" i]'))score=2;
   else if(node.closest('form')&&/\bask (?:chatgpt|anything)\b/i.test(node.closest('form').innerText||''))score=1;
   else if(node.closest('main,[role="main"]')&&node.isContentEditable&&node.matches('.ProseMirror,[data-lexical-editor="true"]'))score=1;
   if(score){seen.add(node);matches.push({node,score});}
  }
 }
 matches.sort((a,b)=>b.score-a.score);
 if(diagnostics===true)return {top:matches.filter(m=>m.score===matches[0]?.score).length};
 return matches.length&&matches[0].score!==matches[1]?.score ? matches[0].node : false;
}
