const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
// Discovery metadata only. Never turn registration into connection, permission or execution.
function capabilityRegistrySummary({file=path.resolve(__dirname,'../../tool-registry.json'),includeNames=false}={}){
 try{
  const bytes=fs.readFileSync(file),registry=JSON.parse(bytes),ops=registry.operations;
  if(typeof registry.version!=='string'||!Array.isArray(registry.tools)||!Array.isArray(ops)||!ops.length||!ops.every(o=>typeof o.name==='string'&&o.contract?.schema_version===1&&o.contract.executor==='engine_plan'&&Array.isArray(o.contract.channels)&&o.contract.channels.length===1&&o.contract.channels[0]==='assistant_tasks'&&['read','adapter_effect_requires_legacy_checks'].includes(o.contract.effect)&&['workspace','browser_profile_and_target','desktop_target','legacy_adapter_target'].includes(o.contract.target_scope)&&o.contract.permission_boundary==='existing_plan_preflight_and_adapter_policy'&&o.contract.verification==='recorded_adapter_postcondition'&&o.contract.availability==='not_checked')||new Set(ops.map(o=>o.name)).size!==ops.length)throw Error('Invalid registry');
  return {status:'registered_only',version:String(registry.version),sha256:crypto.createHash('sha256').update(bytes).digest('hex'),plan_operations:ops.length,execution_authorized:false,live_availability:'not_checked',...(includeNames?{operation_ids:ops.map(o=>o.name)}:{})};
 }catch{return {status:'unavailable',execution_authorized:false,live_availability:'not_checked'};}
}
module.exports={capabilityRegistrySummary};
