// UI progress follows execution events, never inferred private reasoning.
export const isProgressNotice=message=>/^(starting |running |still working|waiting for .*tool|completing .*handoff|the requested tool is still running)/i.test(message||'');
export const idleActivity={active:false,settled:true,label:'',steps:[]};
const friendly=name=>/browser|tab/.test(name||'')?'Checking the browser':/form|draft/.test(name||'')?'Updating the requested fields':/read|inspect|find/.test(name||'')?'Checking the requested information':'Working on your request';
export function activityEvent(previous,event){
 if(event.type==='requestStarted'||event.type==='transcript'&&event.role==='user')return previous.active?previous:{active:true,settled:false,label:'Working on your request…',steps:[]};
 if(event.type==='transcript'&&event.role==='assistant'||['turnComplete','error','ended','interrupted'].includes(event.type)&&!event.interim)return {...previous,active:false,settled:true,steps:previous.steps.map(s=>['running','waiting','dispatched'].includes(s.status)?{...s,status:'Ended; result not confirmed'}:s)};
 if(previous.settled)return previous;
 if(event.type==='researchSource'){let u;try{u=new URL(event.url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return previous;}catch{return previous;}const source={name:event.title||u.hostname,url:u.origin+u.pathname,status:event.action||'Source'};if(previous.steps.some(s=>s.url===source.url&&s.status===source.status))return previous;return {...previous,steps:[...previous.steps.slice(-11),source]};}
 if(event.type==='researchProgress')return {...previous,label:event.stage||'Searching the web…',steps:[...previous.steps,...(event.sources||[]).filter(s=>!previous.steps.some(x=>x.url===s.url)).slice(0,8).map(s=>{try{const u=new URL(s.url);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?{name:s.title||u.hostname,url:u.origin+u.pathname,status:'Cited source'}:null;}catch{return null;}}).filter(Boolean)].slice(-12)};
 if(event.type==='notice'&&isProgressNotice(event.message))return {...previous,active:true,label:/Waiting for the website/.test(previous.label)?previous.label:'Working on your request…'};
 if(event.type==='toolStatus')return {...previous,label:event.status==='waiting'?'Preparing a question for you…':'Checking the result…',steps:[...previous.steps.slice(-7),{name:event.name,status:event.status}]};
 if(event.type==='pipeline')return {...previous,active:true,label:/waiting for website/i.test(event.stage||'')?'Waiting for the website result…':/tool/i.test(event.stage||'')?friendly(event.model):/reasoning/i.test(event.stage||'')?'Working through your request…':/playback/i.test(event.stage||'')?previous.label:'Preparing your reply…'};
 return previous;
}
