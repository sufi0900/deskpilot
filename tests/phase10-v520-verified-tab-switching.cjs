'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readChromiumSessionTabsZeroLock } = require('../desktop/conversation-core/aci-world-state-index.cjs');
const { resolveCleanDesktopAction } = require('../desktop/conversation-core/clean-tool-bus.cjs');
const { ChatStore } = require('../desktop/chat-store.cjs');
const { TextSession } = require('../desktop/conversation-core/text-session.cjs');

const ROOT = path.resolve(__dirname, '..');

test('v5.2.0 Test 1 (Phase 1): Live browser inventory never leaks phantom SNSS/closed-window tabs without explicit test buffers', () => {
  const liveFallback = readChromiumSessionTabsZeroLock();
  assert.ok(Array.isArray(liveFallback), 'readChromiumSessionTabsZeroLock must return an array');
  assert.strictEqual(liveFallback.length, 0, 'Live invocation without customSessionBuffers must return 0 phantom SNSS tabs');

  // Verify explicit test buffer mode still parses URLs cleanly for unit tests
  const fakeSnss = Buffer.from('prefix https://example.com/live-test-tab suffix', 'latin1');
  const parsed = readChromiumSessionTabsZeroLock({ customSessionBuffers: [{ browser: 'chrome', buffer: fakeSnss }] });
  assert.ok(parsed.some(t => String(t.url || '').includes('https://example.com/live-test-tab')), 'Explicit customSessionBuffers should still parse for tests');
});

test('v5.2.0 Test 2 (Phase 1): PowerShell window/capture scripts force UTF-8 stdout encoding to prevent Urdu/Hindi ???? corruption', () => {
  const src = fs.readFileSync(path.join(ROOT, 'desktop/conversation-core/continuous-vision-engine.cjs'), 'utf8');
  const utf8Matches = src.match(/\[Console\]::OutputEncoding\s*=\s*New-Object\s+System\.Text\.UTF8Encoding\(\$false\)/g) || [];
  assert.ok(utf8Matches.length >= 2, `Expected UTF-8 OutputEncoding in both psFastList and psWinScript, found ${utf8Matches.length}`);
});

test('v5.2.0 Test 3 (Phase 2): inspect-tabs.ps1 implements 4-step verified tab switching with AttachThreadInput, UIA Select, BoundingRectangle click, Ctrl+1..8, and Pinned cleanup', () => {
  const ps1 = fs.readFileSync(path.join(ROOT, 'desktop/conversation-core/inspect-tabs.ps1'), 'utf8');
  assert.ok(ps1.includes('TabFocusWin32'), 'inspect-tabs.ps1 must define TabFocusWin32 helper');
  assert.ok(ps1.includes('AttachThreadInput'), 'inspect-tabs.ps1 must use AttachThreadInput for reliable foreground focus');
  assert.ok(ps1.includes('ForceForeground'), 'inspect-tabs.ps1 must call ForceForeground');
  assert.ok(ps1.includes('SelectionItemPattern'), 'inspect-tabs.ps1 must attempt UIA SelectionItemPattern.Select()');
  assert.ok(ps1.includes('BoundingRectangle'), 'inspect-tabs.ps1 must include DPI-aware BoundingRectangle physical click fallback');
  assert.ok(ps1.includes('ClickAt'), 'inspect-tabs.ps1 must expose ClickAt physical click helper');
  assert.ok(/Pinned/i.test(ps1), 'inspect-tabs.ps1 must strip "– Pinned" suffix during target matching');
});

test('v5.2.0 Test 4 (Phase 2): WinCapHelper uses AttachThreadInput + ForceForeground retry before window capture', () => {
  const src = fs.readFileSync(path.join(ROOT, 'desktop/conversation-core/continuous-vision-engine.cjs'), 'utf8');
  assert.ok(src.includes('WinCapHelper'), 'continuous-vision-engine.cjs must define WinCapHelper');
  assert.ok(src.includes('AttachThreadInput'), 'WinCapHelper must use AttachThreadInput');
  assert.ok(src.includes('ForceForeground'), 'WinCapHelper must call ForceForeground before capture');
});

test('v5.2.0 Test 5 (Phase 2): Compound Notepad tab switch + Save to arbitrary Drive A:-Z: resolves cleanly and strips . Unmodified/. Modified suffixes', () => {
  const actE = resolveCleanDesktopAction('switch to Final-Architecture-Notes.txt. Unmodified and save it to E drive');
  assert.ok(actE, 'Must resolve compound switch + save action for E drive');
  assert.strictEqual(actE.intent, 'focus_or_switch_target');
  assert.strictEqual(actE.scope, 'notepad');
  assert.strictEqual(actE.saveToDrive, 'E');
  assert.strictEqual(actE.targetQuery, 'Final-Architecture-Notes.txt');

  const actZ = resolveCleanDesktopAction('switch to budget-plan.txt. Modified and save to Z: drive');
  assert.ok(actZ, 'Must resolve compound switch + save action for arbitrary Z: drive');
  assert.strictEqual(actZ.intent, 'focus_or_switch_target');
  assert.strictEqual(actZ.scope, 'notepad');
  assert.strictEqual(actZ.saveToDrive, 'Z');
  assert.strictEqual(actZ.targetQuery, 'budget-plan.txt');
});

test('v5.2.0 Test 6 (Phase 3): Per-turn elapsed_ms/elapsed_sec persists in ChatStore, records on TextSession turns, and renders Worked for badge in UI & dist bundle', async () => {
  // 1. ChatStore persistence
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v520-'));
  const safe = {
    isEncryptionAvailable: () => true,
    encryptString: s => Buffer.from(s, 'utf8'),
    decryptString: b => b.toString('utf8')
  };
  const store = new ChatStore(tmpDir, safe);
  const active = store.list().active;
  store.append(active, { role: 'user', text: 'hello' });
  store.append(active, { role: 'assistant', text: 'hi there', elapsed_ms: 125400, elapsed_sec: 125.4 });
  const persisted = store.history(active).messages.at(-1);
  assert.strictEqual(persisted.elapsed_ms, 125400);
  assert.strictEqual(persisted.elapsed_sec, 125.4);

  // 2. TextSession fast-path turn records elapsed_ms & elapsed_sec
  const session = new TextSession({ store, nativeToolAgent: true });
  const turnRes = await session.send({ text: 'what u see', provider: 'ollama', model: 'qwen3:4b' });
  assert.strictEqual(turnRes.status, 'replied');
  assert.ok(Number.isFinite(turnRes.elapsed_ms) && turnRes.elapsed_ms >= 1, 'Fast-path turn must return elapsed_ms');
  assert.ok(Number.isFinite(turnRes.elapsed_sec) && turnRes.elapsed_sec >= 0.1, 'Fast-path turn must return elapsed_sec');
  const savedMsg = store.history(active).messages.at(-1);
  assert.strictEqual(savedMsg.elapsed_ms, turnRes.elapsed_ms, 'Persisted assistant message must store elapsed_ms');

  // 3. UI source & dist bundle include Worked for badge & CSS
  const jsx = fs.readFileSync(path.join(ROOT, 'ui/TextConversation.jsx'), 'utf8');
  const distJs = fs.readFileSync(path.join(ROOT, 'dist/app.js'), 'utf8');
  const distCss = fs.readFileSync(path.join(ROOT, 'dist/style.css'), 'utf8');
  assert.ok(jsx.includes('formatWorkedDuration'), 'ui/TextConversation.jsx must define formatWorkedDuration');
  assert.ok(jsx.includes('bubble-worked-badge'), 'ui/TextConversation.jsx must render bubble-worked-badge');
  assert.ok(distJs.includes('bubble-worked-badge') && distJs.includes('Worked for '), 'dist/app.js must include Worked for badge');
  assert.ok(distCss.includes('.bubble-worked-badge'), 'dist/style.css must style .bubble-worked-badge');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
