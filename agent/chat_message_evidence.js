({text, occurrence=0, messageId=''}) => {
 const normalize=value=>String(value||'').replace(/\s+/g,' ').trim();
 const visible=node=>!node.closest('form,nav,aside,[hidden],[aria-hidden="true"],[contenteditable="true"],[contenteditable="plaintext-only"]')&&node.getClientRects().length>0;
 const turnSelector='[data-turn],[data-message-author-role],[data-testid^="conversation-turn-"],article,[role="article"],[data-testid="user-message"],[data-testid="assistant-message"],.user-message-bubble-color';
 const roleFor=node=>{
  const explicit=node.getAttribute('data-message-author-role')||node.getAttribute('data-turn');
  if(['user','assistant'].includes(explicit))return explicit;
  if(node.matches('.user-message-bubble-color,[data-testid="user-message"]'))return 'user';
  if(node.matches('[data-testid="assistant-message"]'))return 'assistant';
  const label=node.getAttribute('aria-label')||node.querySelector('h5.sr-only,h6.sr-only,[role=heading].sr-only')?.textContent;
  const heading=normalize(label).replace(/:$/,'').toLowerCase();
  if(['you','you said','user'].includes(heading))return 'user';
  if(['chatgpt','chatgpt said','assistant'].includes(heading))return 'assistant';
  if(node.matches('[data-testid^="conversation-turn-"]')&&node.querySelector('.markdown')&&!node.querySelector('.user-message-bubble-color'))return 'assistant';
 };
 const region=document.querySelector('main,[role="main"]')||document.body;
 const candidates=[...region.querySelectorAll(turnSelector)].filter(visible).map(node=>({node,role:roleFor(node)})).filter(t=>t.role);
 const content=({node,role})=>{
  const body=node.querySelector(role==='user'?'[data-message-content],.whitespace-pre-wrap':'.markdown,[data-message-content],[data-testid="message-content"]')||node;
  const clone=body.cloneNode(true);
  clone.querySelectorAll('button,[role=button],nav,.sr-only,[hidden],[aria-hidden=true],script,style,svg').forEach(n=>n.remove());
  for(const p of clone.querySelectorAll('p,li,pre,br,div'))p.append('\n');
  return (clone.textContent||'').replace(/[^\S\n]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();
 };
 // Guest layouts can omit author metadata. Accept an unlabelled pair only when
 // the exact outgoing text and an answer with its own response toolbar are siblings.
 const copySelector='button[aria-label="Copy response"],button[aria-label="Copy"],button[data-testid="copy-turn-action-button"]';
 for(const copy of region.querySelectorAll(copySelector)){
  if(!visible(copy)||copy.closest('pre,code'))continue;
  let block=copy.parentElement;
  for(let depth=0;block&&block!==region&&depth<7;depth++,block=block.parentElement){
   const previous=block.previousElementSibling;
   if(!previous||!visible(previous)||previous.matches('form,button,a,[role=button]')||previous.querySelector('form,input,textarea,[contenteditable=true]'))continue;
   if(block.querySelectorAll(copySelector).length!==1||!block.querySelector('.markdown,p,[data-message-content]'))continue;
   const explicitCopy=copy.matches('[aria-label="Copy response"],[data-testid="copy-turn-action-button"]');
   if(!explicitCopy&&!block.querySelector('button[aria-label*="share" i],button[title*="share" i]'))continue;
   if(roleFor(previous)==='assistant'||roleFor(block)==='user'||previous.querySelector('[data-message-author-role="assistant"],[data-turn="assistant"]'))continue;
   if(normalize(content({node:previous,role:'user'}))!==normalize(text))continue;
   for(const [node,role] of [[previous,'user'],[block,'assistant']]){
    if(!candidates.some(t=>t.node.contains(node)||node.contains(t.node)))candidates.push({node,role});
   }
   break;
  }
 }
 candidates.sort((a,b)=>a.node===b.node?0:a.node.compareDocumentPosition(b.node)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
 const turns=candidates.filter(({node},i)=>!candidates[i+1]||!node.contains(candidates[i+1].node));
 const idFor=node=>node.closest('[data-message-id]')?.getAttribute('data-message-id')||node.querySelector('[data-message-id]')?.getAttribute('data-message-id')||'';
 const matches=[];
 for(let i=0;i<turns.length;i++)if(turns[i].role==='user'&&normalize(content(turns[i]))===normalize(text))matches.push(i);
 // The counter distinguishes identical greetings. A persisted message ID also survives
 // loading older messages above the conversation or removing offscreen turns.
 const index=messageId?matches.find(i=>idFor(turns[i].node)===messageId):matches[occurrence-1];
 const result={count:matches.length,matched:index!==undefined,path:location.pathname,document_id:String(performance.timeOrigin)};
 if(index===undefined)return result;
 result.message_id=idFor(turns[index].node);
 const next=turns[index+1];
 if(next?.role!=='assistant')return result;
 const wrapper=next.node.closest('[data-testid^="conversation-turn-"],article,[data-turn="assistant"]')||next.node;
 const isLast=index+1===turns.length-1;
 result.streaming=!!(wrapper.matches('[aria-busy=true],[data-is-streaming=true]')||
  wrapper.querySelector('[aria-busy=true],[data-is-streaming=true],.result-streaming')||
  (isLast&&document.querySelector('[data-testid="stop-button"],button[aria-label="Stop generating"]')));
 result.complete=!result.streaming&&!!wrapper.querySelector('button[data-testid="copy-turn-action-button"],button[aria-label="Copy response"],[data-message-status="complete"]');
 const response=content(next);
 result.reply=response.slice(0,1600);
 result.truncated=response.length>1600;
 return result;
}
