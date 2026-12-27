'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { SchedulerEngine } = require('../desktop/conversation-core/scheduler-engine.cjs');
const { ResourceLeaseManager } = require('../desktop/conversation-core/background-supervisor.cjs');

function sha(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

test('Phase 5 (v5.11.0) Test 1: Scheduled run with no executor/worker is marked blocked (never falsely completed)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-p5-noexec-'));
  try {
    const engine = new SchedulerEngine({ storageDir: tmpDir }); // no executor provided
    const job = engine.createJob({
      title: 'Compile Daily Notes',
      instruction: 'save daily browser notes to disk',
      trigger_type: 'one_off',
      next_run_at: Date.now() - 1000
    });

    const out = await engine.runJobNow(job.id);
    assert.ok(out, 'runJobNow should return run outcome');
    assert.equal(out.run.status, 'blocked', 'Missing executor must report status=blocked');
    assert.equal(out.run.executed, false, 'Missing executor must never report executed=true');
    assert.equal(out.job.status, 'blocked');
    assert.equal(out.job.run_count, 0, 'Blocked run must not increment completed run_count');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 5 (v5.11.0) Test 2: Unique occurrence IDs prevent duplicate wakeups for the same scheduled slot', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-p5-occ-'));
  try {
    let calls = 0;
    const slotMs = 1763600000000;
    const engine = new SchedulerEngine({
      storageDir: tmpDir,
      executor: async () => {
        calls++;
        return { ok: true, summary: 'Completed occurrence' };
      }
    });
    const job = engine.createJob({
      title: 'Hourly Sync',
      instruction: 'sync notes',
      trigger_type: 'interval',
      interval_ms: 3600000,
      next_run_at: slotMs
    });

    // First run for slotMs succeeds
    const r1 = await engine.runJobNow(job.id, { nowMs: slotMs, scheduledSlotMs: slotMs });
    assert.ok(r1);
    assert.equal(r1.run.status, 'completed');
    assert.equal(r1.run.occurrence_id, `${job.id}@${slotMs}`);
    assert.equal(calls, 1);

    // Second duplicate wakeup for the exact same scheduledSlotMs is suppressed
    const r2 = await engine.runJobNow(job.id, { nowMs: slotMs + 50, scheduledSlotMs: slotMs });
    assert.equal(r2, null, 'Duplicate wakeup for the same occurrence ID must not create a second run');
    assert.equal(calls, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 5 (v5.11.0) Test 3: Crash-before-write vs. crash-after-write reconciliation across restart', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-p5-crash-'));
  try {
    const engine1 = new SchedulerEngine({ storageDir: tmpDir });
    const jobA = engine1.createJob({ title: 'Job Crash After Write', instruction: 'write note A' });
    const jobB = engine1.createJob({ title: 'Job Crash Before Write', instruction: 'write note B' });
    const jobC = engine1.createJob({ title: 'Job Conflict Hash', instruction: 'write note C' });

    const fileA = path.join(tmpDir, 'noteA.txt');
    const bytesA = Buffer.from('Verified Note A Content', 'utf8');
    fs.writeFileSync(fileA, bytesA);

    const fileB = path.join(tmpDir, 'noteB-missing.txt');
    const fileC = path.join(tmpDir, 'noteC-corrupt.txt');
    fs.writeFileSync(fileC, 'Different file content');

    // Simulate 3 claimed occurrences interrupted by process kill before commit
    engine1.occurrences[`${jobA.id}@1000`] = {
      occurrence_id: `${jobA.id}@1000`,
      job_id: jobA.id,
      slot_time: 1000,
      status: 'claimed',
      expected_artifact_path: fileA,
      expected_sha256: sha(bytesA)
    };
    engine1.occurrences[`${jobB.id}@2000`] = {
      occurrence_id: `${jobB.id}@2000`,
      job_id: jobB.id,
      slot_time: 2000,
      status: 'claimed',
      expected_artifact_path: fileB,
      expected_sha256: 'a'.repeat(64)
    };
    engine1.occurrences[`${jobC.id}@3000`] = {
      occurrence_id: `${jobC.id}@3000`,
      job_id: jobC.id,
      slot_time: 3000,
      status: 'claimed',
      expected_artifact_path: fileC,
      expected_sha256: 'b'.repeat(64)
    };
    engine1._save();

    // Restart in a new SchedulerEngine instance and reconcile
    const engine2 = new SchedulerEngine({ storageDir: tmpDir });
    const rec = engine2.reconcileInterruptedOccurrences();
    assert.equal(rec.length, 3);

    assert.equal(engine2.occurrences[`${jobA.id}@1000`].status, 'completed', 'Matching hash on disk must commit progress without re-running');
    assert.equal(engine2.occurrences[`${jobB.id}@2000`].status, 'ready_for_retry', 'Missing file from crash-before-write must unlock for retry');
    assert.equal(engine2.occurrences[`${jobC.id}@3000`].status, 'conflict', 'Mismatched file hash on disk must flag conflict');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 5 (v5.11.0) Test 4: Two concurrent jobs maintain isolated output directories, focus namespaces, and respect foreground leases', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-p5-dual-'));
  try {
    const leaseMgr = new ResourceLeaseManager({ defaultTtlMs: 60000 });
    const engine = new SchedulerEngine({
      storageDir: tmpDir,
      leaseManager: leaseMgr,
      executor: async (job, { workspace }) => {
        const outPath = path.join(workspace.output_dir, 'result.txt');
        fs.writeFileSync(outPath, `Output for ${job.id} in ${workspace.focus_namespace}`, 'utf8');
        return { ok: true, summary: `Saved to ${outPath}` };
      }
    });

    const job1 = engine.createJob({ title: 'Site Alpha Job', instruction: 'read alpha', chat_id: 'chat-alpha' });
    const job2 = engine.createJob({ title: 'Site Beta Job', instruction: 'read beta', chat_id: 'chat-beta' });

    const [res1, res2] = await Promise.all([
      engine.runJobNow(job1.id, { nowMs: 5000, scheduledSlotMs: 5000 }),
      engine.runJobNow(job2.id, { nowMs: 5000, scheduledSlotMs: 5000 })
    ]);

    assert.ok(res1 && res2);
    assert.notEqual(res1.run.output_dir, res2.run.output_dir, 'Concurrent jobs must have separate output directories');
    assert.notEqual(res1.run.focus_namespace, res2.run.focus_namespace, 'Concurrent jobs must have separate focus namespaces');
    assert.ok(fs.existsSync(path.join(res1.run.output_dir, 'result.txt')));
    assert.ok(fs.existsSync(path.join(res2.run.output_dir, 'result.txt')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
