'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.PC_AGENT_HEADLESS_TEST = '1';

const {
  buildSyntheticNotepadTabStateBuffer,
  extractNotepadTextFromTabStateBuffer,
  readWindows11NotepadTabStateFiles,
  parseChromiumSnssSessionBuffer,
  AciWorldStateIndex,
  globalAciWorldStateIndex
} = require('../desktop/conversation-core/aci-world-state-index.cjs');
const { describe: describeScopedTabs } = require('../desktop/conversation-core/scoped-tabs.cjs');
const {
  normalizeCasualUserInput,
  deliberateTaskTurn,
  executeDeliberatedTaskTurn
} = require('../desktop/conversation-core/cognitive-task-arbiter.cjs');
const { TextSession } = require('../desktop/conversation-core/text-session.cjs');
const { callOllamaChatWithFallback } = require('../desktop/conversation-core/native-tool-agent.cjs');
const { globalContinuousVisionDaemon } = require('../desktop/conversation-core/continuous-vision-engine.cjs');

test('v5.0 Test 1: "what can u see" overview uses ACI World-State Index and NEVER outputs Install-Tab-Bridge.ps1 or NO_SHARING_PROFILE', async () => {
  await globalAciWorldStateIndex.refreshIndex({
    customWindows: [
      { handle: 101, pid: 1001, process: 'electron', title: 'PC Voice Agent 5.0.0' },
      { handle: 102, pid: 2002, process: 'chrome', title: "doitwithai-tools | Workers Pages | Doitwithaitools@gmail.com's Account | Cloudflare - Google Chrome", tabs: ['ChatGPT', 'Ahrefs - Dashboard', "doitwithai-tools | Workers Pages | Doitwithaitools@gmail.com's Account | Cloudflare"] },
      { handle: 103, pid: 3003, process: 'notepad', title: 'seo_keywords.txt - Notepad', tabs: ['seo_keywords.txt', 'Untitled'] }
    ]
  });

  const messages = [];
  const session = new TextSession({
    store: {
      list: () => ({ active: 'c1' }),
      chat: () => ({ id: 'c1', title: 'New chat' }),
      history: () => ({ messages }),
      append: (_, m) => messages.push(m)
    },
    nativeToolAgent: true,
    requestImpl: async () => ({
      ok: false,
      code: 'NO_SHARING_PROFILE',
      summary: 'No fresh personal browser connection with sharing enabled. Load tab-extension in this profile, register its extension ID with Install-Tab-Bridge.ps1'
    })
  });

  const res = await session.send({ text: 'what can u see' });
  assert.equal(res.status, 'replied');
  assert.doesNotMatch(res.reply, /Install-Tab-Bridge\.ps1/i);
  assert.doesNotMatch(res.reply, /No fresh personal browser connection/i);
  assert.match(res.reply, /Live Vision is/i);
});

test('v5.0 Test 2: "can u see any chatgpt tab in the browser?" lists all 3 matched ChatGPT tab titles instead of hiding them', () => {
  const rows = [
    {
      handle: 201,
      process: 'chrome',
      title: 'ChatGPT - Google Chrome',
      tabs: [
        'ChatGPT - React Component Debugging',
        'ChatGPT - SEO Content Strategy',
        'ChatGPT - Python FastAPI Architecture',
        'Ahrefs - Site Explorer'
      ],
      partial: false
    }
  ];
  const out = describeScopedTabs(rows, 'browser', 'chatgpt');
  assert.equal(out.ok, true);
  assert.match(out.summary, /Found 3 accessible match\(es\) for chatgpt\./);
  assert.match(out.summary, /1\. \*\*ChatGPT - React Component Debugging\*\* \(chrome\)/);
  assert.match(out.summary, /2\. \*\*ChatGPT - SEO Content Strategy\*\* \(chrome\)/);
  assert.match(out.summary, /3\. \*\*ChatGPT - Python FastAPI Architecture\*\* \(chrome\)/);
  assert.doesNotMatch(out.summary, /Install-Tab-Bridge\.ps1/i);
});

test('v5.0 Test 3: "ok how mnay notepad tabs are opened" normalizes mnay->many and returns Notepad inventory with inside-text previews', async () => {
  const tmpTabStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v5-np-'));
  try {
    fs.writeFileSync(
      path.join(tmpTabStateDir, 'tab1.bin'),
      buildSyntheticNotepadTabStateBuffer({
        savedPath: 'D:\\Notes\\seo_keywords_2026.txt',
        text: 'Primary SEO Keywords List: ahrefs backlink checker, ai voice agent windows 11, cloudflare workers pages'
      })
    );
    fs.writeFileSync(
      path.join(tmpTabStateDir, 'tab2.bin'),
      buildSyntheticNotepadTabStateBuffer({
        savedPath: '',
        text: 'Git deployment checklist: git init, git remote add origin, npm run dist'
      })
    );
    process.env.PCVA_NOTEPAD_TABSTATE_DIR = tmpTabStateDir;

    const norm = normalizeCasualUserInput('ok how mnay notepad tabs are opened');
    assert.match(norm, /\bhow many notepad tabs are opened\b/i);

    const decision = deliberateTaskTurn('ok how mnay notepad tabs are opened', { history: [] });
    assert.ok(decision);
    assert.equal(decision.kind, 'world_state_inventory');
    assert.equal(decision.scope, 'notepad');

    const execRes = await executeDeliberatedTaskTurn(decision, { history: [] });
    assert.equal(execRes.ok, true);
    assert.match(execRes.summary, /2 Notepad tab\(s\)/i);
    assert.match(execRes.summary, /seo_keywords_2026\.txt/i);
    assert.match(execRes.summary, /Primary SEO Keywords List/i);
    assert.match(execRes.summary, /Git deployment checklist/i);
  } finally {
    delete process.env.PCVA_NOTEPAD_TABSTATE_DIR;
    fs.rmSync(tmpTabStateDir, { recursive: true, force: true });
  }
});

test('v5.0 Test 4: "switch to Doitwithaitools@gmail.com\'s Account take ss and send me\\" parses complex account title and captures verified PNG screenshot', async () => {
  const rawPrompt = "switch to Doitwithaitools@gmail.com's Account take ss and send me\\";
  const decision = deliberateTaskTurn(rawPrompt, {
    history: [],
    liveWindows: [
      {
        handle: 555,
        pid: 4120,
        process: 'chrome',
        title: "doitwithai-tools | Workers Pages | Doitwithaitools@gmail.com's Account | Cloudflare - Google Chrome",
        tabs: ["doitwithai-tools | Workers Pages | Doitwithaitools@gmail.com's Account | Cloudflare"]
      }
    ]
  });

  assert.ok(decision, 'deliberateTaskTurn must match complex switch + screenshot command');
  assert.equal(decision.kind, 'execute_screenshot');
  assert.match(decision.parsedCap.tab_title || decision.parsedCap.window_title, /Doitwithaitools@gmail\.com's Account/i);
});

test('v5.0 Test 5: Inside-Content Notepad Tab Switching ("open the notepad tab that has the keyword list inside it") without naming the tab title', async () => {
  const tmpTabStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v5-np-content-'));
  try {
    fs.writeFileSync(
      path.join(tmpTabStateDir, 'alpha.bin'),
      buildSyntheticNotepadTabStateBuffer({
        savedPath: 'D:\\Notes\\alpha_notes.txt',
        text: 'Meeting agenda for Friday product launch and Cloudflare Workers deployment.'
      })
    );
    fs.writeFileSync(
      path.join(tmpTabStateDir, 'beta.bin'),
      buildSyntheticNotepadTabStateBuffer({
        savedPath: 'D:\\Notes\\untitled_draft_2.txt',
        text: 'Master keyword list for Ahrefs organic ranking: low difficulty long-tail AI tool keywords.'
      })
    );
    process.env.PCVA_NOTEPAD_TABSTATE_DIR = tmpTabStateDir;

    const aci = new AciWorldStateIndex();
    const snap = await aci.refreshIndex({
      force: true,
      customTabStateDir: tmpTabStateDir,
      customScopedNotepadRows: [
        {
          handle: 777,
          process: 'notepad',
          title: 'alpha_notes.txt - Notepad',
          tabs: ['alpha_notes.txt', 'untitled_draft_2.txt']
        }
      ]
    });

    assert.equal(snap.notepadTabs.length, 2);
    const matchRes = aci.matchNotepadTabByTitleOrContent('open the notepad tab that has the keyword list inside it', snap);
    assert.ok(matchRes.bestMatch);
    assert.equal(matchRes.bestMatch.title, 'untitled_draft_2.txt');
    assert.equal(matchRes.matchedBy, 'content');

    const decision = deliberateTaskTurn('open the notepad tab that has the keyword list inside it', { history: [] });
    assert.ok(decision);
    assert.equal(decision.kind, 'switch_tab_verified');
    assert.equal(decision.appTarget, 'Notepad');
    assert.equal(decision.matchByContent, true);

    const execRes = await executeDeliberatedTaskTurn(decision, { history: [] });
    assert.equal(execRes.ok, true);
    assert.equal(execRes.switched_tab, 'untitled_draft_2.txt');
    assert.match(execRes.summary, /matched by \*\*inside text content\*\*/i);
  } finally {
    delete process.env.PCVA_NOTEPAD_TABSTATE_DIR;
    fs.rmSync(tmpTabStateDir, { recursive: true, force: true });
  }
});

test('v5.0 Test 6: Zero-Lock Chromium Session SNSS Binary Parser & 3-Method Self-Healing Tab Switcher', async () => {
  const fakeSnss = Buffer.from(
    'SNSS\x01\x00\x00\x00random_header_bytes_https://app.ahrefs.com/dashboard?project=doitwithai\x00more_bytes_https://chatgpt.com/c/67890-react-debug\x00',
    'latin1'
  );
  const parsedTabs = parseChromiumSnssSessionBuffer(fakeSnss, 'chrome', 'Profile 1');
  assert.ok(parsedTabs.some(t => t.brand === 'Ahrefs' && t.url.includes('app.ahrefs.com')));
  assert.ok(parsedTabs.some(t => t.brand === 'ChatGPT' && t.url.includes('chatgpt.com')));

  const aci = new AciWorldStateIndex();
  const snap = await aci.refreshIndex({
    force: true,
    customWindows: [
      {
        handle: 888,
        pid: 4500,
        process: 'chrome',
        title: "doitwithai-tools | Workers Pages | Doitwithaitools@gmail.com's Account | Cloudflare - Google Chrome",
        tabs: ['doitwithai - Google Gemini']
      }
    ],
    customSessionBuffers: [{ buffer: fakeSnss, browserName: 'chrome', profileLabel: 'Profile 1' }]
  });

  // 1. Pinned icon-only Ahrefs tab discovered via Chromium session SNSS buffer
  const ahrefsMatch = aci.matchBrowserOrWindowTarget('ahref', snap);
  assert.equal(ahrefsMatch.matchedType, 'browser_tab');
  assert.equal(ahrefsMatch.item.brand, 'Ahrefs');

  // 2. Method 1 direct window-title match for "Doitwithaitools@gmail.com's Account"
  const swMethod1 = await aci.executeAci3MethodFocusOrSwitch({
    targetQuery: "Doitwithaitools@gmail.com's Account",
    scope: 'browser',
    snapshot: snap
  });
  assert.equal(swMethod1.ok, true);
  assert.equal(swMethod1.method, 'method1_win32_foreground_active_window');

  // 3. Method 3 Chromium session tab switch for pinned icon-only Ahrefs tab
  const swMethod3 = await aci.executeAci3MethodFocusOrSwitch({
    targetQuery: 'ahref',
    scope: 'browser',
    snapshot: snap
  });
  assert.equal(swMethod3.ok, true);
  assert.equal(swMethod3.method, 'method3_chromium_ctrl_shift_a_tab_search');
});

test('v5.0 Test 7: Double-Power Live Vision ACI Prompt Block & RX 580 HTTP-500 Compact Context Auto-Recovery', async () => {
  globalContinuousVisionDaemon.running = true;
  try {
    const block = await globalAciWorldStateIndex.buildAciWorldStatePromptBlock();
    assert.match(block, /<aci_world_state_index mode="double_power_live_vision_plus_aci" live_vision="ON">/);
    assert.match(block, /<agent_strategic_reasoning_playbook>/);
  } finally {
    globalContinuousVisionDaemon.running = false;
  }

  // Verify callOllamaChatWithFallback recovers from HTTP 500 on 4096 context by falling back to compact num_ctx=2048
  let callCount = 0;
  const mockFetch = async (_url, opts) => {
    callCount++;
    const body = JSON.parse(opts.body);
    if (body.options?.num_ctx > 2048) {
      return { ok: false, status: 500, json: async () => ({ error: 'VRAM allocation failed' }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ message: { role: 'assistant', content: 'Recovered cleanly with compact 2048 context on RX 580.' } })
    };
  };

  const recovered = await callOllamaChatWithFallback(mockFetch, {
    model: 'qwen3.5:9b-q4_K_M',
    messages: [
      { role: 'system', content: 'System prompt' },
      { role: 'user', content: 'Turn 1' },
      { role: 'assistant', content: 'Reply 1' },
      { role: 'user', content: 'Turn 2' }
    ],
    tools: null,
    isQwenReasoning: true,
    options: { num_ctx: 4096, num_predict: 1536 },
    retryDelaysMs: [1]
  });
  assert.equal(recovered.message.content, 'Recovered cleanly with compact 2048 context on RX 580.');
  assert.ok(callCount >= 2);
});
