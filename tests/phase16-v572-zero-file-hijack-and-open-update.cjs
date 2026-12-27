'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { resolveUniversalPcTarget, detectDesktopLaunchOrOpenIntent } = require('../desktop/conversation-core/continuous-vision-engine.cjs');
const { resolveCleanDesktopIntent, resolveCleanDesktopAction } = require('../desktop/conversation-core/clean-tool-bus.cjs');

test('v5.7.2: "open the Google Analytics and tell me update" NEVER hijacks an unrelated disk zip file (diwat-78-tools-and-extension-update.zip)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v572-'));
  try {
    const zipPath = path.join(tmpDir, 'diwat-78-tools-and-extension-update.zip');
    fs.writeFileSync(zipPath, 'fake zip');

    const res = resolveUniversalPcTarget('open the Google Analytics and tell me update', {
      extraSearchDirs: [tmpDir]
    });
    assert.equal(res, null, 'Non-file open command must NEVER match or launch a random disk .zip file');

    const launchIntent = detectDesktopLaunchOrOpenIntent('open the Google Analytics and tell me update', []);
    assert.equal(launchIntent, null, 'detectDesktopLaunchOrOpenIntent must NOT hijack non-file web/tab commands');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v5.7.2: "open the Google Analytics and tell me update" resolves cleanly to browser tab switch + live content read', () => {
  const act = resolveCleanDesktopAction('open the Google Analytics and tell me update', { history: [] });
  assert.ok(act, 'Should resolve to a clean desktop action');
  assert.equal(act.intent, 'focus_or_switch_target');
  assert.equal(act.targetQuery, 'Google Analytics');
  assert.equal(act.scope, 'browser');
  assert.equal(act.readContent, true);
  assert.equal(act.detailedReview, true);
});

test('v5.7.2: explicit disk file open still works accurately without matching unrelated filler words', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v572-file-'));
  try {
    const targetZip = path.join(tmpDir, 'diwat-78-tools-and-extension-update.zip');
    fs.writeFileSync(targetZip, 'fake zip');

    // Explicit file request mentioning the actual file name still resolves
    const okMatch = resolveUniversalPcTarget('open diwat-78-tools-and-extension-update.zip', {
      extraSearchDirs: [tmpDir]
    });
    assert.ok(okMatch && okMatch.targetPath === targetZip, 'Explicit filename open should still resolve cleanly');

    // Unrelated subject + "file" + "update" must NOT match the zip on just filler words
    const badMatch = resolveUniversalPcTarget('open the Google Analytics file and tell me update', {
      extraSearchDirs: [tmpDir]
    });
    assert.equal(badMatch, null, 'Unrelated subject with filler words must not match unrelated zip file');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v5.7.2: typo "what cna u see" normalizes cna->can and hits instant desktop overview fast path', () => {
  const intent = resolveCleanDesktopIntent('what cna u see');
  assert.ok(intent, 'Should resolve to desktop overview');
  assert.equal(intent.intent, 'inspect_desktop_overview');
});
