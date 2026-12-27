'use strict';

// Phase 1 (v4.0.0 Grand Master Blueprint) — Comprehensive Verification Suite
// Tests:
// 1. Windows NTFS Atomic Rename Retry Engine (desktop/ntfs-atomic.cjs): recovers transparently from 3 consecutive EPERM/EACCES/EBUSY locks
// 2. Orphan .tmp Sweeper (sweepOrphanTempsSync): removes stale .tmp files while preserving fresh ones
// 3. Universal A:–Z: Path Fact Extraction in ChatStore (desktop/chat-store.cjs:62) across E:\, F:\, G:\, Z:\
// 4. Universal A:–Z: Procedural Memory Signature & Parameter Adaptation (desktop/conversation-core/procedural-memory.cjs) across all drives & extensions (.pdf, .docx, .xlsx, .py, .html)
// 5. Re-Entrant SchedulerEngine Mutex (isTicking + inFlightJobIds) + Foreground physical_input Write-Lease Yielding
// 6. TTL-Evicting ResourceLeaseManager (120s TTL + heartbeat renewal + stale lease auto-eviction)
// 7. RX 580 8GB VRAM Constant num_ctx: 4096 + keep_alive: '30m' Lock & GBNF ROUTER_JSON_SCHEMA Constrained Router

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  writeAtomicSync,
  renameWithNtfsRetrySync,
  sweepOrphanTempsSync
} = require('../desktop/ntfs-atomic.cjs');
const { extractLearnedFacts, ChatStore } = require('../desktop/chat-store.cjs');
const {
  normalizeGoalSignature,
  recordSuccessfulWorkflow,
  matchProceduralRecipe,
  adaptProceduralRecipe
} = require('../desktop/conversation-core/procedural-memory.cjs');
const { ResourceLeaseManager } = require('../desktop/conversation-core/background-supervisor.cjs');
const { SchedulerEngine } = require('../desktop/conversation-core/scheduler-engine.cjs');
const {
  ROUTER_JSON_SCHEMA,
  understandTurnWithLLM,
  routeTurnWithGrammarSchema
} = require('../desktop/conversation-core/turn-understander.cjs');

test('Phase 1.1 — NTFS Atomic Rename Retry recovers transparently from transient EPERM / EACCES / EBUSY locks', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-ntfs-atomic-'));
  try {
    const targetFile = path.join(tmpDir, 'head.enc');
    let renameCalls = 0;
    const flakyFs = {
      ...fs,
      openSync: (...a) => fs.openSync(...a),
      writeFileSync: (...a) => fs.writeFileSync(...a),
      fsyncSync: (...a) => fs.fsyncSync(...a),
      closeSync: (...a) => fs.closeSync(...a),
      existsSync: (...a) => fs.existsSync(...a),
      unlinkSync: (...a) => fs.unlinkSync(...a),
      renameSync: (src, dst) => {
        renameCalls++;
        if (renameCalls <= 3) {
          const codes = ['EPERM', 'EBUSY', 'EACCES'];
          const err = new Error(`Simulated Windows Defender lock #${renameCalls}`);
          err.code = codes[renameCalls - 1];
          throw err;
        }
        return fs.renameSync(src, dst);
      }
    };

    const payload = Buffer.from('encrypted-archive-checkpoint-v400', 'utf8');
    writeAtomicSync(targetFile, payload, { retryDelaysMs: [1, 2, 4, 8], fsImpl: flakyFs });

    assert.strictEqual(renameCalls, 4, 'Must retry 3 transient NTFS locks and succeed on attempt 4');
    assert.strictEqual(fs.readFileSync(targetFile, 'utf8'), 'encrypted-archive-checkpoint-v400');

    // Verify no orphan .tmp files remain after writeAtomicSync
    const remaining = fs.readdirSync(tmpDir);
    assert.deepStrictEqual(remaining, ['head.enc']);

    // Verify sweepOrphanTempsSync cleans old .tmp files
    const staleTmp = path.join(tmpDir, 'head.enc.9999.deadbeef.tmp');
    fs.writeFileSync(staleTmp, 'orphan');
    const oldTime = new Date(Date.now() - 120000);
    fs.utimesSync(staleTmp, oldTime, oldTime);
    const swept = sweepOrphanTempsSync(tmpDir, { maxAgeMs: 60000 });
    assert.strictEqual(swept, 1);
    assert.strictEqual(fs.existsSync(staleTmp), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 1.2 — Universal A:–Z: Path Fact Extraction & Procedural Memory Generalization across all 26 drives', () => {
  // 1. ChatStore extractLearnedFacts must recognize E:\, F:\, G:\, Z:\ (not just C:\ and D:\)
  const factsE = extractLearnedFacts([{ role: 'user', text: 'Save the SEO audit report in E:\\FounderHub\\Reports\\2026' }], []);
  assert.ok(factsE.some(f => f.key === 'preferred_path' && f.value.includes('E:\\FounderHub\\Reports\\2026')));

  const factsZ = extractLearnedFacts([{ role: 'user', text: 'Check my archive folder at Z:\\Backups\\AI_Models' }], []);
  assert.ok(factsZ.some(f => f.key === 'preferred_path' && f.value.includes('Z:\\Backups\\AI_Models')));

  // 2. Procedural memory signature must normalize any drive A:–Z: to <disk_path>
  const sigC = normalizeGoalSignature('compile benchmark summary and save to C:\\Reports\\bench.pdf');
  const sigF = normalizeGoalSignature('compile benchmark summary and save to F:\\ClientWork\\bench.pdf');
  const sigQ = normalizeGoalSignature('compile benchmark summary and save to Q:\\Vault\\bench.pdf');
  assert.strictEqual(sigC, sigF);
  assert.strictEqual(sigF, sigQ);
  assert.ok(sigQ.includes('<disk_path>'));

  // 3. adaptProceduralRecipe must adapt save_to_disk across .pdf, .docx, .xlsx, and any A:–Z: drive path
  const recipes = recordSuccessfulWorkflow([], {
    goal: 'research AI SEO trends and save to D:\\Reports\\seo.txt',
    actions: [
      { kind: 'open', args: { url: 'https://www.google.com/search?q=ai+seo+trends' } },
      { kind: 'save_to_disk', args: { file_path: 'D:\\Reports\\seo.txt' } }
    ]
  });
  const matched = matchProceduralRecipe('repeat that workflow, but this time save to G:\\Executive\\technical-seo-2026.pdf', recipes);
  assert.ok(matched, 'Must match learned recipe');
  const adapted = adaptProceduralRecipe('repeat that workflow, but this time save to G:\\Executive\\technical-seo-2026.pdf', matched);
  assert.strictEqual(adapted.adapted, true);
  const saveStep = adapted.steps.find(s => s.action === 'save_to_disk');
  assert.strictEqual(saveStep.file_path, 'G:\\Executive\\technical-seo-2026.pdf');
});

test('Phase 1.3 — TTL ResourceLeaseManager auto-evicts expired leases and renews via heartbeat', () => {
  const mgr = new ResourceLeaseManager({ defaultTtlMs: 1000 });
  const t0 = 1_000_000;

  // Task 1 acquires write lock on physical_input at t0
  const l1 = mgr.acquire({ taskId: 'task-crashed', resource: 'physical_input', effect: 'write', now: t0 });
  assert.strictEqual(l1.acquired, true);

  // At t0 + 500ms, Task 2 is blocked
  const l2Blocked = mgr.acquire({ taskId: 'task-2', resource: 'physical_input', effect: 'write', now: t0 + 500 });
  assert.strictEqual(l2Blocked.acquired, false);
  assert.strictEqual(l2Blocked.holder, 'task-crashed');

  // At t0 + 1500ms (past 1000ms TTL), Task 1's stale lease is automatically evicted and Task 2 acquires it!
  const l2Acquired = mgr.acquire({ taskId: 'task-2', resource: 'physical_input', effect: 'write', now: t0 + 1500 });
  assert.strictEqual(l2Acquired.acquired, true);
  assert.strictEqual(l2Acquired.taskId, 'task-2');

  // Heartbeat extends Task 2's lease by another 1000ms from t0 + 2200ms -> expires at t0 + 3200ms
  const renewed = mgr.heartbeat('task-2', { now: t0 + 2200 });
  assert.strictEqual(renewed, true);
  assert.strictEqual(mgr.isWriteLocked('physical_input', { now: t0 + 2800 }), true);
  assert.strictEqual(mgr.isWriteLocked('physical_input', { now: t0 + 3500 }), false);
});

test('Phase 1.4 — SchedulerEngine re-entrant mutex prevents duplicate concurrent job execution and yields to foreground input lease', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-sched-mutex-'));
  try {
    const leaseMgr = new ResourceLeaseManager({ defaultTtlMs: 60000 });
    let activeExecutions = 0;
    let maxConcurrentExecutions = 0;
    let totalExecutions = 0;

    const slowExecutor = async () => {
      activeExecutions++;
      maxConcurrentExecutions = Math.max(maxConcurrentExecutions, activeExecutions);
      totalExecutions++;
      await new Promise(r => setTimeout(r, 60));
      activeExecutions--;
      return { ok: true, summary: 'Completed slow scheduled research' };
    };

    const now = Date.now();
    const engine = new SchedulerEngine({
      storageDir: tmpDir,
      executor: slowExecutor,
      leaseManager: leaseMgr
    });

    const job = engine.createJob({
      title: 'Slow Hourly Research',
      instruction: 'Research AI benchmarks',
      trigger_type: 'interval',
      interval_ms: 3600000,
      next_run_at: now - 1000
    });

    // 1. When foreground user holds physical_input write lease, tickDueJobs yields without running background jobs
    leaseMgr.acquire({ taskId: 'fg-user-voice', resource: 'physical_input', effect: 'write', now });
    const yieldedRuns = await engine.tickDueJobs({ nowMs: now });
    assert.strictEqual(yieldedRuns.length, 0);
    assert.strictEqual(totalExecutions, 0);
    leaseMgr.release('fg-user-voice');

    // 2. Fire 3 overlapping tickDueJobs calls simultaneously: only 1 execution may run!
    const [r1, r2, r3] = await Promise.all([
      engine.tickDueJobs({ nowMs: now }),
      engine.tickDueJobs({ nowMs: now + 10 }),
      engine.runJobNow(job.id, { nowMs: now + 20 })
    ]);

    assert.strictEqual(maxConcurrentExecutions, 1, 'Never allow concurrent duplicate runs of the same job');
    assert.strictEqual(totalExecutions, 1, 'Job must execute exactly once across overlapping ticks');
    assert.strictEqual(r1.length, 1);
    assert.strictEqual(r2.length, 0);
    assert.strictEqual(r3, null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 1.5 — RX 580 Constant num_ctx: 4096 + keep_alive: 30m Lock & GBNF ROUTER_JSON_SCHEMA Router', async () => {
  const capturedPayloads = [];
  const mockFetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    capturedPayloads.push({ url, body });
    if (body.format && body.format.properties && body.format.properties.execution_mode) {
      return {
        ok: true,
        json: async () => ({
          message: {
            content: JSON.stringify({
              execution_mode: 'multi_step_dag',
              requires_pc_or_browser_action: true,
              primary_skill_or_tool: 'close_explorer_folder',
              target_drive_or_path: 'E:\\Projects\\SEO',
              confidence: 0.97
            })
          }
        })
      };
    }
    return {
      ok: true,
      json: async () => ({
        message: {
          content: JSON.stringify({
            intent_class: 'live_web_research',
            clean_search_query: 'latest ollama vram benchmarks 2026',
            sub_queries: ['latest ollama vram benchmarks 2026'],
            confidence: 0.95
          })
        }
      })
    };
  };

  const frame = await understandTurnWithLLM({
    text: 'search latest ollama vram benchmarks 2026',
    history: [],
    fetchImpl: mockFetch,
    model: 'qwen3.5:9b-q4_K_M'
  });
  assert.strictEqual(frame.intent_class, 'live_web_research');
  assert.strictEqual(capturedPayloads[0].body.options.num_ctx, 4096, 'understandTurnWithLLM must lock num_ctx to 4096 (never 2048)');
  assert.strictEqual(capturedPayloads[0].body.keep_alive, '30m', 'Must set keep_alive to 30m');

  const route = await routeTurnWithGrammarSchema({
    text: 'Open E:\\Projects\\SEO, copy the summary to Desktop, and close E:\\Projects\\SEO',
    history: [],
    fetchImpl: mockFetch,
    model: 'qwen3.5:9b-q4_K_M'
  });
  assert.strictEqual(route.execution_mode, 'multi_step_dag');
  assert.strictEqual(route.requires_pc_or_browser_action, true);
  assert.strictEqual(route.target_drive_or_path, 'E:\\Projects\\SEO');
  assert.strictEqual(capturedPayloads[1].body.options.num_ctx, 4096);
  assert.strictEqual(capturedPayloads[1].body.keep_alive, '30m');
  assert.deepStrictEqual(capturedPayloads[1].body.format, ROUTER_JSON_SCHEMA);
});
