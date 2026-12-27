// Select complete source messages; never summarize, rewrite facts or grant authority.
const {family}=require('../archive-ranking.cjs');
const NOTICE='\n\nSome source history was omitted from this request to fit the application budget. Omitted history is unknown, not proof the user never said something. Use available evidence and ask for clarification when needed. Source records are preserved.';
const STOP=new Set('a an the is are was were be been i me my you your we our it its this that these those do does did can could would should have has had what which when where how why about and or of for to in on at with from please tell remember earlier before said now'.split(' '));
function words(text){return new Set((String(text).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_-]+/gu)||[]).filter(w=>w.length>2&&!STOP.has(w)).map(family));}
function repack(assembled,dropped){
 const recent=assembled.messages.flatMap((message,i)=>dropped.has(assembled.recentIndices[i])?[]:[{message,index:assembled.recentIndices[i]}]);
 const earlier=assembled.metadata.earlier_user_messages.filter(row=>!dropped.has(row.message_index));
 const omittedUsers=new Set(assembled.metadata.omitted_user_message_indices||[]);
 for(const i of dropped)if(assembled.recentIndices.some((id,n)=>id===i&&assembled.messages[n].role==='user')||assembled.metadata.earlier_user_messages.some(r=>r.message_index===i))omittedUsers.add(i);
 return {...assembled,messages:recent.map(r=>r.message),recentIndices:recent.map(r=>r.index),earlierSummary:earlier.length?'Earlier user statements from this same conversation (ordered oldest to newest; later user corrections take precedence):\n'+earlier.map(e=>`- [Turn ${e.message_index+1}] ${e.text}`).join('\n'):'',metadata:{...assembled.metadata,earlier_user_messages:earlier,omitted_messages:assembled.metadata.available_messages-recent.length-earlier.length,selected_recent_messages:recent.length,selected_earlier_user_messages:earlier.length,omitted_user_message_indices:[...omittedUsers].sort((a,b)=>a-b),selected_history_characters:recent.reduce((n,r)=>n+r.message.content.length,0)+earlier.reduce((n,r)=>n+r.text.length,0)}};
}
async function fitContext({assembled,text,compose,assess,signal}){
 signal?.throwIfAborted();let messages=compose(assembled,''),budget=assess(messages);
 const base={applied:false,removed_assistant_messages:0,removed_user_messages:0,removed_message_indices:[],protected_message_indices:[],history_rewritten:false,current_input_changed:false};
 if(budget.decision!=='blocked'||!assembled?.metadata||!Array.isArray(assembled.recentIndices)||assembled.recentIndices.length!==assembled.messages.length)return {assembled,messages,budget,selection:base};
 if(!Array.isArray(assembled.metadata.earlier_user_messages))return {assembled,messages,budget,selection:base};
 const ids=[...assembled.recentIndices,...assembled.metadata.earlier_user_messages.map(r=>r.message_index)],available=assembled.metadata.available_messages;
 if(!Number.isSafeInteger(available)||available>100||ids.some(id=>!Number.isSafeInteger(id)||id<0||id>=available)||new Set(ids).size!==ids.length)return {assembled,messages,budget,selection:base};
 const rows=[...assembled.messages.map((m,n)=>({id:assembled.recentIndices[n],role:m.role,text:m.content})),...assembled.metadata.earlier_user_messages.map(r=>({id:r.message_index,role:'user',text:r.text}))].sort((a,b)=>a.id-b.id);
 const query=words(text),referential=(query.size<=6&&/\b(it|that|this|those|them|there|same|sure|really|why|how|again|continue)\b/i.test(text))||/\b(previous|earlier|you said)\b/i.test(text),lastAssistant=referential?rows.filter(r=>r.role==='assistant').at(-1)?.id:null;
 const userRows=rows.filter(r=>r.role==='user');
 const lastUserRow=userRows.at(-1);
 const lastUser=lastUserRow?.id;
 const lastSubstantiveUser=(lastUserRow&&lastUserRow.text.trim().split(/\s+/).length<=4)?[...userRows].reverse().find(r=>r.text.trim().split(/\s+/).length>=5)?.id:lastUser;
 // Protect latest prior user turn, referential assistant turn, query-matching user turns, and explicit corrections/constraints/Windows paths, without permanently pinning unrelated old URLs.
 const isProtectedUser=r=>r.role==='user'&&(r.id===lastUser||r.id===lastSubstantiveUser||[...words(r.text)].some(w=>query.has(w))||/\b(correction|actually|instead|never|without|do not|don't|must not|cannot|only)\b|[A-Za-z]:\\/i.test(r.text));
 const protectedRows=new Set(rows.filter(r=>r.id===lastAssistant||isProtectedUser(r)).map(r=>r.id));
 const priority=r=>(r.role==='user'?2:0)+([...words(r.text)].filter(w=>query.has(w)).length*5)+(/\b(correction|actually|instead|never|without|only)\b/i.test(r.text)?3:0);
 const candidates=rows.filter(r=>!protectedRows.has(r.id)).sort((a,b)=>priority(a)-priority(b)||a.id-b.id);
 const dropped=new Set(),selection={...base,protected_message_indices:[...protectedRows].sort((a,b)=>a-b)};let selected=assembled;
 for(const row of candidates){
  signal?.throwIfAborted();dropped.add(row.id);selection.applied=true;selection[row.role==='assistant'?'removed_assistant_messages':'removed_user_messages']++;
  selected=repack(assembled,dropped);messages=compose(selected,NOTICE);budget=assess(messages);
  if(budget.decision!=='blocked')break;
  if(dropped.size%16===0)await new Promise(resolve=>setImmediate(resolve));
 }
 // Second-pass relief for real model windows (>4096 bytes) if many older turns shared a common word: keep lastUser, lastAssistant, and explicit constraints/corrections, and shed older lexical matches.
 if(budget.decision==='blocked'&&(budget.max_input_bytes===undefined||budget.max_input_bytes>=4096)){
  const hardProtected=new Set(rows.filter(r=>r.id===lastAssistant||r.id===lastUser||(r.role==='user'&&/\b(correction|actually|instead|never|without|do not|don't|must not)\b|[A-Za-z]:\\/i.test(r.text))).map(r=>r.id));
  const softProtected=rows.filter(r=>protectedRows.has(r.id)&&!hardProtected.has(r.id)).sort((a,b)=>a.id-b.id);
  for(const row of softProtected){
   signal?.throwIfAborted();dropped.add(row.id);protectedRows.delete(row.id);selection.applied=true;selection[row.role==='assistant'?'removed_assistant_messages':'removed_user_messages']++;
   selected=repack(assembled,dropped);messages=compose(selected,NOTICE);budget=assess(messages);
   if(budget.decision!=='blocked')break;
  }
  selection.protected_message_indices=[...protectedRows].sort((a,b)=>a-b);
 }
 selection.removed_message_indices=[...dropped].sort((a,b)=>a-b);
 signal?.throwIfAborted();return {assembled:selected,messages,budget:{...budget,input_changed:selection.applied,current_input_changed:false,history_selection_changed:selection.applied},selection};
}
module.exports={fitContext,repack,NOTICE};
