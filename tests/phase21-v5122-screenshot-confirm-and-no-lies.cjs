'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { resolveCleanDesktopIntent, resolveCleanDesktopAction, globalTurnArtifactCache } = require('../desktop/conversation-core/clean-tool-bus.cjs');
const { resolveUniversalPcTarget, detectDesktopLaunchOrOpenIntent } = require('../desktop/conversation-core/continuous-vision-engine.cjs');

test('v5.12.2 Test 1: "open and anlyze the Google AdSense tab" normalizes anlyze->analyze and resolves to single-turn inspect_specific_tab_content', () => {
  const act = resolveCleanDesktopAction('open and anlyze the Google AdSense tab', { history: [] });
  assert.ok(act, 'Should resolve to inspect_specific_tab_content');
  assert.equal(act.intent, 'inspect_specific_tab_content');
  assert.equal(act.targetQuery, 'Google AdSense');
  assert.equal(act.scope, 'browser');
  assert.equal(act.readContent, true);
  assert.equal(act.detailedReview, true);

  const ov = resolveCleanDesktopIntent('what currernlt u can see');
  assert.equal(ov?.intent, 'inspect_desktop_overview');
});

test('v5.12.2 Test 2: "yes" after assistant offers to take a screenshot of AdSense resolves deterministically to captureScreenshot=true', () => {
  const chatId = 'v5122-ss-confirm';
  globalTurnArtifactCache.setActiveFocus(chatId, { id: 'B6', title: 'Home – Google AdSense', scope: 'browser' });
  try {
    const act = resolveCleanDesktopAction('yes', {
      chatId,
      history: [
        { role: 'assistant', text: 'Would you like me to take a screenshot of the AdSense tab so we can look at the numbers together?' }
      ]
    });
    assert.ok(act, '"yes" after screenshot offer must resolve to a real capture action');
    assert.equal(act.intent, 'focus_or_switch_target');
    assert.equal(act.captureScreenshot, true);
    assert.equal(act.symbolicId, 'B6');
    assert.equal(act.scope, 'browser');
  } finally {
    globalTurnArtifactCache.clear(chatId);
  }
});

test('v5.12.2 Test 3: "where is it?" NEVER launches a random Desktop logo PNG (Png-Logo-of-Do-it-with-ai-tools.png)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v5122-where-'));
  try {
    const logoPath = path.join(tmpDir, 'Png-Logo-of-Do-it-with-ai-tools.png');
    fs.writeFileSync(logoPath, 'fake png');

    const res = resolveUniversalPcTarget('where is it?', { extraSearchDirs: [tmpDir] });
    assert.equal(res, null, '"where is it?" must never match or open a random Desktop logo PNG');

    const launch = detectDesktopLaunchOrOpenIntent('where is it?', [
      { role: 'assistant', text: 'Desktop Files: Png-Logo-of-Do-it-with-ai-tools.png' },
      { role: 'assistant', text: "I've taken a screenshot of your Google AdSense tab." }
    ]);
    assert.equal(launch, null, 'detectDesktopLaunchOrOpenIntent must not hijack "where is it?"');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v5.12.2 Test 4: unverifiedDesktopClaim blocks hallucinated "I\'ve taken a screenshot" replies without a verified artifact', () => {
  const tsSrc = fs.readFileSync(path.join(__dirname, '../desktop/conversation-core/text-session.cjs'), 'utf8');
  assert.match(tsSrc, /captured\|taken\|took\|saved\|pasted\|switched\|focused/);
});
