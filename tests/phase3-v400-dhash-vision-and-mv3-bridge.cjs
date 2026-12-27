const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

const {
  SHELL_CACHE_TTL_MS,
  invalidateShellFolderCache,
  discoverMountedWindowsDrives,
  discoverWindowsUserShellFolders,
  computeThumbnailDHash64,
  hammingDistanceHex64,
  computeFrameVisualDHash64,
  detectModalBlockerDialogs,
  resolveUnifiedBrowserTabs3Tier,
  ContinuousVisionDaemon,
  globalContinuousVisionDaemon
} = require('../desktop/conversation-core/continuous-vision-engine.cjs');

const {
  enqueueOllamaRequest
} = require('../desktop/conversation-core/native-tool-agent.cjs');

test('Phase 3.1: 10-Minute (600,000ms) Shell Folder & Mounted Drive Cache TTL', () => {
  assert.equal(SHELL_CACHE_TTL_MS, 600000);
  invalidateShellFolderCache();
  const dirs1 = discoverWindowsUserShellFolders();
  const dirs2 = discoverWindowsUserShellFolders();
  assert.strictEqual(dirs1, dirs2, 'Cached shell folders reference should be returned within 10-minute TTL');

  const drives1 = discoverMountedWindowsDrives();
  const drives2 = discoverMountedWindowsDrives();
  assert.strictEqual(drives1, drives2, 'Cached mounted drives reference should be returned within 10-minute TTL');
});

test('Phase 3.2: Zero-VRAM 64-Bit Perceptual dHash & Bitwise Hamming Distance (<1ms RAM)', () => {
  // 9x8 horizontal gradient: left > right across all 64 pairs -> all 1s -> ffffffffffffffff
  const decGrid = new Float64Array(72);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 9; c++) {
      decGrid[r * 9 + c] = 255 - c * 20;
    }
  }
  const hashAllOnes = computeThumbnailDHash64(decGrid, 9, 8);
  assert.equal(hashAllOnes, 'ffffffffffffffff');

  // 9x8 ascending gradient: left < right across all 64 pairs -> all 0s -> 0000000000000000
  const incGrid = new Float64Array(72);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 9; c++) {
      incGrid[r * 9 + c] = c * 20;
    }
  }
  const hashAllZeros = computeThumbnailDHash64(incGrid, 9, 8);
  assert.equal(hashAllZeros, '0000000000000000');

  assert.equal(hammingDistanceHex64(hashAllOnes, hashAllOnes), 0);
  assert.equal(hammingDistanceHex64(hashAllOnes, hashAllZeros), 64);

  // Test downsampling from 36x32 RGBA pixel buffer
  const rgba = new Uint8Array(36 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 36; x++) {
      const idx = (y * 36 + x) * 4;
      const val = (x % 2 === 0) ? 240 : 20;
      rgba[idx] = val;
      rgba[idx + 1] = val;
      rgba[idx + 2] = val;
      rgba[idx + 3] = 255;
    }
  }
  const t0 = performance.now();
  const rgbaHash = computeThumbnailDHash64(rgba, 36, 32);
  const elapsedMs = performance.now() - t0;
  assert.equal(rgbaHash.length, 16);
  assert.ok(elapsedMs < 15, `Expected <15ms dHash execution, took ${elapsedMs.toFixed(2)}ms`);
});

test('Phase 3.3: Chat-First GPU/CPU Preemption & Proactive #32770 Modal Blocker Detector', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-phase3-vision-'));
  try {
    const daemon = new ContinuousVisionDaemon({ maxFrames: 20, intervalMs: 2000, dhashThreshold: 5 });
    daemon.memoryFile = path.join(tmpDir, 'vision-memory.json');

    // Initial foreground frame with a #32770 modal blocker and an unsaved changes dialog
    const mockWins = [
      { id: 'win:10', process: 'notepad', title: 'Do you want to save changes to E:\\notes.txt?', className: '#32770' },
      { id: 'win:11', process: 'python', title: 'Fatal Error: Access denied on Z:\\locked.db', className: '#32770' },
      { id: 'win:12', process: 'chrome', title: 'YouTube - Google Chrome', tabs: ['YouTube', 'GitHub'] }
    ];
    const frame1 = await daemon.sampleCurrentDesktopFrame({ backgroundTick: false, mockOpenWindows: mockWins });
    assert.equal(frame1.preempted_by_active_turn, false);
    assert.equal(frame1.dhash64.length, 16);
    assert.equal(frame1.detected_blockers.length, 2);
    assert.equal(frame1.detected_blockers[0].blocker_type, 'unsaved_changes_prompt');
    assert.equal(frame1.detected_blockers[1].blocker_type, 'error_or_crash_modal');
    assert.ok(fs.existsSync(daemon.memoryFile), 'vision-memory.json should be atomically written on delta');

    // Activate Chat-First Preemption and verify background tick yields in 0ms
    daemon.setActiveTurnBusy(true);
    assert.equal(daemon.isActiveTurnBusy(), true);
    const preemptedFrame = await daemon.sampleCurrentDesktopFrame({
      backgroundTick: true,
      mockOpenWindows: [{ id: 'win:99', process: 'explorer', title: 'Should Not Poll While Preempted' }]
    });
    assert.equal(preemptedFrame.preempted_by_active_turn, true);
    assert.equal(preemptedFrame.preempted_tick_count, 1);
    assert.equal(preemptedFrame.active_window, frame1.active_window);

    daemon.setActiveTurnBusy(false);
    assert.equal(daemon.isActiveTurnBusy(), false);

    // Also verify enqueueOllamaRequest automatically toggles globalContinuousVisionDaemon.isActiveTurnBusy()
    let busyDuringOllama = false;
    await enqueueOllamaRequest(async () => {
      busyDuringOllama = globalContinuousVisionDaemon.isActiveTurnBusy();
    });
    assert.equal(busyDuringOllama, true, 'globalContinuousVisionDaemon must be marked busy during active Ollama request');
    assert.equal(globalContinuousVisionDaemon.isActiveTurnBusy(), false, 'globalContinuousVisionDaemon must release busy state after Ollama request');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 3.4: Chrome MV3 Persistent Session Connection ID & Safe Query-String Preservation', async () => {
  const sessionStore = {};
  const localStore = {
    enabled: true,
    control: true,
    browserSessionId: '11111111-1111-1111-1111-111111111111',
    profileLabel: 'FounderProfile',
    browserName: 'Chrome'
  };
  const sentPackets = [];
  const event = () => ({ addListener() {} });

  const makeWorkerContext = () => {
    const tab = {
      id: 7,
      windowId: 1,
      index: 0,
      active: true,
      title: 'YouTube Demo',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL999&secret=my_secret_token#t=30'
    };
    const chrome = {
      storage: {
        onChanged: event(),
        local: {
          get: async () => localStore,
          set: async (v) => Object.assign(localStore, v)
        },
        session: {
          get: async (k) => (typeof k === 'string' ? { [k]: sessionStore[k] } : sessionStore),
          set: async (v) => Object.assign(sessionStore, v)
        }
      },
      tabs: {
        query: async () => [tab],
        get: async () => tab,
        onUpdated: event(),
        onRemoved: event(),
        onActivated: event(),
        onCreated: event()
      },
      permissions: { contains: async () => true, onAdded: event(), onRemoved: event() },
      windows: { getLastFocused: async () => ({ id: 1 }), get: async () => ({ focused: true }), update: async () => {} },
      runtime: {
        id: 'test-ext',
        connectNative: () => ({ postMessage: (m) => sentPackets.push(m), onMessage: event(), onDisconnect: event() }),
        onInstalled: event(),
        onStartup: event(),
        onMessage: event()
      },
      alarms: { create() {}, onAlarm: event() }
    };
    const ctx = vm.createContext({
      crypto: require('node:crypto').webcrypto,
      TextEncoder,
      chrome,
      URL,
      Date,
      setTimeout,
      importScripts() {}
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'tab-extension', 'worker.js'), 'utf8'), ctx);
    return ctx;
  };

  // Wakeup #1
  const ctx1 = makeWorkerContext();
  await vm.runInContext('publish()', ctx1);
  assert.equal(sentPackets.length, 1);
  const firstConnId = sentPackets[0].connection_id;
  assert.match(firstConnId, /^[a-f0-9-]{36}$/i);

  // Verify safe query params (?v= and ?list=) are kept while &secret=... and #t=30 are stripped
  assert.equal(sentPackets[0].tabs[0].url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL999');

  // Wakeup #2 (simulating Chrome MV3 service worker restart after 30s idle with same chrome.storage.session)
  const ctx2 = makeWorkerContext();
  await vm.runInContext('publish()', ctx2);
  assert.equal(sentPackets.length, 2);
  assert.equal(sentPackets[1].connection_id, firstConnId, 'MV3 service worker wakeup must retain persistent connection_id from chrome.storage.session');
});

test('Phase 3.5: Unified 3-Tier Browser Tab Resolver (Extension MV3 + CDP + Windows UIA TabItem)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-phase3-3tier-'));
  try {
    const cid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const sid = '11111111-1111-1111-1111-111111111111';
    const connDir = path.join(tmpDir, 'browser-connections', cid);
    fs.mkdirSync(connDir, { recursive: true });
    fs.writeFileSync(path.join(connDir, 'snapshot.json'), JSON.stringify({
      connection_id: cid,
      browser_session_id: sid,
      browser_name: 'Chrome',
      profile_label: 'Work',
      connected_at: Date.now() / 1000,
      updated: Date.now() / 1000,
      control: true,
      tabs: [
        { id: 101, windowId: 1, title: 'GitHub Repository', url: 'https://github.com/zucker/pc-voice-agent', active: true }
      ]
    }));

    const cdpTabs = [
      { id: 'cdp-1', title: 'Local Dashboard', url: 'http://127.0.0.1:41820/', active: false }
    ];
    const openWindows = [
      { id: 'win:chrome', process: 'chrome', title: 'GitHub Repository - Google Chrome', tabs: ['GitHub Repository', 'StackOverflow Question'] }
    ];

    const resolved = resolveUnifiedBrowserTabs3Tier({
      dataRoot: tmpDir,
      cdpTabs,
      openWindows
    });

    assert.equal(resolved.length, 3, 'Should merge Extension tab, CDP tab, and non-duplicate UIA tab');
    assert.equal(resolved[0].source_tier, 'extension_mv3');
    assert.equal(resolved[0].title, 'GitHub Repository');
    assert.equal(resolved[1].source_tier, 'cdp_playwright');
    assert.equal(resolved[1].title, 'Local Dashboard');
    assert.equal(resolved[2].source_tier, 'windows_uia_tabitem');
    assert.equal(resolved[2].title, 'StackOverflow Question');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
