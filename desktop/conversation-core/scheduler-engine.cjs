// PC Voice Agent v0.97.0 — Phase 1: Durable Scheduled Tasking & Always-On Agent Cron Engine
// Implements the DB-GPT / APScheduler Dual-Write Persistent Job Store + ChatReplayRunner architecture:
// - Natural-language schedule parser ("in 30 minutes...", "every 2 hours...", "every day at 9:00 AM...", "list/pause/resume/delete schedule")
// - Persistent disk job store (scheduled-tasks.json) via NTFS-safe writeAtomicSync + run history ledger (scheduled-runs)
// - Re-entrant mutex (isTicking + inFlightJobIds) + foreground lease yielding + missed-job catch-up (misfire_grace_ms)

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeAtomicSync } = require('../ntfs-atomic.cjs');

function parseDurationToMs(amountStr = '', unitStr = '') {
  const num = parseFloat(amountStr) || 1;
  const u = String(unitStr || '').toLowerCase();
  if (/^sec/.test(u)) return Math.round(num * 1000);
  if (/^min/.test(u)) return Math.round(num * 60 * 1000);
  if (/^(?:hr|hour)/.test(u)) return Math.round(num * 3600 * 1000);
  if (/^day/.test(u)) return Math.round(num * 86400 * 1000);
  if (/^week/.test(u)) return Math.round(num * 7 * 86400 * 1000);
  return Math.round(num * 3600 * 1000);
}

function parseClockTimeTodayOrTomorrow(hourStr, minStr = '00', ampmStr = '', nowMs = Date.now(), forceTomorrow = false) {
  let hr = parseInt(hourStr, 10);
  const min = parseInt(minStr || '0', 10);
  const ampm = String(ampmStr || '').toLowerCase();
  if (ampm === 'pm' && hr < 12) hr += 12;
  if (ampm === 'am' && hr === 12) hr = 0;
  const d = new Date(nowMs);
  d.setSeconds(0, 0);
  d.setHours(hr, min, 0, 0);
  if (forceTomorrow || d.getTime() <= nowMs) {
    d.setDate(d.getDate() + 1);
  }
  return {
    nextRunAt: d.getTime(),
    dailyTime: `${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}`
  };
}

function isScheduleManagementOrCreationIntent(rawText = '') {
  const s = String(rawText || '').trim();
  if (!s) return false;
  if (/^(?:(?:can\s+(?:you|u)|please|ok(?:ay)?|now)\s+)*(?:list|show|view|check|what\s+are)\s+(?:my\s+|all\s+|the\s+|active\s+)?(?:scheduled\s+(?:tasks?|jobs?|routines?)|schedules?|reminders?|cron\s+jobs?)\b/i.test(s)) {
    return true;
  }
  if (/^(?:(?:can\s+(?:you|u)|please|ok(?:ay)?|now)\s+)*(?:pause|resume|enable|disable|delete|remove|cancel|stop|run|trigger)\s+(?:the\s+|my\s+)?(?:schedule|scheduled\s+(?:task|job|routine)|reminder)\b/i.test(s)) {
    return true;
  }
  if (/\b(?:schedule\s+(?:a\s+|an\s+|this\s+)?(?:task|job|routine|reminder|search|report|check)|remind\s+me\s+(?:in|every|at|tomorrow)\b|run\s+(?:this|a\s+task)\s+every\s+\d*\s*(?:seconds?|minutes?|hours?|days?|weeks?)|every\s+(?:\d+\s+)?(?:minutes?|hours?|days?|weeks?|morning|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+(?:at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+)?(?:please\s+)?(?:search|research|check|open|create|save|compile|run|take|record))\b/i.test(s)) {
    return true;
  }
  if (/^(?:(?:please|can\s+(?:you|u)|ok(?:ay)?)\s+)*in\s+\d+\s*(?:seconds?|minutes?|mins?|hours?|hrs?)\s*(?:,\s*|\s+please\s+|\s+to\s+|\s+)(?:search|research|check|open|create|save|compile|run|take|record|remind)\b/i.test(s)) {
    return true;
  }
  return false;
}

function parseNaturalScheduleCommand(rawText = '', nowMs = Date.now()) {
  const raw = String(rawText || '').trim();
  if (!raw) return null;

  // 1. List schedules
  if (/^(?:(?:can\s+(?:you|u)|please|ok(?:ay)?|now)\s+)*(?:list|show|view|check|what\s+are)\s+(?:my\s+|all\s+|the\s+|active\s+)?(?:scheduled\s+(?:tasks?|jobs?|routines?)|schedules?|reminders?|cron\s+jobs?)\b/i.test(raw)) {
    return { action: 'list' };
  }

  // 2. Pause / Resume / Delete / Run Now
  const manageMatch = /^(?:(?:can\s+(?:you|u)|please|ok(?:ay)?|now)\s+)*(pause|disable|resume|enable|delete|remove|cancel|stop|run|trigger)\s+(?:the\s+|my\s+)?(?:schedule|scheduled\s+(?:task|job|routine)|reminder)(?:\s+(?:id|named|called|for))?\s+['"]?([^'"?.!]+)['"]?(?:\s+now)?[?!.\s]*$/i.exec(raw);
  if (manageMatch) {
    const verb = manageMatch[1].toLowerCase();
    const target = manageMatch[2].replace(/\s+now$/i, '').trim();
    if (verb === 'pause' || verb === 'disable') return { action: 'pause', target };
    if (verb === 'resume' || verb === 'enable') return { action: 'resume', target };
    if (verb === 'delete' || verb === 'remove' || verb === 'cancel' || verb === 'stop') return { action: 'delete', target };
    if (verb === 'run' || verb === 'trigger') return { action: 'run_now', target };
  }

  // 3. Create Schedule: extract trigger (one_off delay, recurring interval, daily clock time, or startup) and instruction
  let triggerType = 'one_off';
  let intervalMs = 0;
  let nextRunAt = nowMs + 3600 * 1000;
  let cadenceLabel = 'once in 1 hour';
  let dailyTime = null;
  let instruction = raw;

  const relDelayMatch = /\bin\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\b/i.exec(raw);
  const everyIntervalMatch = /\bevery\s+(\d+(?:\.\d+)?)?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?)\b/i.exec(raw);
  const dailyClockMatch = /\b(?:(every\s+day|daily|every\s+morning|every\s+evening|tomorrow)\s+(?:at\s+)?|at\s+)(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(raw);

  if (dailyClockMatch && (dailyClockMatch[1] || dailyClockMatch[4])) {
    const prefix = String(dailyClockMatch[1] || '').toLowerCase();
    const isRecurringDaily = /every\s+day|daily|every\s+morning|every\s+evening/.test(prefix);
    const isTomorrow = /tomorrow/.test(prefix);
    const parsedClock = parseClockTimeTodayOrTomorrow(
      dailyClockMatch[2],
      dailyClockMatch[3] || '00',
      dailyClockMatch[4] || (prefix.includes('evening') ? 'pm' : 'am'),
      nowMs,
      isTomorrow
    );
    nextRunAt = parsedClock.nextRunAt;
    dailyTime = parsedClock.dailyTime;
    if (isRecurringDaily) {
      triggerType = 'daily_cron';
      intervalMs = 86400 * 1000;
      cadenceLabel = `daily at ${dailyTime}`;
    } else {
      triggerType = 'one_off';
      cadenceLabel = `${isTomorrow ? 'tomorrow' : 'today'} at ${dailyTime}`;
    }
    instruction = raw
      .replace(dailyClockMatch[0], ' ')
      .replace(/^(?:(?:please|can\s+(?:you|u)|ok(?:ay)?|now)\s+)*(?:schedule\s+(?:a\s+|an\s+)?(?:task|job|routine|reminder)\s*(?:to|for)?|remind\s+me\s*(?:to)?)\s*/i, '')
      .replace(/^\s*(?:to|and)\s+/i, '')
      .trim();
  } else if (everyIntervalMatch) {
    const amt = everyIntervalMatch[1] || '1';
    const unit = everyIntervalMatch[2];
    intervalMs = parseDurationToMs(amt, unit);
    triggerType = 'interval';
    nextRunAt = nowMs + intervalMs;
    cadenceLabel = `every ${amt} ${unit.toLowerCase()}`;
    instruction = raw
      .replace(everyIntervalMatch[0], ' ')
      .replace(/^(?:(?:please|can\s+(?:you|u)|ok(?:ay)?|now)\s+)*(?:schedule\s+(?:a\s+|an\s+)?(?:recurring\s+)?(?:task|job|routine|reminder)\s*(?:to|for)?|run\s+(?:a\s+task|this)\s*(?:to)?)\s*/i, '')
      .replace(/^\s*(?:to|and)\s+/i, '')
      .trim();
  } else if (relDelayMatch) {
    const amt = relDelayMatch[1];
    const unit = relDelayMatch[2];
    const delayMs = parseDurationToMs(amt, unit);
    triggerType = 'one_off';
    intervalMs = 0;
    nextRunAt = nowMs + delayMs;
    cadenceLabel = `once in ${amt} ${unit.toLowerCase()}`;
    instruction = raw
      .replace(relDelayMatch[0], ' ')
      .replace(/^(?:(?:please|can\s+(?:you|u)|ok(?:ay)?|now)\s+)*(?:schedule\s+(?:a\s+|an\s+)?(?:task|job|routine|reminder)\s*(?:to|for)?|remind\s+me\s*(?:to)?)\s*/i, '')
      .replace(/^\s*[,:-]?\s*(?:please\s+)?(?:to\s+)?/i, '')
      .trim();
  } else if (/\b(?:on\s+startup|when\s+(?:the\s+)?app\s+starts)\b/i.test(raw)) {
    triggerType = 'startup';
    nextRunAt = nowMs;
    cadenceLabel = 'on app startup';
    instruction = raw
      .replace(/\b(?:on\s+startup|when\s+(?:the\s+)?app\s+starts)\b/i, ' ')
      .replace(/^(?:(?:please|can\s+(?:you|u)|ok(?:ay)?|now)\s+)*(?:schedule\s+(?:a\s+|an\s+)?(?:task|job|routine)\s*(?:to|for)?)\s*/i, '')
      .trim();
  } else {
    instruction = raw
      .replace(/^(?:(?:please|can\s+(?:you|u)|ok(?:ay)?|now)\s+)*(?:schedule\s+(?:a\s+|an\s+)?(?:task|job|routine|reminder)\s*(?:to|for)?|remind\s+me\s*(?:to)?)\s*/i, '')
      .trim();
  }

  instruction = instruction.replace(/\s+/g, ' ').replace(/^[,\s]+|[.\s]+$/g, '').trim() || raw;
  const titleWords = instruction.split(/\s+/).slice(0, 7).join(' ');
  const title = titleWords.charAt(0).toUpperCase() + titleWords.slice(1);

  return {
    action: 'create',
    title: title.slice(0, 90) || 'Scheduled Agent Task',
    instruction,
    trigger_type: triggerType,
    interval_ms: intervalMs,
    daily_time: dailyTime,
    cadence_label: cadenceLabel,
    next_run_at: nextRunAt
  };
}

class SchedulerEngine {
  constructor({ storageDir = '', executor = null, leaseManager = null, misfireGraceMs = 12 * 3600 * 1000 } = {}) {
    this.storageDir = storageDir || path.join(process.cwd(), 'runtime-data');
    this.filePath = path.join(this.storageDir, 'scheduled-tasks.json');
    this.executor = executor;
    this.leaseManager = leaseManager;
    this.misfireGraceMs = misfireGraceMs;
    this.timer = null;
    this.isTicking = false;
    this.inFlightJobIds = new Set();
    this._ensureLoaded();
  }

  _ensureLoaded() {
    try {
      fs.mkdirSync(this.storageDir, { recursive: true });
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        this.jobs = Array.isArray(parsed.jobs) ? parsed.jobs : [];
        this.runs = Array.isArray(parsed.runs) ? parsed.runs : [];
        this.occurrences = (parsed.occurrences && typeof parsed.occurrences === 'object') ? parsed.occurrences : {};
        return;
      }
    } catch {}
    this.jobs = [];
    this.runs = [];
    this.occurrences = {};
  }

  _save() {
    try {
      fs.mkdirSync(this.storageDir, { recursive: true });
      const payload = Buffer.from(
        JSON.stringify({
          version: '5.11.0',
          updated_at: Date.now(),
          jobs: this.jobs,
          runs: this.runs.slice(-200),
          occurrences: this.occurrences || {}
        }, null, 2),
        'utf8'
      );
      writeAtomicSync(this.filePath, payload, { mode: 0o600 });
    } catch {}
  }

  createJob({
    title = 'Scheduled Agent Task',
    instruction = '',
    trigger_type = 'one_off',
    interval_ms = 0,
    daily_time = null,
    cadence_label = 'once',
    next_run_at = Date.now() + 3600 * 1000,
    chat_id = 'default'
  } = {}) {
    this._ensureLoaded();
    const id = 'sched-' + crypto.randomBytes(4).toString('hex');
    const now = Date.now();
    const job = {
      id,
      title: String(title || instruction || 'Scheduled Task').slice(0, 120),
      instruction: String(instruction || title).slice(0, 4000),
      trigger_type,
      interval_ms: Number(interval_ms) || 0,
      daily_time: daily_time || null,
      cadence_label: String(cadence_label || trigger_type),
      status: 'active',
      enabled: true,
      chat_id,
      created_at: now,
      next_run_at: Number(next_run_at) || (now + 3600 * 1000),
      last_run_at: null,
      last_status: 'scheduled',
      run_count: 0
    };
    this.jobs.push(job);
    this._save();
    return job;
  }

  listJobs({ includeCompleted = true } = {}) {
    this._ensureLoaded();
    return includeCompleted ? [...this.jobs] : this.jobs.filter(j => j.status !== 'completed');
  }

  findJob(target = '') {
    this._ensureLoaded();
    const q = String(target || '').trim().toLowerCase();
    if (!q) return this.jobs[this.jobs.length - 1] || null;
    return (
      this.jobs.find(j => j.id.toLowerCase() === q) ||
      this.jobs.find(j => j.title.toLowerCase().includes(q) || j.instruction.toLowerCase().includes(q)) ||
      (/\b(?:last|latest|recent|it|that)\b/.test(q) ? this.jobs[this.jobs.length - 1] : null)
    );
  }

  pauseJob(target = '') {
    const job = this.findJob(target);
    if (!job) return null;
    job.status = 'paused';
    job.enabled = false;
    this._save();
    return job;
  }

  resumeJob(target = '', nowMs = Date.now()) {
    const job = this.findJob(target);
    if (!job) return null;
    job.status = 'active';
    job.enabled = true;
    if (job.next_run_at <= nowMs) {
      job.next_run_at = nowMs + (job.interval_ms > 0 ? job.interval_ms : 60 * 1000);
    }
    this._save();
    return job;
  }

  deleteJob(target = '') {
    this._ensureLoaded();
    const job = this.findJob(target);
    if (!job) return null;
    this.jobs = this.jobs.filter(j => j.id !== job.id);
    this._save();
    return job;
  }

  getJobWorkspace(jobOrId) {
    const job = typeof jobOrId === 'object' && jobOrId?.id ? jobOrId : this.findJob(jobOrId);
    const jid = job ? job.id : String(jobOrId || 'default');
    const dir = path.join(this.storageDir, 'job-workspaces', jid);
    fs.mkdirSync(dir, { recursive: true });
    return {
      job_id: jid,
      output_dir: dir,
      focus_namespace: `job:${jid}:${job?.chat_id || 'default'}`
    };
  }

  reconcileInterruptedOccurrences() {
    this._ensureLoaded();
    const reconciled = [];
    for (const [occId, occ] of Object.entries(this.occurrences || {})) {
      if (occ.status !== 'claimed' && occ.status !== 'in_progress') continue;
      if (occ.expected_artifact_path && fs.existsSync(occ.expected_artifact_path)) {
        const diskBytes = fs.readFileSync(occ.expected_artifact_path);
        const diskHash = crypto.createHash('sha256').update(diskBytes).digest('hex');
        if (!occ.expected_sha256 || diskHash === occ.expected_sha256) {
          occ.status = 'completed';
          occ.reconciled = 'verified_after_crash';
          occ.observed_sha256 = diskHash;
          const job = this.jobs.find(j => j.id === occ.job_id) || null;
          if (job) {
            job.last_status = 'completed';
            job.run_count = (job.run_count || 0) + 1;
            if (job.trigger_type === 'one_off') {
              job.status = 'completed';
              job.enabled = false;
              job.next_run_at = null;
            }
          }
          reconciled.push({ occurrence_id: occId, status: 'completed', action: 'committed_existing_artifact' });
        } else {
          occ.status = 'conflict';
          occ.reconciled = 'hash_mismatch_conflict';
          occ.observed_sha256 = diskHash;
          reconciled.push({ occurrence_id: occId, status: 'conflict', action: 'flagged_hash_mismatch' });
        }
      } else {
        occ.status = 'ready_for_retry';
        occ.reconciled = 'crash_before_write_retryable';
        reconciled.push({ occurrence_id: occId, status: 'ready_for_retry', action: 'unlocked_for_retry' });
      }
    }
    this._save();
    return reconciled;
  }

  async runJobNow(targetOrId = '', { executor = null, nowMs = Date.now(), scheduledSlotMs = null, expectedArtifactPath = '', expectedSha256 = '' } = {}) {
    this._ensureLoaded();
    const job = typeof targetOrId === 'object' && targetOrId?.id ? targetOrId : this.findJob(targetOrId);
    if (!job) return null;
    if (this.inFlightJobIds.has(job.id)) {
      return null;
    }

    const slotTime = Number.isFinite(scheduledSlotMs) ? scheduledSlotMs : (job.next_run_at || nowMs);
    const occurrenceId = `${job.id}@${slotTime}`;
    const existingOcc = this.occurrences[occurrenceId];
    if (existingOcc && existingOcc.status === 'completed') {
      // Duplicate wakeup for an already-completed occurrence -> never re-execute!
      return null;
    }

    const execFn = executor || this.executor;
    const workspace = this.getJobWorkspace(job);

    // Phase 5 (v5.11.0): Missing executor / worker MUST be marked 'blocked' (NEVER falsely 'completed'!)
    if (typeof execFn !== 'function') {
      const blockedRun = {
        run_id: 'run-' + crypto.randomBytes(4).toString('hex'),
        occurrence_id: occurrenceId,
        job_id: job.id,
        title: job.title,
        instruction: job.instruction,
        started_at: nowMs,
        finished_at: Date.now(),
        status: 'blocked',
        executed: false,
        summary: `Blocked scheduled task "${job.title}": no active worker/executor is connected to run this occurrence.`
      };
      this.occurrences[occurrenceId] = {
        occurrence_id: occurrenceId,
        job_id: job.id,
        slot_time: slotTime,
        status: 'blocked',
        updated_at: nowMs
      };
      job.last_run_at = nowMs;
      job.last_status = 'blocked';
      job.status = 'blocked';
      this.runs.push(blockedRun);
      this._save();
      return { job, run: blockedRun };
    }

    this.inFlightJobIds.add(job.id);
    const runId = 'run-' + crypto.randomBytes(4).toString('hex');
    const startedAt = nowMs;

    // Claim occurrence before side-effect for crash-after-write vs crash-before-write reconciliation
    this.occurrences[occurrenceId] = {
      occurrence_id: occurrenceId,
      job_id: job.id,
      run_id: runId,
      slot_time: slotTime,
      status: 'claimed',
      expected_artifact_path: expectedArtifactPath || '',
      expected_sha256: expectedSha256 || '',
      claimed_at: startedAt
    };
    this._save();

    let status = 'completed';
    let summary = `Executed scheduled task: "${job.instruction}"`;
    try {
      const res = await execFn(job, { occurrenceId, workspace, runId });
      summary = String(res?.reply || res?.assistant_reply || res?.summary || summary).slice(0, 1200);
      if (res?.status === 'failed' || res?.ok === false) status = 'failed';
      else if (res?.status === 'blocked') status = 'blocked';
    } catch (err) {
      status = 'failed';
      summary = `Scheduled task error: ${String(err?.message || err)}`;
    } finally {
      this.inFlightJobIds.delete(job.id);
    }

    this.occurrences[occurrenceId].status = status;
    this.occurrences[occurrenceId].finished_at = Date.now();
    job.last_run_at = startedAt;
    job.last_status = status;
    job.output_dir = workspace.output_dir;
    job.focus_namespace = workspace.focus_namespace;
    if (status === 'completed') {
      job.run_count = (job.run_count || 0) + 1;
      if (job.trigger_type === 'interval' && job.interval_ms > 0) {
        job.next_run_at = startedAt + job.interval_ms;
        job.status = 'active';
      } else if (job.trigger_type === 'daily_cron') {
        job.next_run_at = startedAt + 86400 * 1000;
        job.status = 'active';
      } else {
        job.status = 'completed';
        job.enabled = false;
        job.next_run_at = null;
      }
    } else if (status === 'blocked') {
      job.status = 'blocked';
    }
    const runRecord = {
      run_id: runId,
      occurrence_id: occurrenceId,
      job_id: job.id,
      title: job.title,
      instruction: job.instruction,
      output_dir: workspace.output_dir,
      focus_namespace: workspace.focus_namespace,
      started_at: startedAt,
      finished_at: Date.now(),
      status,
      executed: status === 'completed',
      summary
    };
    this.runs.push(runRecord);
    this._save();
    return { job, run: runRecord };
  }

  async tickDueJobs({ nowMs = Date.now(), executor = null, isStartup = false } = {}) {
    if (this.isTicking) return [];
    this.isTicking = true;
    try {
      if (this.leaseManager && typeof this.leaseManager.isWriteLocked === 'function' && this.leaseManager.isWriteLocked('physical_input', { now: nowMs })) {
        return [];
      }
      this._ensureLoaded();
      const dueJobs = this.jobs.filter(j => {
        if (!j.enabled || j.status !== 'active' || this.inFlightJobIds.has(j.id)) return false;
        if (isStartup && j.trigger_type === 'startup') return true;
        if (!j.next_run_at) return false;
        if (nowMs >= j.next_run_at) {
          const lateness = nowMs - j.next_run_at;
          return lateness <= this.misfireGraceMs;
        }
        return false;
      });
      const executed = [];
      for (const job of dueJobs) {
        const slotMs = job.next_run_at || nowMs;
        const out = await this.runJobNow(job, { executor, nowMs, scheduledSlotMs: slotMs });
        if (out) executed.push(out);
      }
      return executed;
    } finally {
      this.isTicking = false;
    }
  }

  startBackgroundLoop(intervalMs = 15000) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tickDueJobs().catch(() => {});
    }, intervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  stopBackgroundLoop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  formatJobConfirmationMarkdown(result = {}) {
    const act = result.action;
    if (act === 'create' && result.job) {
      const j = result.job;
      const nextStr = j.next_run_at ? new Date(j.next_run_at).toLocaleString() : 'On startup';
      return [
        `I have scheduled your autonomous task **${j.title}** (\`${j.id}\`) and saved it to the persistent scheduler store.`,
        '',
        `- **Task Instruction**: \`${j.instruction}\``,
        `- **Cadence / Trigger**: **${j.cadence_label}** (\`${j.trigger_type}\`)`,
        `- **Next Scheduled Execution**: \`${nextStr}\``,
        `- **Status**: **Active & Persisted** (survives app restarts with missed-run catch-up)`,
        '',
        `You can say **"list my scheduled tasks"**, **"run schedule ${j.id} now"**, **"pause schedule ${j.id}"**, or **"delete schedule ${j.id}"** anytime.`
      ].join('\n');
    }
    if (act === 'list') {
      const jobs = Array.isArray(result.jobs) ? result.jobs : [];
      if (!jobs.length) {
        return 'You currently have **no scheduled tasks**. You can create one anytime—for example: *"Schedule a task in 30 minutes to research the latest AI model benchmarks and save a PDF report"* or *"Every day at 9:00 AM compile a morning tech briefing"*.';
      }
      const rows = jobs.map((j, i) => {
        const nextStr = j.next_run_at ? new Date(j.next_run_at).toISOString().replace('T', ' ').slice(0, 16) : '—';
        return `| ${i + 1} | \`${j.id}\` | **${j.title}** | ${j.cadence_label} | **${j.status.toUpperCase()}** | \`${nextStr}\` | ${j.run_count || 0} |`;
      });
      return [
        `### Active & Persisted Scheduled Tasks (${jobs.length})`,
        '',
        '| # | Schedule ID | Task Title | Cadence | Status | Next Run | Runs |',
        '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
        ...rows
      ].join('\n');
    }
    if (act === 'pause' && result.job) {
      return `I have **paused** your scheduled task **${result.job.title}** (\`${result.job.id}\`). Say **"resume schedule ${result.job.id}"** whenever you'd like to re-enable it.`;
    }
    if (act === 'resume' && result.job) {
      return `I have **resumed** your scheduled task **${result.job.title}** (\`${result.job.id}\`). Its next execution is scheduled for \`${new Date(result.job.next_run_at).toLocaleString()}\`.`;
    }
    if (act === 'delete' && result.job) {
      return `I have **deleted** the scheduled task **${result.job.title}** (\`${result.job.id}\`) from your persistent schedule store.`;
    }
    if (act === 'run_now' && result.run) {
      return [
        `I executed your scheduled task **${result.job.title}** (\`${result.job.id}\`) immediately:`,
        '',
        `- **Run ID**: \`${result.run.run_id}\` (**${result.run.status.toUpperCase()}**)`,
        `- **Execution Output**: ${result.run.summary}`
      ].join('\n');
    }
    return 'I could not find a matching scheduled task. Say **"list my scheduled tasks"** to view all active schedules.';
  }
}

module.exports = {
  parseDurationToMs,
  isScheduleManagementOrCreationIntent,
  parseNaturalScheduleCommand,
  SchedulerEngine
};
