import React,{useState,useEffect,useRef} from 'react';
import Markdown from 'react-markdown';
import {codeTokens} from './code-presentation.cjs';
const allowed=['p','strong','em','del','ul','ol','li','blockquote','pre','code','h1','h2','h3','h4','hr','br','a','img'];
// Paragraphs must be allowed before the component can unwrap them inside table cells.
const inlineAllowed=['p','strong','em','del','code','a','br'];
function SafeLink({children,href}){return href?<a href={href} target="_blank" rel="noopener noreferrer">{children}</a>:<span>{children}</span>;}
function SafeImage({src,alt}){if(!src)return null;const parts=String(alt||'Captured Screenshot').split('||');const cleanAlt=parts[0]||'Captured Screenshot';const diskPath=parts[1]?parts[1].trim():'';const fileSrc=diskPath&&typeof window!=='undefined'&&window.location?.protocol==='file:'?('file:///'+diskPath.replace(/\\/g,'/').replace(/^\/+/,'') ):src;const openHref=diskPath?('https://pcva.local/open?path='+encodeURIComponent(diskPath)):null;const imgEl=<img src={fileSrc} alt={cleanAlt} className="chat-inline-screenshot" onError={ev=>{if(ev.currentTarget.src!==src)ev.currentTarget.src=src;}} />;return openHref?<a href={openHref} target="_blank" rel="noopener noreferrer" title="Click to open full-resolution image on your PC">{imgEl}</a>:imgEl;}
const components={a:SafeLink,img:SafeImage};
const inlineComponents={a:SafeLink,p:({children})=><>{children}</>};
const safeUrl=url=>/^(?:https?:\/\/|data:image\/(?:png|jpeg|jpg|webp|gif);base64,)/i.test(url)?url:'';
function splitTableRow(line){
 let s=line.trim();if(s.startsWith('|'))s=s.slice(1);if(s.endsWith('|')&&!s.endsWith('\\|'))s=s.slice(0,-1);
 const cells=[];let cell='',ticks=0;for(let i=0;i<s.length;i++){
  const c=s[i];if(c==='\\'&&s[i+1]==='|'){cell+='|';i++;continue;}
  if(c==='`'){let n=1;while(s[i+n]==='`')n++;if(!ticks)ticks=n;else if(ticks===n)ticks=0;cell+='`'.repeat(n);i+=n-1;continue;}
  if(c==='|'&&!ticks){cells.push(cell.trim());cell='';}else cell+=c;
 }cells.push(cell.trim());return cells;
}
function separator(line){const cells=splitTableRow(line);return cells.length>=2&&cells.every(c=>/^:?-{3,}:?$/.test(c));}

export function streamMarkdownWords(text = "", maxFrames = 24) {
 const full = String(text || "");
 if (!full.trim()) return [""];
 const tokens = full.match(/\S+\s*/g) || [full];
 const step = Math.max(1, Math.ceil(tokens.length / Math.max(1, maxFrames)));
 const frames = [];
 let acc = "";
 for (let i = 0; i < tokens.length; i += step) {
  acc += tokens.slice(i, i + step).join("");
  frames.push(acc);
 }
 if (frames[frames.length - 1] !== full) frames.push(full);
 return frames;
}

export function parseRichSegments(text){
 const lines=String(text||'').split(/\r?\n/),segments=[];let markdown=[];
 const flush=()=>{if(markdown.join('\n').trim())segments.push({type:'markdown',content:markdown.join('\n')});markdown=[];};
 for(let i=0;i<lines.length;){
  const fence=/^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i]);
  if(fence){
   flush();const marker=fence[1],rawMeta=fence[2].trim(),language=rawMeta.split(/\s+/)[0].toLowerCase();let j=i+1;const body=[];
   while(j<lines.length&&!new RegExp('^\\s{0,3}'+marker[0]+'{'+marker.length+',}\\s*$').test(lines[j]))body.push(lines[j++]);
   if(language==='action-group'){
    const summary=rawMeta.slice('action-group'.length).trim()||'Executed Browser & PC Actions';
    segments.push({type:'action-group',summary,steps:body.map(s=>s.trim()).filter(Boolean)});
    i=j<lines.length?j+1:j;continue;
   }
   const diagram=['diagram','flow','ascii','architecture','graph'].includes(language);segments.push({type:diagram?'diagram':'code',language,code:body.join('\n')});i=j<lines.length?j+1:j;continue;
  }
  if(lines[i].includes('|')&&i+1<lines.length&&separator(lines[i+1])){
   const headers=splitTableRow(lines[i]),seps=splitTableRow(lines[i+1]);
   if(headers.length===seps.length){flush();const rows=[];let j=i+2;while(j<lines.length&&lines[j].trim()&&lines[j].includes('|')){rows.push(splitTableRow(lines[j]));j++;}segments.push({type:'table',headers,alignments:seps.map(c=>c.startsWith(':')&&c.endsWith(':')?'center':c.endsWith(':')?'right':'left'),rows});i=j;continue;}
  }
  markdown.push(lines[i++]);
 }flush();return segments;
}
function CodeCard({code,language,diagram=false}){
 const [status,setStatus]=useState('Copy'),timer=useRef();useEffect(()=>()=>clearTimeout(timer.current),[]);
 async function copy(){try{await navigator.clipboard.writeText(code);setStatus('Copied');}catch{setStatus('Copy failed');}clearTimeout(timer.current);timer.current=setTimeout(()=>setStatus('Copy'),2500);}
 const title=diagram?'Text diagram':language==='mermaid'?'Mermaid source':language||'Code';
 return <div className={'chat-code-card'+(diagram?' chat-diagram-card':'')}>
  <div className="chat-code-toolbar"><span>{diagram?'↔ ':''}{title}</span><button type="button" onClick={copy} aria-label={'Copy '+(diagram?'diagram':'code')}><span aria-live="polite">{status}</span></button></div>
  <pre className={diagram?'chat-diagram-pre':''}><code className={language?'language-'+language:undefined}>{(diagram?[{text:code}]:codeTokens(code,language)).map((t,i)=>t.kind?<span className={'syntax-'+t.kind} key={i}>{t.text}</span>:t.text)}</code></pre>
 </div>;
}
export default React.memo(function ChatReply({text,streamWords=false}){
 const [displayedText,setDisplayedText]=useState(()=>streamWords&&typeof window!=="undefined"&&typeof window.requestAnimationFrame==="function"?"":text);
 useEffect(()=>{
  if(!streamWords||typeof window==="undefined"||typeof window.requestAnimationFrame!=="function"){
   setDisplayedText(text);
   return;
  }
  const frames=streamMarkdownWords(text,28);
  let idx=0,rafId=null;
  const tick=()=>{
   idx=Math.min(frames.length-1,idx+1);
   setDisplayedText(frames[idx]);
   if(idx<frames.length-1)rafId=window.requestAnimationFrame(tick);
  };
  rafId=window.requestAnimationFrame(tick);
  return ()=>{if(rafId)window.cancelAnimationFrame(rafId);};
 },[text,streamWords]);
 const activeText=streamWords?displayedText:text;
 return <div className="chat-reply" data-word-stream={streamWords?"active":"static"}>{parseRichSegments(activeText).map((seg,i)=>{
  if(seg.type==='action-group')return <details key={i} open className="frontier-action-group inline-chat-action-group"><summary className="frontier-ag-summary"><span className="frontier-ag-badge">@</span><span className="frontier-ag-title">{seg.summary}</span><span className="frontier-ag-chevron">⌄</span></summary><div className="frontier-ag-timeline">{seg.steps.map((st,si)=><div key={si} className="frontier-ag-step"><div className="frontier-ag-step-main"><span className="frontier-ag-step-label">{st}</span></div></div>)}</div></details>;
  if(seg.type==='table')return <div key={i} className="chat-table-wrap" role="region" aria-label="Comparison table" tabIndex={0}><table className="chat-comparison-table"><thead><tr>{seg.headers.map((h,c)=><th key={c} scope="col" style={{textAlign:seg.alignments[c]}}><Markdown skipHtml allowedElements={inlineAllowed} urlTransform={safeUrl} components={inlineComponents}>{h}</Markdown></th>)}</tr></thead><tbody>{seg.rows.map((row,r)=><tr key={r}>{seg.headers.map((_,c)=><td key={c} style={{textAlign:seg.alignments[c]}}><Markdown skipHtml allowedElements={inlineAllowed} urlTransform={safeUrl} components={inlineComponents}>{row[c]||''}</Markdown></td>)}</tr>)}</tbody></table></div>;
  if(seg.type==='code'||seg.type==='diagram')return <CodeCard key={i} {...seg} diagram={seg.type==='diagram'}/>;
  return <Markdown key={i} skipHtml allowedElements={allowed} urlTransform={safeUrl} components={components}>{seg.content}</Markdown>;
 })}</div>;
});
