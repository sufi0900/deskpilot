'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
  generateSetOfMarkOverlayPlan,
  resolveSetOfMarkBadge,
  verifyPostActionOutcome4Tier
} = require('../desktop/conversation-core/visual-diagnostic-supervisor.cjs');
const { computeThumbnailDHash64 } = require('../desktop/conversation-core/continuous-vision-engine.cjs');
const { TextSession } = require('../desktop/conversation-core/text-session.cjs');
const { ChatStore } = require('../desktop/chat-store.cjs');

test('Phase 5.1: Set-of-Mark (SoM) Visual Badge Overlay Planner & Coordinate Resolver', () => {
  const uiaControls = [
    { name: 'Save Project', controlType: 'Button', automationId: 'btnSave', bounds: { x: 100, y: 200, width: 120, height: 40 }, windowTitle: 'VS Code' },
    { name: 'Search Input', controlType: 'Edit', automationId: 'txtSearch', bounds: { x: 300, y: 80, width: 400, height: 36 }, windowTitle: 'Chrome' }
  ];
  const openWindows = [
    { title: 'D:\\Projects\\doitwithai - File Explorer', name: 'explorer', bounds: { x: 40, y: 40, width: 800, height: 600 } }
  ];

  const plan = generateSetOfMarkOverlayPlan(openWindows, uiaControls, { width: 1920, height: 1080 });
  assert.equal(plan.badge_count, 3);
  assert.equal(plan.badges[0].tag, '[1]');
  assert.equal(plan.badges[0].cx, 160);
  assert.equal(plan.badges[0].cy, 220);
  assert.ok(plan.prompt_legend.includes('[1] Button "Save Project" @ (160, 220)'));

  const byId = resolveSetOfMarkBadge(plan, '[2]');
  assert.ok(byId);
  assert.equal(byId.label, 'Search Input');
  assert.equal(byId.cx, 500);
  assert.equal(byId.cy, 98);

  const byLabel = resolveSetOfMarkBadge(plan, 'doitwithai');
  assert.ok(byLabel);
  assert.equal(byLabel.badge_id, 3);
  assert.equal(byLabel.kind, 'desktop_window');
});

test('Phase 5.2: Deterministic 4-Tier Post-Action Verification Matrix (Filesystem, Topology, UIA Read-Back & 64-Bit dHash)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-phase5-verify-'));
  const targetFile = path.join(tmpDir, 'audit-report.md');
  fs.writeFileSync(targetFile, '# Grand Master v4.0.0 Audit\nVerified 100%.', 'utf8');

  // Tier 1: Filesystem & SHA-256 Receipt Verification
  const t1 = verifyPostActionOutcome4Tier({
    actionKind: 'save_to_disk',
    targetPath: targetFile
  });
  assert.equal(t1.verified, true);
  assert.equal(t1.primary_tier, 'tier1_filesystem_receipt');
  assert.equal(t1.details.tier1_filesystem.exists, true);
  assert.ok(t1.details.tier1_filesystem.sha256.length === 64);

  // Tier 2: Window / Folder / Tab Topology Delta Verification
  const t2 = verifyPostActionOutcome4Tier({
    actionKind: 'close_explorer_folder',
    targetQuery: 'doitwithai',
    beforeState: {
      open_windows: [
        { title: 'D:\\doitwithai - File Explorer', name: 'explorer' },
        { title: 'Visual Studio Code', name: 'Code' }
      ]
    },
    afterState: {
      open_windows: [
        { title: 'Visual Studio Code', name: 'Code' }
      ]
    }
  });
  assert.equal(t2.verified, true);
  assert.equal(t2.primary_tier, 'tier2_topology_delta');
  assert.equal(t2.details.tier2_topology.before_window_matches, 1);
  assert.equal(t2.details.tier2_topology.after_window_matches, 0);

  // Tier 3: UIA ValuePattern / TextPattern Read-Back Verification
  const t3 = verifyPostActionOutcome4Tier({
    actionKind: 'type_text',
    expectedText: 'AI SEO ranking strategy',
    afterState: {
      uia_text: 'Drafting article on AI SEO ranking strategy for 2026.'
    }
  });
  assert.equal(t3.verified, true);
  assert.equal(t3.primary_tier, 'tier3_uia_dom_readback');

  // Tier 4: Perceptual 64-Bit dHash Visual Delta Verification (0.0 MB VRAM)
  const gridBefore = Array.from({ length: 72 }, (_, idx) => (idx % 9) * 25);
  const gridAfter = Array.from({ length: 72 }, (_, idx) => ((8 - (idx % 9)) * 25));
  const hashBefore = computeThumbnailDHash64(gridBefore);
  const hashAfter = computeThumbnailDHash64(gridAfter);

  const t4 = verifyPostActionOutcome4Tier({
    actionKind: 'click_control',
    beforeState: { dhash64: hashBefore },
    afterState: { dhash64: hashAfter },
    dHashThreshold: 5
  });
  assert.equal(t4.verified, true);
  assert.equal(t4.primary_tier, 'tier4_perceptual_dhash');
  assert.ok(t4.hamming_distance >= 5);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Phase 5.3: AgentOS Mission Control Live State & 1-Click Action Endpoints (/text-chat/mission-control)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-phase5-mc-'));
  const store = new ChatStore(tmpDir, {
    isEncryptionAvailable: () => false,
    encryptString: s => Buffer.from(s),
    decryptString: b => b.toString('utf8')
  });
  const session = new TextSession({
    store,
    getGeminiKey: () => '',
    requestImpl: async () => ({}),
    fetchImpl: async () => ({ ok: true, json: async () => ({}) })
  });

  const mcState = await session.route('GET', '/text-chat/mission-control', {});
  assert.equal(mcState.ok, true);
  assert.equal(mcState.vram_profile.num_ctx, 4096);
  assert.equal(mcState.vram_profile.keep_alive, '30m');
  assert.equal(mcState.vram_profile.dhash_vram_mb, 0);
  assert.ok(Array.isArray(mcState.open_windows));
  assert.ok(Array.isArray(mcState.browser_tabs));
  assert.ok(Array.isArray(mcState.mounted_drives));

  const actRes = await session.route('POST', '/text-chat/mission-control', {
    action: 'close_folder',
    target: 'Z:\\NonExistentTestFolder'
  });
  assert.equal(actRes.action, 'close_folder');
  assert.ok(actRes.state && actRes.state.ok === true);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Phase 5.4: AgentOS Mission Control UI & Bundle Audit (Zero Hardcoded GPT-6.1, Live Search Tree, Mission Control Drawer)', () => {
  const jsx = fs.readFileSync(path.join(__dirname, '../ui/TextConversation.jsx'), 'utf8');
  const distJs = fs.readFileSync(path.join(__dirname, '../dist/app.js'), 'utf8');
  const distCss = fs.readFileSync(path.join(__dirname, '../dist/style.css'), 'utf8');

  assert.equal(jsx.includes('Released GPT-6.1'), false, 'ui/TextConversation.jsx must not contain hardcoded Released GPT-6.1');
  assert.equal(distJs.includes('Released GPT-6.1'), false, 'dist/app.js must not contain hardcoded Released GPT-6.1');
  assert.equal(jsx.includes('if(true||!rawSteps.length)return null;'), true, 'ui/TextConversation.jsx must preserve v0.96.0 live-only search tree contract');
  assert.equal(distJs.includes('if(true||!_rawSteps.length)return null;'), true, 'dist/app.js must preserve v0.96.0 live-only search tree contract');

  assert.ok(jsx.includes('pcva-mission-control-btn'), 'ui/TextConversation.jsx must include Mission Control toggle button');
  assert.ok(jsx.includes('mission-control-drawer'), 'ui/TextConversation.jsx must include Mission Control drawer');
  assert.ok(distJs.includes('pcva-mission-control-btn'), 'dist/app.js must include Mission Control toggle button');
  assert.ok(distJs.includes('mission-control-drawer'), 'dist/app.js must include Mission Control drawer');
  assert.ok(distCss.includes('.mission-control-drawer'), 'dist/style.css must include Mission Control drawer styles');
});

test('Phase 5.5: Grand Master v4.0.0 Cross-Phase Unified Contract Audit (Phases 1–5)', () => {
  const ntfsAtomic = require('../desktop/ntfs-atomic.cjs');
  const warmDaemon = require('../desktop/conversation-core/windows-warm-daemon.cjs');
  const visionEngine = require('../desktop/conversation-core/continuous-vision-engine.cjs');
  const transcriptRefiner = require('../desktop/transcript-refiner.cjs');
  const codingEngine = require('../desktop/conversation-core/coding-agent-engine.cjs');

  assert.equal(typeof ntfsAtomic.writeAtomicSync, 'function');
  assert.equal(typeof warmDaemon.WindowsWarmDaemon, 'function');
  assert.equal(typeof visionEngine.computeThumbnailDHash64, 'function');
  assert.equal(typeof visionEngine.resolveUnifiedBrowserTabs3Tier, 'function');
  assert.equal(typeof transcriptRefiner.TranscriptRefiner, 'function');
  assert.equal(typeof transcriptRefiner.VoiceBargeInController, 'function');
  assert.equal(typeof codingEngine.applyMultiFileAtomicPatchTransaction, 'function');
  assert.equal(typeof generateSetOfMarkOverlayPlan, 'function');
  assert.equal(typeof verifyPostActionOutcome4Tier, 'function');
});
