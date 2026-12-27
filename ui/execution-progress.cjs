// Display execution facts, never inferred success or hidden model reasoning.
function progressView(packet,startedAt){
 if(!packet?.active||!Number.isFinite(packet.created_at)||packet.created_at*1000<startedAt-250)return {highlight:'Preparing your request…',steps:[]};
 return {highlight:typeof packet.current_highlight==='string'?packet.current_highlight:'Working on your request…',steps:(Array.isArray(packet.steps)?packet.steps:[]).slice(-8).map(s=>({label:String(s.label||''),purpose:typeof s.purpose==='string'?s.purpose:'',state:['running','completed','failed','cancelled'].includes(s.state)?s.state:'running',time:Number.isFinite(s.at_seconds)?`${s.at_seconds.toFixed(1)}s`:null}))};
}
module.exports={progressView};
