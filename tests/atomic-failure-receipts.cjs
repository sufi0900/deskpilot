'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {executeReactSkillLoop,createOllamaReactPlanner} = require('../desktop/conversation-core/react-skill-executor.cjs');
const {getAtomicSkill} = require('../desktop/conversation-core/atomic-skill-registry.cjs');
const run = decisions => executeReactSkillLoop({
  goal:'inspect the requested window', maxSteps:decisions.length,
  modelPlannerFn:async ({step})=>decisions[step-1],
  proceduralLibrary:{recordVerifiedSkillChain(){assert.fail('Incomplete chain learned');}}
});
test('planner cannot finish an empty chain',async()=>assert.equal((await run([{action:'finish'}])).ok,false));
test('failure after an observation remains a failed chain',async()=>assert.equal((await run([{skill:'list_open_windows'},{skill:'missing'}])).ok,false));
test('step limit cannot certify a chain',async()=>assert.equal((await run([{skill:'list_open_windows'},{skill:'list_open_windows'}])).ok,false));
test('paste without destination evidence is blocked',async()=>{
  const result=await run([{skill:'paste_to_focused_window',args:{new_tab_opened:true}}]);
  assert.equal(result.blocked_by_gate.code,'UNKNOWN_ACTIVE_TAB');
});
test('invalid model output fails the planner',async()=>{
  const planner=createOllamaReactPlanner({fetchImpl:async()=>({ok:true,json:async()=>({message:{content:'???'}})})});
  assert.equal((await executeReactSkillLoop({modelPlannerFn:planner})).ok,false);
});
test('missing source stops before clipboard or paste',async()=>{
  const result=await executeReactSkillLoop({goal:'copy website text and paste into Notepad',requestImpl:async()=>({})});
  assert.equal(result.ok,false);
  assert.deepEqual(result.state.pastedTargets,[]);
});
test('duplicate browser tab titles do not dispatch a close',async()=>{
  const state={chatId:'a',requestImpl:async(_,route)=>{assert.equal(route,'/controller/context');return {live_tabs:[{id:'a',title:'x'},{id:'b',title:'x'}]};}};
  assert.equal((await getAtomicSkill('browser_close_tab').execute({state,tab_match:'x'})).ok,false);
});
test('copy collision preserves both files and skips dependent rename',()=>{
  const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
  const {executeMultiStepPcDag}=require('../desktop/conversation-core/multi-step-dag-orchestrator.cjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'copy-collision-'));
  try {
    const dest=path.join(dir,'dest'),src=path.join(dir,'sample.txt');
    fs.mkdirSync(dest); fs.writeFileSync(src,'source'); fs.writeFileSync(path.join(dest,'sample.txt'),'existing');
    const result=executeMultiStepPcDag({steps:[{type:'move_file',sourceHint:src},{type:'rename_file',newName:'changed'}]},{extraSearchDirs:[dest]});
    assert.equal(result.ok,false);
    assert.equal(result.checkpoints.length,1);
    assert.equal(fs.readFileSync(src,'utf8'),'source');
    assert.equal(fs.readFileSync(path.join(dest,'sample.txt'),'utf8'),'existing');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
