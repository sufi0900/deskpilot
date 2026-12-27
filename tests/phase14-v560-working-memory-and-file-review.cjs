'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  resolveCleanDesktopAction,
  executeCleanDesktopAction,
  globalTurnArtifactCache
} = require('../desktop/conversation-core/clean-tool-bus.cjs');
const { shouldSearchWeb } = require('../desktop/conversation-core/web-search.cjs');

test('v5.6.0 Test 1: "whats this about Final-Architecture-Notes.txt" reads saved Unmodified Notepad file from disk and returns structured highlights', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v560-t1-'));
  const savedFile = path.join(tmpDir, 'Final-Architecture-Notes.txt');
  fs.writeFileSync(
    savedFile,
    'PC Voice Agent v143 Architecture\n- Dual-layer audio buffer at 24 kHz\n- Pure-JSON tool bus\n- Zero-extension UIA tab switching\n',
    'utf8'
  );

  const mockSnap = {
    windows: [{ id: 'W2', title: 'Notepad', process: 'notepad', handle: 2002, category: 'notepad' }],
    browserTabs: [],
    notepadTabs: [
      { id: 'N3', title: 'Final-Architecture-Notes.txt. Unmodified.', savedPath: savedFile, fullText: '', contentPreview: '', tabIndex: 3 }
    ]
  };

  const chatId = 'v560_t1';
  globalTurnArtifactCache.clear(chatId);

  const act = resolveCleanDesktopAction('whats this about Final-Architecture-Notes.txt', { chatId });
  assert.strictEqual(act?.intent, 'inspect_specific_tab_content');
  assert.strictEqual(act?.scope, 'notepad');

  const res = await executeCleanDesktopAction(act, { chatId, customSnapshot: mockSnap });
  assert.strictEqual(res.ok, true);
  assert.ok(res.content.includes('Dual-layer audio buffer at 24 kHz'));
  assert.ok(res.summary.includes('Key Lines / Highlights'));
  assert.ok(res.summary.includes('4 non-empty line(s)'));

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('v5.6.0 Test 2: "yes open it review it and tell me details" resolves [N3] with readContent=true and detailedReview=true (never bare switch)', () => {
  const history = [
    { role: 'user', text: 'whats this about Final-Architecture-Notes.txt' },
    { role: 'assistant', text: 'Final-Architecture-Notes.txt is currently open in Notepad (Window [N3]). Would you like to open this file to review its contents?' }
  ];

  const act = resolveCleanDesktopAction('yes open it review it and tell me details', { history, chatId: 'v560_t2' });
  assert.strictEqual(act?.intent, 'inspect_specific_tab_content');
  assert.strictEqual(act?.symbolicId, 'N3');
  assert.strictEqual(act?.readContent, true);
  assert.strictEqual(act?.detailedReview, true);
});

test('v5.6.0 Test 3: "i told u to tell me about its detail" resolves activeFocus entity and returns its structured file review', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v560-t3-'));
  const savedFile = path.join(tmpDir, 'Final-Architecture-Notes.txt');
  fs.writeFileSync(savedFile, 'Architecture Summary\n- Active Focus Working Memory\n- Local Pronoun Guard\n', 'utf8');

  const mockSnap = {
    windows: [{ id: 'W2', title: 'Notepad', process: 'notepad', handle: 2002, category: 'notepad' }],
    browserTabs: [],
    notepadTabs: [
      { id: 'N3', title: 'Final-Architecture-Notes.txt. Unmodified.', savedPath: savedFile, fullText: '', contentPreview: '', tabIndex: 3 }
    ]
  };

  const chatId = 'v560_t3';
  globalTurnArtifactCache.clear(chatId);
  globalTurnArtifactCache.setActiveFocus(chatId, {
    id: 'N3',
    title: 'Final-Architecture-Notes.txt. Unmodified.',
    scope: 'notepad',
    savedPath: savedFile
  });

  const act = resolveCleanDesktopAction('i told u to tell me about its detail', { chatId });
  assert.strictEqual(act?.intent, 'inspect_specific_tab_content');
  assert.strictEqual(act?.symbolicId, 'N3');

  const res = await executeCleanDesktopAction(act, { chatId, customSnapshot: mockSnap });
  assert.strictEqual(res.ok, true);
  assert.ok(res.summary.includes('Active Focus Working Memory'));

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('v5.6.0 Test 4: shouldSearchWeb hard-blocks web search on local follow-up pronouns ("i told u to tell me about its detail")', () => {
  const history = [
    { role: 'user', text: 'whats this about Final-Architecture-Notes.txt' },
    { role: 'assistant', text: 'Final-Architecture-Notes.txt is open in Notepad (Window [N3]).' },
    { role: 'user', text: 'yes open it review it and tell me details' },
    { role: 'assistant', text: 'I switched focus to the Final-Architecture-Notes.txt. Unmodified. tab in Notepad (N3).' }
  ];

  const decision = shouldSearchWeb('i told u to tell me about its detail', history, 'auto');
  assert.strictEqual(decision.shouldSearch, false);
  assert.strictEqual(decision.reason, 'local_desktop_followup_context');
});

test('v5.6.1 Test 5: "how many browsers?" and "vercel? in which browser" route to clean-tool-bus instead of raw pipe dump', () => {
  const { resolveCleanDesktopIntent } = require('../desktop/conversation-core/clean-tool-bus.cjs');
  const r1 = resolveCleanDesktopIntent('how many browsers?');
  assert.strictEqual(r1?.intent, 'inspect_browser_tabs');
  assert.strictEqual(r1?.wantsWindowSummaryOnly, true);

  const r2 = resolveCleanDesktopIntent('vercel? in which browser');
  assert.strictEqual(r2?.intent, 'inspect_browser_tabs');
  assert.strictEqual(r2?.filter, 'vercel');
});

test('v5.6.1 Test 6: scoped-tabs.cjs strips "- Memory usage - XXX MB" and NEVER outputs raw " | " pipe walls', () => {
  const { describe } = require('../desktop/conversation-core/scoped-tabs.cjs');
  const out = describe([
    { process: 'chrome', title: 'Window One', tabs: ['Usage – Pinned - Memory usage - 76.3 MB', 'doitwithai.tools – Vercel - Memory usage - 269 MB'] }
  ], 'browser', '');
  assert.ok(!out.summary.includes(' | '), 'scoped-tabs.cjs must never output raw pipe-delimited walls');
  assert.ok(!out.summary.includes('Memory usage'), 'scoped-tabs.cjs must strip Chrome Memory usage UIA suffix');
  assert.ok(out.summary.includes('1. Usage – Pinned'));
});
