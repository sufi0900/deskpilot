// Historical submitted configuration is dialogue evidence, never authorization or tool health.
const {ALL_PROVIDER_IDS}=require('../provider-vault.cjs');
function cleanTurnSettings(value){
 if(!value||value.schema_version!==1||!ALL_PROVIDER_IDS.includes(value.provider)||typeof value.model!=='string'||!/^[A-Za-z0-9._:/-]{1,160}$/.test(value.model)||value.model.includes('://')||/^(sk-|gsk_|AIza|xai-)/.test(value.model)||!['professional','friendly'].includes(value.tone)||!['auto','on','off'].includes(value.web_search)||typeof value.automatic_search_enabled!=='boolean'||!['text','voice_note','voice_call'].includes(value.modality))return null;
 return {schema_version:1,provider:value.provider,model:value.model,tone:value.tone,web_search:value.web_search,automatic_search_enabled:value.automatic_search_enabled,modality:value.modality};
}
function previousTurnSettings(history=[]){
 // Do not skip an unannotated most recent user turn and misattribute an older snapshot to it.
 for(let i=history.length-1;i>=0;i--)if(history[i]?.role==='user')return cleanTurnSettings(history[i].runtime_context);
 return null;
}
function settingsTransition(previous,current){
 const before=cleanTurnSettings(previous),after=cleanTurnSettings(current);
 const changes=before&&after?Object.keys(after).filter(k=>k!=='schema_version'&&before[k]!==after[k]).map(field=>({field,previous:before[field],current:after[field]})):[];
 return {basis:'submitted_turn_configuration',previous_known:Boolean(before),previous:before,current:after,changes,
  interpretation:before?'Configuration differences are state transitions, not evidence that an earlier answer was incorrect.':'Previous configuration is unknown; do not infer it from current settings or old assistant claims.'};
}
module.exports={cleanTurnSettings,previousTurnSettings,settingsTransition};
