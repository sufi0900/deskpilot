const {networkDiagnostic}=require('../network-diagnostics.cjs');
function clean(value,secret=''){
 let text=String(value||'').slice(0,4096);
 if(secret)text=text.split(secret).join('[redacted]');
 return text.replace(/Bearer\s+[^\s,;]+/gi,'Bearer [redacted]').replace(/(?:AIza[\w-]+|sk-[\w-]+|eyJ[\w.-]{20,})/g,'[redacted]').replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[email redacted]').replace(/https?:\/\/[^\s<>]+/g,'[URL redacted]').replace(/projects\/[^\s/"']+/g,'projects/[redacted]').slice(0,800);
}
async function httpDiagnostic(response,key){
 const d={http_status:response.status};let raw='';
 try{
  if(response.body?.getReader){const reader=response.body.getReader(),decoder=new TextDecoder();let size=0;try{while(size<65536){const {value,done}=await reader.read();if(done)break;raw+=decoder.decode(value.subarray(0,65536-size),{stream:true});size+=value.length;}}finally{await reader.cancel().catch(()=>{});}}
  else if(typeof response.text==='function')raw=(await response.text()).slice(0,65536);
  else if(typeof response.json==='function')raw=JSON.stringify(await response.json()).slice(0,65536);
  const parsed=JSON.parse(raw),e=parsed.error||parsed;
  if(typeof e==='string')d.message=clean(e,key);
  else for(const k of ['status','code','message'])if(typeof e?.[k]==='string'||typeof e?.[k]==='number')d[k]=clean(e[k],key);
  const retry=e?.details?.find(x=>typeof x.retryDelay==='string')?.retryDelay;
  if(retry&&/^\d+(\.\d+)?s$/.test(retry))d.retry_delay=retry;
 }catch{d.body_format=raw?'unrecognized':'unavailable';}
 const retryAfter=response.headers?.get?.('retry-after');if(retryAfter&&/^\d{1,8}$/.test(retryAfter))d.retry_after_seconds=Number(retryAfter);
 return d;
}
function connectionDiagnostic(error){return networkDiagnostic(error);}
module.exports={httpDiagnostic,connectionDiagnostic};
