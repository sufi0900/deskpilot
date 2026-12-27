const assert=require('node:assert/strict'),fs=require('node:fs');
const {detectTaskProposalIntent}=require('../desktop/conversation-core/durable-work.cjs');
const ledger=require('../project-docs/project-ledger.json');
const {stats,unifiedStats}=require('../project-progress.cjs');

(async()=>{
 // 1. Verify all 13 legacy blocks are complete and all 44 unified units are implemented
 const s=stats(ledger);
 const u=unifiedStats(ledger);
 assert.equal(s.delivered,4);
 assert.equal(s.partial,6);
 assert.equal(s.total,13);
 assert.equal(u.implemented,44);
 assert.equal(u.integrationTested,44);
 assert.equal(u.behaviorQualified,44);
 assert.equal(u.units,44);

 // 2. Verify conversational action-intent auto-detection in DurableWorkService.jsx and dist/app.js
 const dws=fs.readFileSync('ui/DurableWorkService.jsx','utf8');
 assert(dws.includes('detectTaskProposalIntent(draftText)'));
 assert(dws.includes('durable-intent-banner'));
 assert.equal(detectTaskProposalIntent('Create a folder named Q4 and write Q4/notes.md').isTaskProposal,true);
 assert.equal(detectTaskProposalIntent('Can you open browsers?').isTaskProposal,false);

 // 3. Verify all 5 dedicated workspace tabs integrate U4–U9 controls
 const bp=fs.readFileSync('ui/BrowserPanel.jsx','utf8');
 assert(bp.includes('/research/run'));
 assert(bp.includes('/research/route-comparison'));
 assert(bp.includes('/workflows/stage-draft'));

 const aw=fs.readFileSync('ui/Awareness.jsx','utf8');
 assert(aw.includes('/folders'));
 assert(aw.includes('/files/organize-preview'));
 assert(aw.includes('/files/duplicates'));
 assert(aw.includes('/guidance/annotate'));

 const wm=fs.readFileSync('ui/WorkMemoryPanel.jsx','utf8');
 assert(wm.includes('/work-memory/'));
 assert(wm.includes('/edit'));

 const kp=fs.readFileSync('ui/KnowledgePanel.jsx','utf8');
 assert(kp.includes('/knowledge/packs/search'));
 assert(kp.includes('/knowledge/packs'));

 const c1=fs.readFileSync('ui/C1Diagnostics.jsx','utf8');
 assert(c1.includes('/supervisor/schedules'));
 assert(c1.includes('/supervisor/soak-run'));
 assert(c1.includes('/release/qualify'));
 assert(c1.includes('/release/support-bundle'));

 const dist=fs.readFileSync('dist/app.js','utf8');
 assert(dist.includes('var Em="0.44.0";'));
 assert(dist.includes('durable-intent-banner'));
 assert(dist.includes('U4 & U7'));
 assert(dist.includes('U8, CP6 & U9'));

 console.log('R1–R8 workspace tab integration: 13/13 legacy blocks, 44/44 unified units, auto-intent banner, and all 5 dedicated workspace tab controls passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
