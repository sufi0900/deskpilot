'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.PC_AGENT_HEADLESS_TEST = '1';

const {
  buildWindowStateBuffer,
  parseWindowStateBuffer,
  buildSpecTabStateBuffer,
  parseTabStateBufferStrict,
  readWindows11NotepadCompleteState,
  isCleanReadableText
} = require('../desktop/conversation-core/notepad-state-parser.cjs');
const {
  resolveCleanDesktopIntent,
  resolveCleanDesktopAction,
  executeCleanDesktopAction,
  executeCleanJsonTool,
  synthesizeCleanHumanResponse,
  globalTurnArtifactCache
} = require('../desktop/conversation-core/clean-tool-bus.cjs');
const { detectUniversalInAppOrShellIntent } = require('../desktop/conversation-core/app-uia-vision-controller.cjs');
const { personalTabFrame } = require('../desktop/conversation-core/personal-tab-frame.cjs');
const { AciWorldStateIndex } = require('../desktop/conversation-core/aci-world-state-index.cjs');

test('v5.1 Test 1: "first tell me what u see on my pc" NEVER triggers "No open window matched pc" and returns structured overview', async () => {
  const hijackCheck = detectUniversalInAppOrShellIntent('first tell me what u see on my pc', []);
  assert.equal(hijackCheck, null, 'app-uia-vision-controller must NOT treat "pc" as a desktop window title');

  const intent = resolveCleanDesktopIntent('first tell me what u see on my pc', { chatId: 't1' });
  assert.ok(intent);
  assert.equal(intent.intent, 'inspect_desktop_overview');

  const aci = new AciWorldStateIndex();
  const snap = await aci.refreshIndex({
    force: true,
    customWindows: [
      { handle: 1, process: 'electron', title: 'PC Voice Agent 5.1.0' },
      { handle: 2, process: 'chrome', title: "doitwithai-tools | Cloudflare - Google Chrome", tabs: ['ChatGPT – Pinned', 'Free Backlink Checker by Ahrefs – Pinned'] },
      { handle: 3, process: 'notepad', title: '*git init - Notepad', tabs: ['*git init'] }
    ]
  });

  const toolRes = await executeCleanJsonTool(intent, { chatId: 't1', customSnapshot: snap });
  assert.equal(toolRes.ok, true);
  assert.equal(toolRes.data.browser_tab_count, 3);
  const reply = synthesizeCleanHumanResponse(intent, toolRes);
  assert.doesNotMatch(reply, /No open window matched/i);
  assert.match(reply, /Here is what is currently open on your PC/i);
  assert.match(reply, /Browsers \(1 window, 3 tabs\)/i);
});

test('v5.1 Test 2: "how many chatgpt tabs are opened" filters strictly to ChatGPT and NEVER dumps all 38 tabs', async () => {
  const ptf = personalTabFrame('how many chatgpt tabs are opened');
  assert.deepEqual(ptf, { operation: 'presence', query: 'chatgpt' });

  const intent = resolveCleanDesktopIntent('how many chatgpt tabs are opened', { chatId: 't2' });
  assert.ok(intent);
  assert.equal(intent.intent, 'inspect_browser_tabs');
  assert.equal(intent.filter, 'chatgpt');

  const aci = new AciWorldStateIndex();
  const snap = await aci.refreshIndex({
    force: true,
    customWindows: [
      {
        handle: 10,
        process: 'chrome',
        title: 'Cloudflare - Google Chrome',
        tabs: [
          'Plugins',
          'ChatGPT – Pinned',
          'Google Gemini – Pinned',
          'Free Backlink Checker by Ahrefs – Pinned',
          'Cloudflare'
        ]
      },
      {
        handle: 11,
        process: 'chrome',
        title: 'Serena - YouTube - Google Chrome',
        tabs: ['Playlists - YouTube', 'Serena - YouTube', 'Ava Max - YouTube']
      }
    ]
  });

  const toolRes = await executeCleanJsonTool(intent, { chatId: 't2', customSnapshot: snap });
  assert.equal(toolRes.data.total_browser_tabs, 8);
  assert.equal(toolRes.data.matched_count, 1);

  const reply = synthesizeCleanHumanResponse(intent, toolRes);
  assert.match(reply, /\*\*1 chatgpt tab\*\*/i);
  assert.match(reply, /ChatGPT – Pinned/i);
  assert.doesNotMatch(reply, /Serena|Ava Max|Observed 2 browser window/i);
});

test('v5.1 Test 3: "how many browser tabs are opened" formats cleanly by window instead of raw pipe dump', async () => {
  const intent = resolveCleanDesktopIntent('how many browser tabs are opened', { chatId: 't3' });
  assert.ok(intent);
  assert.equal(intent.intent, 'inspect_browser_tabs');
  assert.equal(intent.filter, '');

  const aci = new AciWorldStateIndex();
  const snap = await aci.refreshIndex({
    force: true,
    customWindows: [
      { handle: 20, process: 'chrome', title: 'Cloudflare - Google Chrome', tabs: ['ChatGPT – Pinned', 'Cloudflare'] },
      { handle: 21, process: 'chrome', title: 'YouTube - Google Chrome', tabs: ['YouTube', 'GitHub'] }
    ]
  });

  const toolRes = await executeCleanJsonTool(intent, { chatId: 't3', customSnapshot: snap });
  const reply = synthesizeCleanHumanResponse(intent, toolRes);
  assert.match(reply, /\*\*4 browser tabs\*\* open across \*\*2 browser windows\*\*/i);
  assert.match(reply, /\*\*Window 1 \(2 tabs\)\*\*/);
  assert.match(reply, /\*\*Window 2 \(2 tabs\)\*\*/);
  assert.doesNotMatch(reply, /chrome — .* \| .* \|/);
});

test('v5.1 Test 4: Exact Windows 11 Notepad WindowState + uLEB128 TabState parser reads ALL tabs (even minimized) with ZERO "ăāĀ" noise', () => {
  // Verify header noise guard explicitly rejects "ăāĀ"
  assert.equal(isCleanReadableText('ăāĀ'), false);
  assert.equal(isCleanReadableText('git init && git add .'), true);

  const tmpLocalState = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v51-np-'));
  try {
    const wsDir = path.join(tmpLocalState, 'WindowState');
    const tsDir = path.join(tmpLocalState, 'TabState');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(tsDir, { recursive: true });

    const guid1 = '11111111-2222-3333-4444-555555555555';
    const guid2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const guid3 = '99999999-8888-7777-6666-555555555555';

    // WindowState has 3 tabs, activeTabIndex = 1 (the 2nd tab)
    fs.writeFileSync(
      path.join(wsDir, 'window-main.bin'),
      buildWindowStateBuffer({ tabGuids: [guid1, guid2, guid3], activeTabIndex: 1 })
    );

    // Tab 1: Saved file with clean uLEB128 path and text
    fs.writeFileSync(
      path.join(tsDir, `${guid1}.bin`),
      buildSpecTabStateBuffer({
        savedPath: 'D:\\SEO\\doitwithai_keywords.txt',
        text: 'Long-tail AI tools keywords for DoItWithAI.tools'
      })
    );

    // Tab 2: Unsaved buffer with live UnsavedChunk replay ("git init" + " && git push")
    fs.writeFileSync(
      path.join(tsDir, `${guid2}.bin`),
      buildSpecTabStateBuffer({
        savedPath: '',
        text: 'git init',
        unsavedChunks: [{ cursorPos: 8, delCount: 0, addText: ' && git push' }]
      })
    );

    // Tab 3: Another unsaved tab
    fs.writeFileSync(
      path.join(tsDir, `${guid3}.bin`),
      buildSpecTabStateBuffer({
        savedPath: '',
        text: 'Cloudflare Workers deployment checklist'
      })
    );

    const parsedWs = parseWindowStateBuffer(fs.readFileSync(path.join(wsDir, 'window-main.bin')));
    assert.equal(parsedWs.tabCount, 3);
    assert.equal(parsedWs.activeTabIndex, 1);
    assert.deepEqual(parsedWs.tabGuids, [guid1, guid2, guid3]);

    const state = readWindows11NotepadCompleteState({ customLocalStateDir: tmpLocalState });
    assert.equal(state.windowCount, 1);
    assert.equal(state.tabCount, 3);
    assert.equal(state.tabs[0].title, 'doitwithai_keywords.txt');
    assert.equal(state.tabs[0].savedPath, 'D:\\SEO\\doitwithai_keywords.txt');
    assert.equal(state.tabs[1].isActiveTab, true);
    assert.equal(state.tabs[1].fullText, 'git init && git push');
    assert.equal(state.tabs[2].fullText, 'Cloudflare Workers deployment checklist');
    assert.ok(state.tabs.every(t => !/ăāĀ/.test(t.fullText)));
  } finally {
    fs.rmSync(tmpLocalState, { recursive: true, force: true });
  }
});

test('v5.1 Test 5: "how many notepad are opens" & "i said only notepad?" return STRICTLY Notepad tabs and NEVER dump Chrome/cmd/FxSound', async () => {
  const tmpLocalState = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v51-np-only-'));
  try {
    const wsDir = path.join(tmpLocalState, 'WindowState');
    const tsDir = path.join(tmpLocalState, 'TabState');
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(tsDir, { recursive: true });

    const g1 = '12345678-1234-1234-1234-1234567890ab';
    const g2 = 'abcdefab-cdef-abcd-efab-cdefabcdefab';
    fs.writeFileSync(path.join(wsDir, 'w1.bin'), buildWindowStateBuffer({ tabGuids: [g1, g2], activeTabIndex: 0 }));
    fs.writeFileSync(path.join(tsDir, `${g1}.bin`), buildSpecTabStateBuffer({ savedPath: '', text: 'git init' }));
    fs.writeFileSync(path.join(tsDir, `${g2}.bin`), buildSpecTabStateBuffer({ savedPath: 'D:\\Notes\\plan.txt', text: 'Phase 1 clean architecture' }));

    for (const prompt of ['how many notepad are opens', 'i said only notepad?']) {
      const intent = resolveCleanDesktopIntent(prompt, { chatId: 't5' });
      assert.ok(intent, `Must resolve Notepad intent for "${prompt}"`);
      assert.equal(intent.intent, 'inspect_notepad_state');

      const toolRes = await executeCleanJsonTool(intent, {
        chatId: 't5',
        customLocalStateDir: tmpLocalState,
        customSnapshot: {
          windows: [
            { id: 'W1', process: 'chrome', title: 'YouTube - Google Chrome', category: 'browser' },
            { id: 'W2', process: 'cmd', title: 'C:\\Windows\\system32\\cmd.exe', category: 'desktop_app' },
            { id: 'W3', process: 'notepad', title: '*git init - Notepad', category: 'notepad' }
          ],
          browserTabs: [],
          notepadTabs: [],
          explorerFolders: []
        }
      });

      const reply = synthesizeCleanHumanResponse(intent, toolRes);
      assert.match(reply, /\*\*1 Notepad window\*\* and \*\*2 Notepad tabs\*\*/i);
      assert.match(reply, /git init/i);
      assert.match(reply, /plan\.txt/i);
      assert.doesNotMatch(reply, /YouTube|cmd\.exe|FxSound/i);
    }

    // Verify TurnArtifactCache resolves bare "?" follow-up to Notepad scope
    const followUp = resolveCleanDesktopIntent('?', { chatId: 't5' });
    assert.ok(followUp);
    assert.equal(followUp.intent, 'inspect_notepad_state');
  } finally {
    globalTurnArtifactCache.clear('t5');
    fs.rmSync(tmpLocalState, { recursive: true, force: true });
  }
});


test('v5.1.1 Test 6: "swtich to Final-Architecture-Notes.txt and take ss and send me" normalizes typo, switches Notepad tab, and captures verified PNG', async () => {
  const action = resolveCleanDesktopAction('swtich to Final-Architecture-Notes.txt and take ss and send me', { chatId: 't6' });
  assert.ok(action, 'Must resolve clean desktop action despite swtich typo');
  assert.equal(action.intent, 'focus_or_switch_target');
  assert.equal(action.scope, 'notepad');
  assert.equal(action.targetQuery, 'Final-Architecture-Notes.txt');
  assert.equal(action.captureScreenshot, true);

  const mockSnap = {
    windows: [{ id: 'W1', handle: 67736, process: 'notepad', title: '*git init - Notepad', category: 'notepad' }],
    browserTabs: [],
    notepadTabs: [
      { id: 'N1', title: 'git init', tabIndex: 1, windowHandle: 67736 },
      { id: 'N3', title: 'Final-Architecture-Notes.txt', tabIndex: 3, windowHandle: 67736, contentPreview: 'OS draining at 24 kHz' }
    ],
    explorerFolders: []
  };

  let capturedArgs = null;
  const res = await executeCleanDesktopAction(action, {
    chatId: 't6',
    customSnapshot: mockSnap,
    captureImpl: async (args) => {
      capturedArgs = args;
      return {
        ok: true,
        saved_file: 'D:\\Screenshots\\final-arch.png',
        artifact: { verified: true, path: 'D:\\Screenshots\\final-arch.png', format: 'png' },
        summary: 'Captured high-res PNG screenshot of Final-Architecture-Notes.txt.'
      };
    }
  });

  assert.equal(res.ok, true);
  assert.equal(res.switched_tab, 'Final-Architecture-Notes.txt');
  assert.ok(capturedArgs && capturedArgs.window_handle === 67736);
  assert.match(res.summary, /Final-Architecture-Notes\.txt/i);
  assert.match(res.summary, /Captured high-res PNG/i);
});

test('v5.1.1 Test 7: "switch to Inbox (16,524) - sufianmustafa0900@gmail.com - Gmail – Pinned and give me ss" switches real Chrome tab and NEVER calls Playwright', async () => {
  const prompt = 'switch to Inbox (16,524) - sufianmustafa0900@gmail.com - Gmail – Pinned and give me ss';
  const action = resolveCleanDesktopAction(prompt, { chatId: 't7' });
  assert.ok(action);
  assert.equal(action.scope, 'browser');
  assert.equal(action.captureScreenshot, true);
  assert.match(action.targetQuery, /sufianmustafa0900@gmail\.com/i);

  const mockSnap = {
    windows: [{ id: 'W2', handle: 88100, process: 'chrome', title: 'YouTube - Google Chrome', category: 'browser' }],
    browserTabs: [
      { id: 'B7', title: 'Inbox (16,524) - sufianmustafa0900@gmail.com - Gmail – Pinned', brand: 'Gmail', browser: 'chrome', windowHandle: 88100, windowTitle: 'YouTube - Google Chrome' }
    ],
    notepadTabs: [],
    explorerFolders: []
  };

  const res = await executeCleanDesktopAction(action, {
    chatId: 't7',
    customSnapshot: mockSnap,
    captureImpl: async () => ({
      ok: true,
      saved_file: 'D:\\Screenshots\\gmail.png',
      artifact: { verified: true, path: 'D:\\Screenshots\\gmail.png', format: 'png' },
      summary: 'Captured Gmail tab screenshot.'
    })
  });

  assert.equal(res.ok, true);
  assert.match(res.switched_tab, /sufianmustafa0900@gmail\.com/i);
  assert.doesNotMatch(res.summary, /assistant browser|about:blank/i);
});

test('v5.1.1 Test 8: "switch to Tab B13" resolves symbolic ACI ID B13 directly and NEVER errors with File Explorer', async () => {
  const action = resolveCleanDesktopAction('switch to Tab B13', { chatId: 't8' });
  assert.ok(action);
  assert.equal(action.symbolicId, 'B13');
  assert.equal(action.scope, 'browser');
  assert.equal(action.captureScreenshot, false);

  const mockSnap = {
    windows: [{ id: 'W2', handle: 88100, process: 'chrome', title: 'Cloudflare - Google Chrome', category: 'browser' }],
    browserTabs: [
      { id: 'B13', title: 'doitwithai.tools - Overview – Vercel', brand: 'Vercel', browser: 'chrome', windowHandle: 88100, windowTitle: 'Cloudflare - Google Chrome' }
    ],
    notepadTabs: [],
    explorerFolders: []
  };

  const res = await executeCleanDesktopAction(action, { chatId: 't8', customSnapshot: mockSnap });
  assert.equal(res.ok, true);
  assert.equal(res.switched_tab, 'doitwithai.tools - Overview – Vercel');
  assert.doesNotMatch(res.summary, /File Explorer/i);
});
