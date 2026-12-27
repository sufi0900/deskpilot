// A frame contains an operation and user-supplied selector, never an application command.
function personalTabFrame(text, history = []) {
  const s = String(text).toLowerCase().trim().replace(/[!?."'’]+$/g, '').replace(/\bmnay\b/g, 'many');
  const ordinal=/^(?:(?:open|select|switch to|go to) )?(?:the )?(first|second|third|last|[1-9][0-9]*(?:st|nd|rd|th)?)(?: one| tab)(?: from the list)?$/.exec(s);
  if(ordinal){
    const previous=[...history].reverse().find(row=>row.role==='assistant');
    const refs=previous?.execution_receipt?.tab_choices;
    if(Array.isArray(refs)&&refs.length){
      const index=({first:1,second:2,third:3,last:refs.length})[ordinal[1]]||parseInt(ordinal[1],10);
      return {operation:'select',query:'',choice:refs[index-1]||{}};
    }
  }
  const compound=/^(.+? tab)(?:,? (?:and|then)(?: then)? )(?:take|grab|capture) (?:a |the )?(?:screenshot|ss)(?: of it)?$/.exec(s);
  if(compound){
    const first=personalTabFrame(compound[1]);
    if(first?.operation==='select')return {...first,operation:'capture'};
  }
  if (/^(?:what (?:is |are )?(?:the )?(?:live )?vision status|is (?:live )?vision (?:on|off|enabled))$/.test(s)) return {operation:'vision'};
  if (/\b(?:notepad|explorer|don't|never|except|instead|not)\b/.test(s)) return null;
  if (/^(?:u|you) can see (?:it )?on my browser\b|^(?:check again|try again|it.s already open)$/.test(s)) {
    for (const item of [...history].reverse()) {
      if (item.role !== 'user') continue;
      const prior = personalTabFrame(item.text || '');
      if (prior && ['presence','count','list'].includes(prior.operation)) return prior;
      if (!/^(?:check again|try again|it.s already open)$/i.test(item.text || '')) break;
    }
    return /on my browser/.test(s) ? {operation:'list',query:''} : null;
  }
  const deliver=/^(.+?)(?:,? and (?:send|show|give)(?: it)? (?:to )?me)$/.exec(s);
  if(deliver){
    const capture=personalTabFrame(deliver[1],history);
    if(capture?.operation==='capture')return capture;
  }
  const namespace = /\b(?:tabs?|browsers?|chrome|edge|brave)\b/.test(s);
  const browser = /\b(?:in|on) (?:my |the )?(chrome|edge|brave)\b/.exec(s)?.[1];
  const frame = (operation,query='') => ({operation,query,...(browser?{browser}:{})});
  const clean = value => value.replace(/^(?:(?:any|an?|my|the|that)\s+)+/,'')
    .replace(/\s+(?:(?:is |already )?open(?:ed)?\s+)?(?:in|on) (?:my |the |a )?(?:browser|chrome|edge|brave|tab).*$/,'')
    .replace(/\s+tabs?(?:\s+(?:open|opened))?$/,'').replace(/^["']|["']$/g,'').trim();
  if (/\b(?:and then|and (?:write|save|copy|close|send|take|click|read))\b/.test(s)) return null;
  const page=/^what(?: is|'s) (?:on|in) (?:my |the )?(.+?) tab$/.exec(s);
  if(page)return frame('read',clean(page[1]));
  if (/\b(?:explain\s+what|what\s+is\s+a\s+(?:browser\s+)?tab|what\s+a\s+(?:browser\s+)?tab\s+is|why\s+does|what\s+if)\b/.test(s)) return null;
  if (namespace && /^(?:how many|count|list|which|what|show me)\b/.test(s) && /\b(?:open(?:ed)?|my|currently|list|count)\b/.test(s) && !/\b(?:how to|why|extension|install|search|history)\b/.test(s)) {
    const filteredM = /^(?:how many|count|list|which|what|show me)\s+(?:of\s+)?(?:my\s+|the\s+)?([a-z0-9._-]+(?:\s+[a-z0-9._-]+)?)\s+tabs?\b/.exec(s);
    const extractedQ = (filteredM && !/^(?:browser|chrome|edge|brave|firefox|open|opened|active|pinned|all|my|the|total|browser and browser)$/.test(filteredM[1].trim())) ? filteredM[1].trim() : '';
    return frame(extractedQ ? 'presence' : (/^(?:how many|count)/.test(s)?'count':'list'), extractedQ);
  }
  let m = /^(?:can (?:u|you) see|do you see|is there|is)\s+(.+)$/.exec(s);
  if (namespace && m) return frame('presence',clean(m[1]));
  m = /^(?:please )?(?:open (?:the |my )?browser and )?(switch to|go to|activate|select|open|close|read)\s+(.+?\btab(?:\s+(?:in|on) (?:my |the )?(?:browser|chrome|edge|brave))?)$/.exec(s);
  if (m && !/\b(?:new|blank|first|second|last|\d+(?:st|nd|rd|th))\b/.test(m[2])) return frame(['read','close'].includes(m[1])?m[1]:'select',clean(m[2]));
  m = /^(?:please )?(?:take|give me|capture|grab)\s+(?:a |an |the )?(?:ss|screenshot)\s+of\s+(.+)$/.exec(s);
  if (m && (namespace || / - /.test(m[1]))) return frame('capture',clean(m[1]));
  return null;
}
module.exports={personalTabFrame};

// The model may interpret an ambiguous observation, but has no mutation tools here.
async function interpretTabQuestion(text, history, model, fetchImpl, signal) {
  if (!/\b(?:my|opened|open|already|currently)\b/i.test(text) ||
      !/\b(?:tabs?|browser)\b/i.test(text) ||
      /\b(?:notepad|explorer|file|close|delete|switch|capture|take|search|research|how to|how do i)\b/i.test(text)) return null;
  const schema={type:'object',properties:{operation:{enum:['presence','list','count','other']},query:{type:'string'}},required:['operation','query'],additionalProperties:false};
  const controller=new AbortController();
  const abort=()=>controller.abort();
  if(signal?.aborted)return null;
  signal?.addEventListener('abort',abort,{once:true});
  const timeout=setTimeout(abort,20000);
  try{
    const {enqueueOllamaRequest}=require('./native-tool-agent.cjs');
    const response=await enqueueOllamaRequest(()=>fetchImpl('http://127.0.0.1:11434/api/chat',{
      method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,
      body:JSON.stringify({model,stream:false,think:false,format:schema,keep_alive:'30m',
        options:{temperature:0,num_ctx:4096,num_predict:80},
        messages:[{role:'system',content:'Classify a question about existing personal browser tabs. For a named site, copy the literal site or title from the question as query. For a general count/list use empty query. For advice, actions, non-browser tasks, or uncertain intent choose other.'},{role:'user',content:text.slice(0,800)}]})}));
    if(!response.ok)return null;
    const frame=JSON.parse((await response.json()).message.content);
    if(!['presence','list','count'].includes(frame.operation)||typeof frame.query!=='string'||frame.query.length>200||!text.toLowerCase().includes(frame.query.toLowerCase())||(!frame.query.trim()&&frame.operation==='presence'))return null;
    return {operation:frame.operation,query:frame.query.trim()};
  }catch{return null;}finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort);}
}
module.exports.interpretTabQuestion=interpretTabQuestion;
