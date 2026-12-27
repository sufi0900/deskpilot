'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ChatArchive } = require('../desktop/chat-archive.cjs');
const { ChatStore } = require('../desktop/chat-store.cjs');
const { TextSession } = require('../desktop/conversation-core/text-session.cjs');
const { resolveCleanDesktopIntent, resolveCleanDesktopAction, executeCleanDesktopAction } = require('../desktop/conversation-core/clean-tool-bus.cjs');
const { globalAciWorldStateIndex } = require('../desktop/conversation-core/aci-world-state-index.cjs');
const { executeCrossAppWorkflowTool, shouldOfferCrossAppSwitchTools } = require('../desktop/conversation-core/cross-app-workflow-tools.cjs');

const ROOT = path.resolve(__dirname, '..');

test('v5.3.0 Test 1 (Phase 1): ChatArchive persists 180KB inline base64 screenshot assistant messages without ARCHIVE_INVALID_RECORD_PRESERVED', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v530-t1-'));
  const safe = {
    isEncryptionAvailable: () => true,
    encryptString: s => Buffer.from(s, 'utf8'),
    decryptString: b => b.toString('utf8')
  };
  const archive = new ChatArchive(tmp, safe);
  const store = new ChatStore(tmp, safe, { archive });
  const active = store.list().active;
  const bigScreenshotReply = 'Switched to Gmail\n\n![Captured](data:image/jpeg;base64,' + 'A'.repeat(180000) + ')';
  store.append(active, { role: 'user', text: 'switch to gmail and take ss' });
  store.append(active, { role: 'assistant', text: bigScreenshotReply, elapsed_ms: 2150, elapsed_sec: 2.2 });

  const status = store.archiveStatus(active);
  assert.strictEqual(status.total_messages, 2);
  const head = archive.head(active);
  assert.strictEqual(head.rolling.length, 2);
  assert.ok(head.rolling[1].message.text.length > 180000);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('v5.3.0 Test 2 (Phase 1): Ollama warmup/fallbacks lock think:false + keep_alive:60m, "what u can see" hits fast-path, and "hey" replies in <500ms', async () => {
  const adaptersSrc = fs.readFileSync(path.join(ROOT, 'desktop/conversation-core/adapters.cjs'), 'utf8');
  assert.ok(adaptersSrc.includes("http://127.0.0.1:11434/api/chat"), 'adapters.cjs warmup must use /api/chat');
  assert.ok(!adaptersSrc.includes("http://127.0.0.1:11434/api/generate"), 'adapters.cjs must not use /api/generate warmup');
  assert.ok(adaptersSrc.includes("keep_alive:'60m'"), 'adapters.cjs must use 60m keep_alive');

  const ntaSrc = fs.readFileSync(path.join(ROOT, 'desktop/conversation-core/native-tool-agent.cjs'), 'utf8');
  assert.ok(ntaSrc.includes("keep_alive:'60m'"), 'native-tool-agent.cjs must unify keep_alive to 60m');

  const ov = resolveCleanDesktopIntent('what u can see');
  assert.strictEqual(ov?.intent, 'inspect_desktop_overview');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v530-t2-'));
  const safe = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s, 'utf8'), decryptString: b => b.toString('utf8') };
  const store = new ChatStore(tmp, safe);
  const session = new TextSession({ store, nativeToolAgent: true });
  const t0 = Date.now();
  const res = await session.send({ text: 'hey', provider: 'ollama', model: 'qwen3.5:9b-q4_K_M' });
  const dt = Date.now() - t0;
  assert.strictEqual(res.status, 'replied');
  assert.ok(dt < 500, `Expected instant greeting fast-path (<500ms), got ${dt}ms`);
  assert.ok(Number.isFinite(res.elapsed_ms));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('v5.3.0 Test 3 (Phase 2): Multi-tab sequential switching + multi-screenshot capture works while preserving numeric commas like Inbox (16,524)', async () => {
  const multiAct = resolveCleanDesktopAction('switch to B7 and B8 and take ss of both');
  assert.strictEqual(multiAct?.intent, 'multi_switch_sequence');
  assert.strictEqual(multiAct.targets.length, 2);
  assert.strictEqual(multiAct.captureScreenshot, true);

  const singleNumeric = resolveCleanDesktopAction('switch to Inbox (16,524) - sufianmustafa0900@gmail.com - Gmail – Pinned and give me ss');
  assert.strictEqual(singleNumeric?.intent, 'focus_or_switch_target');

  const mockSnap = {
    windows: [{ id: 'W1', title: 'Google Chrome', process: 'chrome', handle: 1001, category: 'browser' }],
    browserTabs: [
      { id: 'B7', title: 'Inbox - doitwithaitools@gmail.com - Gmail', process: 'chrome', windowHandle: 1001, tabIndex: 7 },
      { id: 'B8', title: 'Free Backlink Checker by Ahrefs', process: 'chrome', windowHandle: 1001, tabIndex: 8 }
    ],
    notepadTabs: []
  };
  let n = 0;
  const seqRes = await executeCleanDesktopAction(multiAct, {
    customSnapshot: mockSnap,
    captureImpl: async ({ tab_title }) => {
      n++;
      return { ok: true, saved_file: `C:\\shots\\s${n}.png`, artifact: { verified: true, path: `C:\\shots\\s${n}.png`, title: tab_title }, summary: `Shot ${n}` };
    }
  });
  assert.strictEqual(seqRes.ok, true);
  assert.strictEqual(seqRes.succeeded_steps, 2);
  assert.strictEqual(seqRes.artifacts.length, 2);
});

test('v5.3.0 Test 4 (Phase 2): inspect-tabs.ps1 supports window scope, fuzzy token matching, and live UIA content reading', async () => {
  const ps1 = fs.readFileSync(path.join(ROOT, 'desktop/conversation-core/inspect-tabs.ps1'), 'utf8');
  assert.ok(ps1.includes("$Scope -eq 'window'"), 'inspect-tabs.ps1 must support window scope for all open apps');
  assert.ok(ps1.includes('$tokenHit'), 'inspect-tabs.ps1 must support multi-token fuzzy matching');
  assert.ok(ps1.includes('$query.readContent'), 'inspect-tabs.ps1 must support UIA readContent extraction');

  const mockSnap = {
    windows: [],
    browserTabs: [],
    notepadTabs: [{ id: 'N1', title: 'email-list.txt', fullText: 'a@doitwithai.tools\nb@doitwithai.tools', contentPreview: 'a@doitwithai.tools', tabIndex: 1 }]
  };
  const readNp = await globalAciWorldStateIndex.readActiveTabOrWindowContent({ targetQuery: 'email-list', scope: 'notepad', snapshot: mockSnap });
  assert.strictEqual(readNp.ok, true);
  assert.strictEqual(readNp.emails.length, 2);
});

test('v5.3.0 Test 5 (Phase 3): Full 4-step cross-app workflow (Browser tab -> copy 6 emails -> Notepad tab -> save D: -> copy C: -> SHA-256 verify)', async () => {
  process.env.PC_AGENT_HEADLESS_TEST = '1';
  const mockSnap = {
    windows: [
      { id: 'W1', title: 'Google Chrome', process: 'chrome', handle: 1001, category: 'browser' },
      { id: 'W2', title: 'Notepad', process: 'notepad', handle: 2002, category: 'notepad' }
    ],
    browserTabs: [
      { id: 'B11', title: 'Lead Export Box - CRM', process: 'chrome', windowHandle: 1001, tabIndex: 11, content: 'e1@x.io e2@x.io e3@x.io e4@x.io e5@x.io e6@x.io e7@x.io' }
    ],
    notepadTabs: [
      { id: 'N2', title: 'emails-master.txt', fullText: 'owner@doitwithai.tools', contentPreview: 'owner@doitwithai.tools', tabIndex: 2 }
    ]
  };
  const res = await executeCrossAppWorkflowTool('cross_app_transfer_and_save', {
    source_target: 'Lead Export Box',
    source_scope: 'browser',
    extract_pattern: 'emails',
    extract_limit: 6,
    destination_notepad_target: 'emails-master',
    save_drive: 'D',
    copy_to_drive: 'C'
  }, { snapshot: mockSnap });

  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.steps.length, 4);
  assert.strictEqual(res.extracted_items.length, 6);
  assert.strictEqual(res.artifacts.length, 2);
  assert.strictEqual(res.artifacts[0].drive, 'D');
  assert.strictEqual(res.artifacts[1].drive, 'C');
  assert.strictEqual(res.artifacts[0].sha256, res.artifacts[1].sha256);
  const content = fs.readFileSync(res.artifacts[1].path, 'utf8');
  assert.ok(content.includes('owner@doitwithai.tools') && content.includes('e6@x.io') && !content.includes('e7@x.io'));
});

test('v5.3.0 Test 6 (Phase 3): native-tool-agent.cjs registers cross-app workflow tools and expands round budget to 5', () => {
  assert.strictEqual(shouldOfferCrossAppSwitchTools('switch to that tab, copy 6 emails, paste in notepad, save to D drive'), true);
  const ntaSrc = fs.readFileSync(path.join(ROOT, 'desktop/conversation-core/native-tool-agent.cjs'), 'utf8');
  assert.ok(ntaSrc.includes('CROSS_APP_SWITCH_TOOL'), 'native-tool-agent.cjs must import CROSS_APP_SWITCH_TOOL');
  assert.ok(ntaSrc.includes('CROSS_APP_TRANSFER_TOOL'), 'native-tool-agent.cjs must import CROSS_APP_TRANSFER_TOOL');
  assert.ok(ntaSrc.includes("shouldOfferCrossAppSwitchTools(text)?5:3"), 'native-tool-agent.cjs must allow 5 tool rounds for cross-app workflows');
});
