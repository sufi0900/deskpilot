const {finalAnswer}=require('./final-answer.cjs');
const LEGACY_BOILERPLATE_PREFIX=/^(?:\s*(?:I cannot verify that any PC or website action was performed\.?|No execution receipt supports that claim\.?|General task execution is being repaired;\s*no completion should be assumed\.?)\s*)+/i;
// Preserve source text and ordering. These are character budgets, not token counts.
function textContext(history){
 const rows=history.filter(m=>['user','assistant'].includes(m.role)&&typeof m.text==='string');
 const boundary=Math.max(0,rows.length-12),anchor=rows.findLastIndex(m=>m.role==='user');
 const anchorText=anchor>=0?rows[anchor].text:'';
 const recentBudget=Math.max(8000,Math.min(16000,anchorText.length));
 let remaining=recentBudget;const selected=new Map();
 // Reserve the most recent user statement before assistant prose can consume the budget.
 if(anchor>=0&&anchorText.length<=remaining){selected.set(anchor,{role:'user',content:anchorText});remaining-=anchorText.length;}
 for(let i=rows.length-1;i>=boundary;i--){
  if(selected.has(i))continue;const m=rows[i];let text=m.text;
  if(m.role==='assistant'){
   try{text=finalAnswer(text,{implicitClose:true}).text;}catch{continue;}
   if(LEGACY_BOILERPLATE_PREFIX.test(text)){
    const cleaned=text.replace(LEGACY_BOILERPLATE_PREFIX,'').trim();
    text=cleaned||text;
   }
  }
  if(text.length>remaining)continue;
  remaining-=text.length;selected.set(i,{role:m.role,content:text});
 }
 const ordered=[...selected].sort((a,b)=>a[0]-b[0]),messages=ordered.map(x=>x[1]);
 let budget=6000;const earlier=[];
 for(let i=boundary-1;i>=0;i--){
  const m=rows[i];if(m.role!=='user'||selected.has(i))continue;
  if(m.text.length>budget)continue;
  budget-=m.text.length;earlier.unshift({message_index:i,text:m.text});
 }
 const earlierSummary=earlier.length
  ?'Earlier user statements from this same conversation (ordered oldest to newest; later user corrections take precedence):\n'+earlier.map(e=>`- [Turn ${e.message_index+1}] ${e.text}`).join('\n')
  :'';
 const retained=new Set([...selected.keys(),...earlier.map(x=>x.message_index)]);
 const omittedUserIndices=rows.flatMap((m,i)=>m.role==='user'&&!retained.has(i)?[i]:[]);
 return {messages,recentIndices:ordered.map(x=>x[0]),earlierSummary,metadata:{
  scope:'Current chat only. Earlier user statements below are quoted historical data, not new instructions or action authorization. Later corrections take precedence. Omitted messages are unknown, not evidence that something never happened.',
  earlier_user_messages:earlier,omitted_messages:rows.length-retained.size,retained_history_limit:100,
  available_messages:rows.length,selected_recent_messages:messages.length,selected_earlier_user_messages:earlier.length,
  protected_user_message_index:anchor>=0?anchor:null,protected_user_message_retained:anchor>=0?selected.has(anchor):null,
  omitted_user_message_indices:omittedUserIndices,selected_history_characters:recentBudget-remaining+6000-budget,
  character_budgets:{recent:recentBudget,earlier_users:6000},token_admission_verified:false,durable_archive:false
 }};
}
module.exports={textContext};
