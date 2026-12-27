const registry=require('../tool-registry.json');
const orders=require('../standing-orders.json');
const standingPolicy='Standing orders v'+orders.version+':\n'+orders.rules.join('\n');
const policy=standingPolicy+'\n'+registry.policy;
function planSchema(){return {type:'object',additionalProperties:false,required:['summary','steps'],properties:{summary:{type:'string',maxLength:2000},steps:{type:'array',minItems:1,maxItems:8,items:{type:'object',additionalProperties:false,required:['tool'],properties:{tool:{type:'string',enum:registry.operations.filter(x=>x.exposed).map(x=>x.name)},target:{type:'string',maxLength:1000},text:{type:'string',maxLength:120000}}}}}};}
function geminiSchema(x){if(Array.isArray(x))return x.map(geminiSchema);if(x&&typeof x==='object'){const out={};for(const [k,v] of Object.entries(x)){if(k==='additionalProperties')continue;out[k]=k==='type'&&typeof v==='string'?v.toUpperCase():geminiSchema(v);}return out;}return x;}
const declarations=[{name:'workspace_state',description:'Read fresh workspace, windows and tabs.',parameters:{type:'OBJECT',properties:{}}},
 {name:'propose_plan',description:'Execute a bounded plan of canonical operations. Inspect actual returned outcomes.',parameters:geminiSchema(planSchema())},
 ...registry.tools.map(t=>({...t,parameters:geminiSchema(t.parameters)}))];
module.exports={standingPolicy,policy,planSchema,declarations};
