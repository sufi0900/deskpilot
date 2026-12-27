// Bounded lexical expansion and evidence-linked candidates, not semantic inference.
const LINK_NOISE=new Set('correct correction corrected replace replaced instead change changed update updated use now should new old no longer not'.split(' '));
function family(word){
 if(!/^[a-z]{4,}$/.test(word))return word;
 if(word.length>5&&word.endsWith('ies'))return word.slice(0,-3)+'y';
 if(word.length>4&&word.endsWith('s')&&!/(ss|us|is)$/.test(word))return word.slice(0,-1);
 return word;
}
function grams(word){const out=new Set();for(let n=0;n<word.length-2;n++)out.add(word.slice(n,n+3));return out;}
function similarity(a,b){if(a.length<5||b.length<5||/\p{N}/u.test(a+b)||Math.abs(a.length-b.length)>2)return 0;const x=grams(a),y=grams(b);let shared=0;for(const g of x)if(y.has(g))shared++;return 2*shared/(x.size+y.size);}
function queryWords({text,history=[],terms}){
 const direct=terms(text,32),referential=/\b(it|that|those|them|there|its|now)\b/i.test(text);
 if(!referential||direct.length>5||!/[?]|\b(what|which|where|when|how|does|did|is|are|can)\b/i.test(text))return {words:direct,contextual:false};
 // Only recent user text from the active chat; never assistant prose or other-chat memory.
 const recent=(Array.isArray(history)?history:[]).filter(m=>m?.role==='user'&&typeof m.text==='string').slice(-2).reverse().map(m=>m.text.length>800?m.text.slice(0,400)+' '+m.text.slice(-400):m.text).join(' ');
 const inherited=terms(recent,12);return {words:[...new Set([...direct,...inherited])].slice(0,32),contextual:inherited.length>0};
}
async function rankCandidates({records,words,omitted,check}){
 const postings=new Map(),rows=new Map();let operations=0;
 for(const r of records){
  rows.set(r.id,r);if(++operations%64===0){check();await new Promise(resolve=>setImmediate(resolve));}
  if(omitted.has(r.message.text))continue;for(const token of r.tokens){const key=family(token);if(!postings.has(key))postings.set(key,new Set());postings.get(key).add(r.id);if(postings.size>60000)throw Error('limited');}
 }
 const scores=new Map(),matched=new Set(),wordFamilies=[...new Set(words.map(family))];let fuzzyWords=0;
 const apply=(key,weight)=>{const ids=postings.get(key);if(!ids)return;const strength=weight*(1+Math.log(1+rows.size/ids.size));for(const id of ids){const r=rows.get(id);if(!omitted.has(r.message.text))scores.set(id,(scores.get(id)||0)+strength);}matched.add(key);};
 for(const key of wordFamilies){
  check();if(postings.has(key)){apply(key,1);continue;}
  if(key.length<5||/\p{N}/u.test(key)||fuzzyWords++>=8)continue;
  const near=[];let scanned=0;
  for(const token of postings.keys()){const score=similarity(key,token);if(score>=0.64)near.push({token,score});if(++scanned%512===0){check();await new Promise(resolve=>setImmediate(resolve));}}
  near.sort((a,b)=>b.score-a.score||a.token.localeCompare(b.token));for(const item of near.slice(0,3))apply(item.token,0.4*item.score);
 }
 const candidates=[...scores].map(([id,score])=>({...rows.get(id),score})).sort((a,b)=>b.score-a.score||b.id-a.id);
 // Follow only later statements sharing distinctive source values and explicit revision wording.
 // These remain candidate context, not an application decision that the fact changed.
 const seeds=candidates.slice(0,2),linked=[],visited=new Set(seeds.map(r=>r.id));let frontier=seeds,linkLimitReached=false;
 const relatedFor=seed=>{
   check();
   const anchors=[...new Set(seed.tokens.map(family))].filter(w=>w.length>=4&&!LINK_NOISE.has(w)&&!wordFamilies.includes(w)&&postings.get(w)?.size<=3).slice(0,24);
   const overlap=new Map();for(const word of anchors)for(const id of postings.get(word)||[])if(id>seed.id&&!omitted.has(rows.get(id).message.text)){if(!overlap.has(id))overlap.set(id,[]);overlap.get(id).push(word);}
   const related=[...overlap].filter(([id,hits])=>(hits.length>=2||hits.some(w=>/\p{N}/u.test(w)&&w.length>=5))&&/\b(correct(?:ion|ed)?|replace(?:d)?|instead|change(?:d)?|update(?:d)?|no longer)\b/i.test(rows.get(id).message.text)).sort((a,b)=>b[0]-a[0]);
   return related.filter(([id])=>!visited.has(id));
 };
 // Bounded expansion of explicit value-reference candidates; never canonicalize facts.
 // Detect depth/branch cuts instead of silently treating a partial chain as complete.
 for(let hop=0;hop<8&&frontier.length;hop++){
  const next=[];
  for(const seed of frontier){
   const related=relatedFor(seed);if(related.length>2)linkLimitReached=true;
   for(const [id,hits] of related.slice(0,2)){if(!visited.has(id)){visited.add(id);const r={...rows.get(id),link_terms:hits,link_depth:hop+1};linked.push(r);next.push(r);}}
   check();
  }
  if(next.length>4)linkLimitReached=true;
  frontier=next.slice(0,4);
  await new Promise(resolve=>setImmediate(resolve));check();
 }
 if(frontier.some(seed=>relatedFor(seed).length>0))linkLimitReached=true;
 return {candidates,linked:linked.sort((a,b)=>b.id-a.id),matchedWords:[...matched],linkLimitReached};
}
module.exports={family,similarity,queryWords,rankCandidates};
