const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {
 slugify,
 extractKeyClaims,
 detectSourceConflicts,
 synthesizeResearch,
 generateResearchReport
}=require('../desktop/conversation-core/public-research.cjs');

(async()=>{
 // Test 1: Slug generation
 assert.equal(slugify('Claude 3.5 Sonnet Release Date & Benchmarks!'),'claude-3-5-sonnet-release-date-benchmarks');

 // Test 2: Multi-source claim extraction & conflict detection
 const sampleSources=[
  {
   title:'Official Announcement',
   url:'https://example.com/ai-update-2026',
   snippet:'The new model was officially released in early 2026 with 2x speedup.',
   date:'2026-02-15'
  },
  {
   title:'Tech Analysis Journal',
   url:'https://example.org/analysis',
   snippet:'Preliminary documentation previewed the architecture in late 2025 before the public rollout.',
   date:'2025-12-10'
  }
 ];
 const conflicts=detectSourceConflicts(sampleSources);
 assert.equal(conflicts.length,1);
 assert.ok(conflicts[0].description.includes('timeline references'));

 // Test 3: Synthesis with partial-coverage/unavailable source handling
 const unavailable=[{url:'https://down.invalid/report',reason:'HTTP 503 Service Unavailable'}];
 const synthesis=synthesizeResearch({
  topic:'Next-Gen Architecture',
  sources:sampleSources,
  unavailableSources:unavailable
 });
 assert.equal(synthesis.valid_sources_count,2);
 assert.equal(synthesis.unavailable_sources_count,1);
 assert.ok(synthesis.executive_summary.includes('Researched **Next-Gen Architecture**'));
 assert.ok(synthesis.executive_summary.includes('1 candidate destination was unavailable'));

 // Test 4: Report generation into a real workspace directory
 const tempDir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-u4-'));
 try{
  const report=generateResearchReport({
   topic:'AI Benchmark Progress',
   sources:sampleSources,
   unavailableSources:unavailable,
   workspaceDir:tempDir
  });
  assert.ok(report.saved_paths.md);
  assert.ok(fs.existsSync(report.saved_paths.md));
  assert.ok(fs.existsSync(report.saved_paths.html));
  const mdContent=fs.readFileSync(report.saved_paths.md,'utf8');
  assert.ok(mdContent.includes('# Public Research Report: AI Benchmark Progress'));
  assert.ok(mdContent.includes('| 1 | Official Announcement | [https://example.com/ai-update-2026](https://example.com/ai-update-2026)'));
  assert.ok(mdContent.includes('Inaccessible / Partial Coverage Disclosures'));
  assert.ok(mdContent.includes('https://down.invalid/report'));
 }finally{
  fs.rmSync(tempDir,{recursive:true,force:true});
 }

 // Test 5: Route gate check for U4 endpoints in desktop/main.cjs
 const src=fs.readFileSync('desktop/main.cjs','utf8');
 const block=src.slice(src.indexOf('const routes='),src.indexOf('app.whenReady()'));
 const calls=[];
 const ctx=vm.createContext({
  endpoint:'http://127.0.0.1:8776',
  token:'fixture-token',
  chatStore:null,
  AbortSignal,
  Buffer,
  trace:()=>{},
  fetch:async(url,init)=>{calls.push({url,init});return {status:200,headers:{get:()=>null}};},
  decodeResponse:async(r)=>({route:'playwright',profile:'AgentControlProfile',running:true})
 });
 vm.runInContext(block+'\nglobalThis.testRequest=request;',ctx);

 const status=await ctx.testRequest('GET','/research/browser-status');
 assert.equal(status.profile,'AgentControlProfile');
 assert.equal(calls[0].url,'http://127.0.0.1:8776/research/browser-status');

 const reportResp=await ctx.testRequest('POST','/research/save-report',{topic:'Test',sources:[]});
 assert.equal(calls[1].url,'http://127.0.0.1:8776/research/save-report');

 console.log('U4 public research: search contracts, citation synthesis, conflict disclosure, report generation, and desktop routes passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
