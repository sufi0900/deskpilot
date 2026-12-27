// U5.4 Shared screen observation & visual annotation contracts (Explain, Guide, Act)
// Manages region/element annotations with explicit layout-revision invalidation
// so stale coordinates are never clicked or misidentified after scrolling/resizing.

const SUPPORTED_MODES=new Set(['explain','guide','act']);
const SUPPORTED_SHAPES=new Set(['circle','rectangle','arrow','spotlight','label']);

function createAnnotation({
 id=null,
 mode='explain',
 shape='rectangle',
 region={x:0,y:0,width:100,height:100},
 label='',
 text='',
 targetElement=null,
 observationId=null,
 viewport={width:1920,height:1080,scale:1},
 layoutRevision=1
}={}){
 const cleanMode=String(mode||'').toLowerCase();
 if(!SUPPORTED_MODES.has(cleanMode)){
  throw new Error('INVALID_GUIDANCE_MODE: Mode must be one of: explain, guide, act.');
 }
 const cleanShape=String(shape||'').toLowerCase();
 if(!SUPPORTED_SHAPES.has(cleanShape)){
  throw new Error('INVALID_SHAPE: Shape must be one of: circle, rectangle, arrow, spotlight, label.');
 }
 if(!region||typeof region!=='object'||typeof region.x!=='number'||typeof region.y!=='number'){
  throw new Error('INVALID_REGION: Region requires numeric coordinates.');
 }
 return {
  id:id||`ann-${Date.now()}-${Math.random().toString(16).slice(2,8)}`,
  mode:cleanMode,
  shape:cleanShape,
  region:{
   x:Math.round(region.x),
   y:Math.round(region.y),
   width:Math.max(1,Math.round(region.width||50)),
   height:Math.max(1,Math.round(region.height||50))
  },
  viewport:{
   width:Math.max(1,Math.round(viewport?.width||1920)),
   height:Math.max(1,Math.round(viewport?.height||1080)),
   scale:Number(viewport?.scale||1)
  },
  observationId:observationId?String(observationId):null,
  label:String(label||'').slice(0,100),
  text:String(text||'').slice(0,1000),
  targetElement:targetElement?String(targetElement).slice(0,200):null,
  layoutRevision:Number.isInteger(layoutRevision)?layoutRevision:1,
  writeAuthorized:false,
  created_at:new Date().toISOString(),
  valid:true
 };
}

function invalidateAnnotations(annotations=[],currentLayoutRevision=1){
 return annotations.map(ann=>{
  if(ann.layoutRevision!==currentLayoutRevision){
   return {...ann,valid:false,invalidated_reason:'layout_revision_mismatch'};
  }
  return ann;
 });
}

function filterActiveAnnotations(annotations=[],currentLayoutRevision=1){
 return invalidateAnnotations(annotations,currentLayoutRevision).filter(a=>a.valid);
}

module.exports={
 SUPPORTED_MODES,
 SUPPORTED_SHAPES,
 createAnnotation,
 invalidateAnnotations,
 filterActiveAnnotations
};
