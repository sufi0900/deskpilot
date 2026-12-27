'use strict';

// Phase 1 (Report #09): Windows 11 NTFS Self-Healing Atomic File Replacement Engine
// Resolves transient EPERM / EACCES / EBUSY rename collisions caused by Windows Defender
// minifilter (WdFilter.sys / MsMpEng.exe), Windows Search Indexer, or concurrent status reads.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const RETRYABLE_NTFS_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const DEFAULT_BACKOFF_MS = Object.freeze([4, 8, 16, 32, 64, 128]);
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  const waitMs = Number(ms) || 0;
  if (waitMs <= 0) return;
  try {
    Atomics.wait(SLEEP_BUFFER, 0, 0, waitMs);
  } catch {
    const end = Date.now() + waitMs;
    while (Date.now() < end) {
      // Fallback busy wait if Atomics.wait is restricted
    }
  }
}

function renameWithNtfsRetrySync(tempPath, targetPath, { retryDelaysMs = DEFAULT_BACKOFF_MS, fsImpl = fs } = {}) {
  const delays = Array.isArray(retryDelaysMs) ? retryDelaysMs : DEFAULT_BACKOFF_MS;
  let lastErr = null;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      fsImpl.renameSync(tempPath, targetPath);
      return { ok: true, attempts: attempt + 1 };
    } catch (err) {
      lastErr = err;
      if (!RETRYABLE_NTFS_CODES.has(err?.code) || attempt === delays.length) {
        break;
      }
      sleepSync(delays[attempt]);
    }
  }
  throw lastErr;
}

function writeAtomicSync(targetPath, bytes, { immutable = false, mode = 0o600, retryDelaysMs = DEFAULT_BACKOFF_MS, fsImpl = fs } = {}) {
  try { fsImpl.mkdirSync(path.dirname(targetPath), { recursive: true }); } catch {}
  const payload = (bytes !== null && typeof bytes === 'object' && !Buffer.isBuffer(bytes) && !(bytes instanceof Uint8Array))
    ? JSON.stringify(bytes, null, 2)
    : bytes;
  const tempPath = `${targetPath}.${process.pid}.${crypto.randomBytes(8).toString('hex')}.tmp`;
  let fd = null;
  try {
    fd = fsImpl.openSync(tempPath, 'wx', mode);
    fsImpl.writeFileSync(fd, payload);
    fsImpl.fsyncSync(fd);
    fsImpl.closeSync(fd);
    fd = null;

    if (immutable) {
      try {
        fsImpl.linkSync(tempPath, targetPath);
        try { fsImpl.unlinkSync(tempPath); } catch {}
        return;
      } catch (linkErr) {
        if (!fsImpl.existsSync(targetPath) && ['ENOSYS', 'EPERM', 'EXDEV', 'EINVAL'].includes(linkErr?.code)) {
          renameWithNtfsRetrySync(tempPath, targetPath, { retryDelaysMs, fsImpl });
          return;
        }
        throw linkErr;
      }
    }

    renameWithNtfsRetrySync(tempPath, targetPath, { retryDelaysMs, fsImpl });
  } finally {
    if (fd !== null && fd !== undefined) {
      try { fsImpl.closeSync(fd); } catch {}
    }
    try {
      if (fsImpl.existsSync(tempPath)) fsImpl.unlinkSync(tempPath);
    } catch {}
  }
}

function sweepOrphanTempsSync(dirPath, { maxAgeMs = 60000, fsImpl = fs } = {}) {
  if (!dirPath || !fsImpl.existsSync(dirPath)) return 0;
  let swept = 0;
  const now = Date.now();
  let entries = [];
  try {
    entries = fsImpl.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      swept += sweepOrphanTempsSync(full, { maxAgeMs, fsImpl });
    } else if (entry.isFile() && entry.name.endsWith('.tmp')) {
      try {
        const stat = fsImpl.lstatSync(full);
        if (now - stat.mtimeMs >= maxAgeMs) {
          fsImpl.unlinkSync(full);
          swept++;
        }
      } catch {}
    }
  }
  return swept;
}

module.exports = {
  RETRYABLE_NTFS_CODES,
  DEFAULT_BACKOFF_MS,
  sleepSync,
  renameWithNtfsRetrySync,
  writeAtomicSync,
  sweepOrphanTempsSync
};
