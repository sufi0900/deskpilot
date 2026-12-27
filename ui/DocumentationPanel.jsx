import ProjectProgress from './ProjectProgress.jsx';
import React,{useEffect,useRef,useState} from 'react';
import documents from './documentation.generated.json';
const groups=['Start here','Founder research & blog evidence','Current plan','Architecture & requirements','Decisions & history','Release archive'];
export function Markdown({text}){
 const lines=text.split('\n'),out=[];let i=0;
 while(i<lines.length){const line=lines[i];
  if(line.startsWith('```')){const code=[];i++;while(i<lines.length&&!lines[i].startsWith('```'))code.push(lines[i++]);i++;out.push(<pre key={i}><code>{code.join('\n')}</code></pre>);continue;}
  const heading=/^(#{1,6})\s+(.+)/.exec(line);if(heading){out.push(React.createElement('h'+Math.min(heading[1].length+1,6),{key:i},heading[2]));i++;continue;}
  if(line.startsWith('|')){const rows=[];while(i<lines.length&&lines[i].startsWith('|')){const row=lines[i++].split('|').slice(1,-1).map(x=>x.trim());if(!row.every(x=>/^:?-+:?$/.test(x)))rows.push(row);}out.push(<div className="docs-table" key={i}><table><tbody>{rows.map((row,n)=><tr key={n}>{row.map((cell,j)=>n===0?<th key={j}>{cell}</th>:<td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>);continue;}
  if(line.trim())out.push(<p key={i}>{line}</p>);i++;
 }
 return out;
}
function download(name,text){const u=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
export default function DocumentationPanel({onClose,embedded=false}){
 const [overview,setOverview]=useState(true);
 const [query,setQuery]=useState(''),[group,setGroup]=useState('Start here'),[id,setId]=useState('project-docs/Overview.md');const box=useRef(null),content=useRef(null);
 useEffect(()=>{const previous=document.activeElement;box.current?.querySelector('button')?.focus();return()=>{if(!embedded)previous?.focus?.();};},[]);
 const matches=documents.filter(d=>(query?true:d.category===group)&&(!query||(d.title+'\n'+d.content).toLowerCase().includes(query.toLowerCase())));
 const selected=documents.find(d=>d.id===id)||matches[0];
 function choose(d){setOverview(false);setId(d.id);content.current?.scrollTo?.(0,0);}
 return <section className={"docs-overlay"+(embedded?" docs-page":"")} role={embedded?"region":"dialog"} aria-modal={embedded?undefined:true} aria-labelledby="docs-title" ref={box} onKeyDown={e=>{if(e.key==='Escape')onClose();if(!embedded&&e.key==='Tab'){const nodes=[...box.current.querySelectorAll('button,input,select,summary')];const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}}>
 <header className="docs-header"><div><span className="badge">PROJECT HANDBOOK</span><h1 id="docs-title">Documentation</h1><p>Plans, requirements, decisions and development history.</p></div><button onClick={onClose}>Back to assistant</button></header>
 <div className="docs-layout"><aside className="docs-nav"><label>Search all records<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Memory, intent, voice…"/></label><button className={overview?'selected':'secondary'} onClick={()=>setOverview(true)}>Project dashboard</button><nav aria-label="Documentation categories">{groups.map(g=><button key={g} aria-pressed={group===g&&!query} className={group===g&&!query?'selected':'secondary'} onClick={()=>{setQuery('');setGroup(g);const d=documents.find(x=>x.category===g);if(d)choose(d);}}>{g}</button>)}</nav><small>{matches.length} records · {documents.length} total</small><div className="docs-results">{matches.map(d=><button key={d.id} aria-pressed={id===d.id} className={id===d.id?'selected':'secondary'} onClick={()=>choose(d)}>{d.title}</button>)}{!matches.length&&<p>No matching records. Try a shorter phrase.</p>}</div></aside>
 <article className="docs-content" ref={content}>{overview?<ProjectProgress/>:selected&&<><div className="docs-actions"><span className="badge">{selected.historical?'HISTORICAL — release-specific':selected.category}</span><button onClick={()=>download(selected.id.split('/').at(-1),selected.content)}>Export document</button><button className="secondary" onClick={()=>download('PC-Assistant-Documentation-Archive.md',documents.map(d=>'\n\n---\n\nSource: '+d.id+'\nSHA-256: '+d.sha256+'\n\n'+d.content).join(''))}>Export all records</button></div><small>Source: {selected.id} · snapshot {selected.sha256.slice(0,12)}</small>{selected.historical&&<p className="docs-warning">This record describes its original release. Use Current plan for present direction; historical claims are not current acceptance evidence.</p>}<Markdown text={selected.content}/></>}</article></div>
 </section>;
}
