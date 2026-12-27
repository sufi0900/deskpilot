'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const {
  resolveCleanDesktopIntent,
  resolveCleanDesktopAction,
  executeCleanDesktopAction
} = require('../desktop/conversation-core/clean-tool-bus.cjs');
const { detectDesktopLaunchOrOpenIntent } = require('../desktop/conversation-core/continuous-vision-engine.cjs');

const ROOT = path.resolve(__dirname, '..');

test('v5.5.0 Test 1: "what is this tab कोड विश्लेषण और विकास" never filters for "is this" and resolves to single-turn inspect_specific_tab_content', () => {
  assert.strictEqual(resolveCleanDesktopIntent('what is this tab कोड विश्लेषण और विकास'), null);

  const act1 = resolveCleanDesktopAction('what is this tab कोड विश्लेषण और विकास');
  assert.strictEqual(act1?.intent, 'inspect_specific_tab_content');
  assert.strictEqual(act1?.targetQuery, 'कोड विश्लेषण और विकास');
  assert.strictEqual(act1?.readContent, true);

  const act2 = resolveCleanDesktopAction("i mean check what's this tab about कोड विश्लेषण और विकास");
  assert.strictEqual(act2?.intent, 'inspect_specific_tab_content');
  assert.strictEqual(act2?.targetQuery, 'कोड विश्लेषण और विकास');
});

test('v5.5.0 Test 2: "yes Focus on that specific Chrome tab so we can read its current content" never triggers launch_desktop_app (chrome.exe)', () => {
  assert.strictEqual(
    detectDesktopLaunchOrOpenIntent('yes Focus on that specific Chrome tab so we can read its current content'),
    null
  );
  assert.strictEqual(
    detectDesktopLaunchOrOpenIntent('focus on that notepad tab and read its content'),
    null
  );
});

test('v5.5.0 Test 3: Conversational follow-up binding resolves [B6] from previous assistant message and returns live URL + content summary', async () => {
  const history = [
    { role: 'user', text: "i mean check what's this tab about कोड विश्लेषण और विकास" },
    {
      role: 'assistant',
      text: 'Tab Location: Browser Tab [B6] in Google Chrome. Tab Title: कोड विश्लेषण और विकास (Hindi for "Code Analysis and Development"). Would you like me to: 1. Focus on that specific Chrome tab so we can read its current content?'
    }
  ];

  const act = resolveCleanDesktopAction('yes Focus on that specific Chrome tab so we can read its current content', { history });
  assert.strictEqual(act?.intent, 'inspect_specific_tab_content');
  assert.strictEqual(act?.symbolicId, 'B6');
  assert.strictEqual(act?.readContent, true);
  assert.strictEqual(act?.resolvedFromHistory, true);

  const mockSnap = {
    windows: [{ id: 'W1', title: 'Google Chrome', process: 'chrome', handle: 1001, category: 'browser' }],
    browserTabs: [
      {
        id: 'B6',
        title: 'कोड विश्लेषण और विकास',
        process: 'chrome',
        windowHandle: 1001,
        tabIndex: 6,
        url: 'https://chatgpt.com/c/6afb4263',
        content: 'ChatGPT conversation analyzing PC Voice Agent architecture.'
      }
    ],
    notepadTabs: []
  };

  const res = await executeCleanDesktopAction(act, { customSnapshot: mockSnap });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.action_performed, 'inspect_specific_tab_content');
  assert.strictEqual(res.url, 'https://chatgpt.com/c/6afb4263');
  assert.ok(res.summary.includes('https://chatgpt.com/c/6afb4263'));
  assert.ok(res.summary.includes('ChatGPT conversation analyzing'));
});

test('v5.5.0 Test 4: inspect-tabs.ps1 extracts Chrome/Edge Address-Bar URL alongside live UIA page content', () => {
  const ps1 = fs.readFileSync(path.join(ROOT, 'desktop/conversation-core/inspect-tabs.ps1'), 'utf8');
  assert.ok(ps1.includes('$urlOut'), 'inspect-tabs.ps1 must extract $urlOut');
  assert.ok(ps1.includes('Address|Location|Search or enter|URL'), 'inspect-tabs.ps1 must query browser Address Bar UIA Edit control');
  assert.ok(ps1.includes('url=$urlOut;content=$contentOut'), 'inspect-tabs.ps1 must serialize url in JSON output');
});
