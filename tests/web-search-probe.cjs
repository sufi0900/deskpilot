const assert=require('node:assert/strict');
const {normalizeGemini,assess,runGemini,safeUrl}=require('../evaluation/web-search-core.cjs');
const fixture={modelVersion:'test',candidates:[{finishReason:'STOP',content:{parts:[{text:'MCP connects tools.'}]},groundingMetadata:{webSearchQueries:['MCP official'],groundingChunks:[{web:{uri:'https://modelcontextprotocol.io/',title:'MCP'}}],groundingSupports:[{segment:{startIndex:0,endIndex:18},groundingChunkIndices:[0]}]}}]};
(async()=>{
 const r=normalizeGemini(fixture);r.search_observed=true;assert.equal(assess(r),null);assert.equal(assess({...r,search_observed:false}),'SEARCH_NOT_OBSERVED');assert.equal(assess({...r,citations:[]}),'CITATION_EVIDENCE_MISSING');assert.equal(assess({...r,terminal_status:'MAX_TOKENS'}),'INCOMPLETE_RESPONSE');
 assert.equal(safeUrl('javascript:alert(1)'),null);assert.equal(safeUrl('https://user:secret@example.com'),null);
 const bad=structuredClone(fixture);bad.candidates[0].groundingMetadata.groundingSupports[0].groundingChunkIndices=[99];assert.equal(normalizeGemini(bad).citations.length,0);
 let calls=0;const result=await runGemini({key:'synthetic-secret',model:'gemini-test',fetchImpl:async(url,options)=>{calls++;const b=JSON.parse(options.body);assert.deepEqual(b.tools,[{google_search:{}}]);assert.equal(options.redirect,'error');return {ok:true,status:200,text:async()=>JSON.stringify(fixture)};}});assert.equal(calls,1);assert.equal(result.status,'completed');
 const failure=await runGemini({key:'synthetic-secret',model:'gemini-test',fetchImpl:async()=>({ok:false,status:403})});assert.equal(failure.error_code,'GEMINI_HTTP_403');assert(!JSON.stringify(failure).includes('synthetic-secret'));
 console.log('WS1 fixture checks passed; no live capability or accuracy claim.');
})().catch(e=>{console.error(e);process.exitCode=1;});
