'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const {
  resolveCleanDesktopIntent,
  resolveCleanDesktopAction,
  executeCleanDesktopAction,
  classifyAndNarratePageState,
  globalTurnArtifactCache
} = require('../desktop/conversation-core/clean-tool-bus.cjs');
const { decomposeIntoMicroStepQueue } = require('../desktop/conversation-core/chunked-task-queue-engine.cjs');

const ROOT = path.resolve(__dirname, '..');

test('v5.4.0 Test 1 (Transcript Replay): "how many browsers tabs are opened" and "list browser tbas" return full browser inventory with empty filter', () => {
  const r1 = resolveCleanDesktopIntent('how many browsers tabs are opened');
  assert.strictEqual(r1?.intent, 'inspect_browser_tabs');
  assert.strictEqual(r1?.filter, '');

  const r2 = resolveCleanDesktopIntent('list browser tbas');
  assert.strictEqual(r2?.intent, 'inspect_browser_tabs');
  assert.strictEqual(r2?.filter, '');
});

test('v5.4.0 Test 2 (Transcript Replay): "open Google AI Studio take ss and send me" and "switch to chatgpt tab take ss adn send me" route cleanly and bypass legacy chunked hijacker', () => {
  const r1 = resolveCleanDesktopAction('open Google AI Studio take ss and send me');
  assert.strictEqual(r1?.intent, 'focus_or_switch_target');
  assert.strictEqual(r1?.targetQuery, 'Google AI Studio');
  assert.strictEqual(r1?.captureScreenshot, true);

  const r2 = resolveCleanDesktopAction('switch to chatgpt tab take ss adn send me');
  assert.strictEqual(r2?.intent, 'focus_or_switch_target');
  assert.strictEqual(r2?.targetQuery, 'chatgpt');
  assert.strictEqual(r2?.captureScreenshot, true);

  assert.strictEqual(decomposeIntoMicroStepQueue('open Google AI Studio take ss and send me'), null);
  assert.strictEqual(decomposeIntoMicroStepQueue('switch to of my lionxe chrome browser chatgpt tab take ss adn send me'), null);
});

test('v5.4.0 Test 3 (Profile Hint): "switch to of my lionxe chrome browser chatgpt tab take ss adn send me" extracts profile hint and targets the right Chrome window', async () => {
  const chatId = 'v540_t3_profile';
  globalTurnArtifactCache.clear(chatId);
  const act = resolveCleanDesktopAction('switch to of my lionxe chrome browser chatgpt tab take ss adn send me', { chatId });
  assert.strictEqual(act?.browserProfileHint, 'lionxe');
  assert.strictEqual(act?.targetQuery, 'chatgpt');

  const mockSnap = {
    windows: [
      { id: 'W1', title: 'ChatGPT - Google Chrome', process: 'chrome', handle: 1001, category: 'browser' },
      { id: 'W2', title: 'DoItWithAI - Google Chrome', process: 'chrome', handle: 2002, category: 'browser' }
    ],
    browserTabs: [
      { id: 'B1', title: 'ChatGPT - Lionxe Work', process: 'chrome', windowHandle: 1001, tabIndex: 1, profile: 'lionxe', content: 'ChatGPT workspace ready.' },
      { id: 'B2', title: 'ChatGPT - SEO', process: 'chrome', windowHandle: 2002, tabIndex: 1, profile: 'doitwithai', content: 'SEO audit chat.' }
    ],
    notepadTabs: []
  };

  const res = await executeCleanDesktopAction(act, {
    chatId,
    customSnapshot: mockSnap,
    captureImpl: async ({ tab_title }) => ({
      ok: true,
      saved_file: 'C:\\shots\\lionxe.png',
      artifact: { verified: true, path: 'C:\\shots\\lionxe.png', title: tab_title },
      summary: 'Captured high-res PNG'
    })
  });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.switched_tab, 'ChatGPT - Lionxe Work');
  assert.ok(res.summary.includes('lionxe'));
});

test('v5.4.0 Test 4 (Multi-Window Disambiguation): asks concise clarification when ambiguous, executes on "2", and remembers active working tab', async () => {
  const chatId = 'v540_t4_disamb';
  globalTurnArtifactCache.clear(chatId);

  const mockSnap = {
    windows: [
      { id: 'W1', title: 'Google Chrome', process: 'chrome', handle: 1001, category: 'browser' },
      { id: 'W2', title: 'Google Chrome', process: 'chrome', handle: 2002, category: 'browser' }
    ],
    browserTabs: [
      { id: 'B1', title: 'ChatGPT - Window One', process: 'chrome', windowHandle: 1001, tabIndex: 1 },
      { id: 'B2', title: 'ChatGPT - Window Two', process: 'chrome', windowHandle: 2002, tabIndex: 1 }
    ],
    notepadTabs: []
  };

  const act1 = resolveCleanDesktopAction('switch to chatgpt tab take ss and send me', { chatId });
  const res1 = await executeCleanDesktopAction(act1, { chatId, customSnapshot: mockSnap });
  assert.strictEqual(res1.needs_clarification, true);
  assert.strictEqual(res1.candidates.length, 2);

  const followAct = resolveCleanDesktopAction('2', { chatId });
  assert.strictEqual(followAct?.disambiguated, true);
  assert.strictEqual(followAct?.targetQuery, 'ChatGPT - Window Two');

  const res2 = await executeCleanDesktopAction(followAct, {
    chatId,
    customSnapshot: mockSnap,
    captureImpl: async ({ tab_title }) => ({
      ok: true,
      saved_file: 'C:\\shots\\w2.png',
      artifact: { verified: true, path: 'C:\\shots\\w2.png', title: tab_title },
      summary: 'Captured high-res PNG'
    })
  });
  assert.strictEqual(res2.ok, true);

  // Next generic ChatGPT turn auto-prefers Window Two (active working context)
  const act3 = resolveCleanDesktopAction('switch to chatgpt tab take ss and send me', { chatId });
  const res3 = await executeCleanDesktopAction(act3, {
    chatId,
    customSnapshot: mockSnap,
    captureImpl: async ({ tab_title }) => ({
      ok: true,
      saved_file: 'C:\\shots\\w2b.png',
      artifact: { verified: true, path: 'C:\\shots\\w2b.png', title: tab_title },
      summary: 'Captured high-res PNG'
    })
  });
  assert.strictEqual(res3.ok, true);
  assert.strictEqual(res3.switched_tab, 'ChatGPT - Window Two');
  assert.ok(res3.summary.includes('you were working on'));
});

test('v5.4.0 Test 5 (Stateful Retry): "retry" replays the exact previous desktop action from TurnArtifactCache', () => {
  const chatId = 'v540_t5_retry';
  globalTurnArtifactCache.clear(chatId);
  const orig = resolveCleanDesktopAction('open Google AI Studio take ss and send me', { chatId });
  globalTurnArtifactCache.record(chatId, { toolName: 'focus_or_switch_target', scope: 'browser', filter: 'Google AI Studio', actionObj: orig });

  const retried = resolveCleanDesktopAction('retry', { chatId });
  assert.strictEqual(retried?.intent, 'focus_or_switch_target');
  assert.strictEqual(retried?.targetQuery, 'Google AI Studio');
  assert.strictEqual(retried?.captureScreenshot, true);
  assert.strictEqual(retried?.isRetry, true);
});

test('v5.4.0 Test 6 (Reload Wait & Human-First Narration): inspect-tabs.ps1 polls reloading tabs and classifyAndNarratePageState detects ERR_NAME_NOT_RESOLVED', () => {
  const ps1 = fs.readFileSync(path.join(ROOT, 'desktop/conversation-core/inspect-tabs.ps1'), 'utf8');
  assert.ok(ps1.includes('$query.windowHandle'), 'inspect-tabs.ps1 must filter by windowHandle when specified');
  assert.ok(ps1.includes('$query.waitForLoad'), 'inspect-tabs.ps1 must support reload-wait polling');

  const errRep = classifyAndNarratePageState({
    title: 'ChatGPT',
    scope: 'browser',
    content: "This site can't be reached. chatgpt.com's server IP address could not be found. ERR_NAME_NOT_RESOLVED"
  });
  assert.strictEqual(errRep.state, 'error');
  assert.strictEqual(errRep.errorCode, 'ERR_NAME_NOT_RESOLVED');
  assert.ok(errRep.narration.includes('ERR_NAME_NOT_RESOLVED'));

  const okRep = classifyAndNarratePageState({
    title: 'Google AI Studio',
    scope: 'browser',
    content: 'Build with Gemini 2.5 Flash — Prompt Playground'
  });
  assert.strictEqual(okRep.state, 'loaded');
  assert.ok(okRep.narration.includes('Build with Gemini 2.5 Flash'));
});
