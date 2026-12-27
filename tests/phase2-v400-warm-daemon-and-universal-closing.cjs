'use strict';

// Phase 2 (v4.0.0 Grand Master Blueprint) — Comprehensive Verification Suite
// Tests:
// 1. WindowsWarmDaemon lifecycle & clean shutdown (desktop/conversation-core/windows-warm-daemon.cjs)
// 2. Universal Explorer Folder & Drive Closing (close_explorer_folder) across A:–Z: and shell folders
// 3. Universal Tab, Open-File & Window Closing with Unsaved (*) Draft Protection (close_window_tab, close_open_file, close_desktop_window, checkDestructiveActionGate)
// 4. Windows Restart Manager (rstrtmgr.dll) File-Lock Inspector (inspect_file_locks) & Multi-Step DAG FILE_LOCKED_BY_PROCESS guard
// 5. Clipboard-Free UIA TextPattern / ValuePattern Document Reading (read_window_uia_text)
// 6. Multi-Step PC DAG with first-class close_target nodes ("create folder -> copy file -> open folder -> close folder")

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { WindowsWarmDaemon } = require('../desktop/conversation-core/windows-warm-daemon.cjs');
const { getAtomicSkill, listAtomicSkills } = require('../desktop/conversation-core/atomic-skill-registry.cjs');
const { checkDestructiveActionGate, executeReactSkillLoop } = require('../desktop/conversation-core/react-skill-executor.cjs');
const {
  detectUniversalInAppOrShellIntent,
  executeUniversalInAppOrShellAction
} = require('../desktop/conversation-core/app-uia-vision-controller.cjs');
const {
  detectMultiStepPcDagIntent,
  executeMultiStepPcDag
} = require('../desktop/conversation-core/multi-step-dag-orchestrator.cjs');

test('Phase 2.1 — WindowsWarmDaemon lifecycle and registered universal closing skills', () => {
  const daemon = new WindowsWarmDaemon();
  assert.strictEqual(typeof daemon.executeSync, 'function');
  assert.strictEqual(typeof daemon.executeAsync, 'function');
  daemon.shutdown();
  assert.strictEqual(daemon.proc, null);

  const skillIds = listAtomicSkills().map(s => s.id);
  for (const requiredSkill of [
    'close_explorer_folder',
    'close_window_tab',
    'close_open_file',
    'close_desktop_window',
    'inspect_file_locks',
    'read_window_uia_text'
  ]) {
    assert.ok(skillIds.includes(requiredSkill), `Skill ${requiredSkill} must be registered in ATOMIC_SKILLS`);
  }
});

test('Phase 2.2 — Universal Explorer Folder & Drive Closing across A:–Z: and natural shell phrasings', async () => {
  process.env.PC_AGENT_HEADLESS_TEST = '1';

  // 1. Atomic skill direct invocation across drives A:–Z:
  const closeD = await getAtomicSkill('close_explorer_folder').execute({ folder_target: 'D:\\Reports' });
  assert.strictEqual(closeD.ok, true);
  assert.strictEqual(closeD.method, 'shell_com_quit');
  assert.strictEqual(closeD.closed_folders[0].path, 'D:\\Reports');

  const closeZ = await getAtomicSkill('close_explorer_folder').execute({ folder_target: 'Z:\\Archive_2026' });
  assert.strictEqual(closeZ.ok, true);
  assert.strictEqual(closeZ.closed_folders[0].path, 'Z:\\Archive_2026');

  // 2. Natural-language detection & execution via app-uia-vision-controller
  const intentDownloads = detectUniversalInAppOrShellIntent('close the Downloads folder');
  assert.ok(intentDownloads);
  assert.strictEqual(intentDownloads.kind, 'close_explorer_folder');
  const execDownloads = executeUniversalInAppOrShellAction(intentDownloads);
  assert.strictEqual(execDownloads.ok, true);
  assert.strictEqual(execDownloads.action_performed, 'close_explorer_folder');

  const intentDriveE = detectUniversalInAppOrShellIntent('close E:\\FounderHub\\SEO folder');
  assert.ok(intentDriveE);
  assert.strictEqual(intentDriveE.kind, 'close_explorer_folder');
  assert.strictEqual(intentDriveE.folderTarget, 'E:\\FounderHub\\SEO');
});

test('Phase 2.3 — Universal Tab, File & Window Closing with Unsaved (*) Draft Protection', async () => {
  process.env.PC_AGENT_HEADLESS_TEST = '1';
  const mockTabs = [
    { index: 1, name: 'notes.txt', is_active: false, is_dirty: false },
    { index: 2, name: '*ai-seo-draft.txt', is_active: true, is_dirty: true }
  ];

  // 1. Closing clean tab #1 succeeds immediately
  const cleanClose = await getAtomicSkill('close_window_tab').execute({
    window_target: 'Notepad',
    tab_index: 1,
    mockTabs
  });
  assert.strictEqual(cleanClose.ok, true);
  assert.strictEqual(cleanClose.closed_tab, 'notes.txt');
  assert.strictEqual(cleanClose.tabs_before, 2);
  assert.strictEqual(cleanClose.tabs_after, 1);

  // 2. Closing dirty (*) tab #2 without confirmation is blocked by DIRTY_TAB_CLOSE_BLOCKED
  const dirtyClose = await getAtomicSkill('close_window_tab').execute({
    window_target: 'Notepad',
    tab_index: 2,
    mockTabs
  });
  assert.strictEqual(dirtyClose.ok, false);
  assert.strictEqual(dirtyClose.blocked, true);
  assert.strictEqual(dirtyClose.code, 'DIRTY_TAB_CLOSE_BLOCKED');

  // 3. Closing dirty (*) open file by name via close_open_file is also blocked unless force_close=true
  const dirtyFileClose = await getAtomicSkill('close_open_file').execute({
    file_target: 'D:\\Articles\\*ai-seo-draft.txt',
    window_target: 'Notepad',
    mockTabs
  });
  assert.strictEqual(dirtyFileClose.ok, false);
  assert.strictEqual(dirtyFileClose.code, 'DIRTY_TAB_CLOSE_BLOCKED');

  const forcedFileClose = await getAtomicSkill('close_open_file').execute({
    file_target: 'D:\\Articles\\*ai-seo-draft.txt',
    window_target: 'Notepad',
    force_close: true,
    mockTabs
  });
  assert.strictEqual(forcedFileClose.ok, true);

  // 4. ReAct checkDestructiveActionGate blocks closing dirty tabs when userConfirmed is false
  const gateRes = checkDestructiveActionGate({
    skillId: 'close_window_tab',
    args: { window_target: 'Notepad', tab_index: 2 },
    state: { inspectedTabs: { Notepad: mockTabs } },
    userConfirmed: false
  });
  assert.strictEqual(gateRes.allowed, false);
  assert.strictEqual(gateRes.code, 'DIRTY_TAB_CLOSE_BLOCKED');

  // 5. Natural-language "close the second tab in Notepad" respects dirty (*) guard
  const nlCloseIntent = detectUniversalInAppOrShellIntent('close the second tab in Notepad');
  assert.ok(nlCloseIntent);
  assert.strictEqual(nlCloseIntent.kind, 'close_app_tab');
  assert.strictEqual(nlCloseIntent.tabIndex, 2);
  const nlBlocked = executeUniversalInAppOrShellAction(nlCloseIntent, { mockTabs });
  assert.strictEqual(nlBlocked.ok, false);
  assert.strictEqual(nlBlocked.code, 'DIRTY_TAB_CLOSE_BLOCKED');
});

test('Phase 2.4 — Clipboard-Free UIA TextPattern Reading & Restart Manager (rstrtmgr.dll) File-Lock Inspection', async () => {
  process.env.PC_AGENT_HEADLESS_TEST = '1';

  // 1. Clipboard-free UIA TextPattern document_text reading
  const uiaRead = await getAtomicSkill('read_window_uia_text').execute({ window_target: 'Notepad' });
  assert.strictEqual(uiaRead.ok, true);
  assert.ok(uiaRead.document_text.includes('UIA TextPattern'));

  // 2. Restart Manager inspect_file_locks skill
  const lockCheck = await getAtomicSkill('inspect_file_locks').execute({
    file_path: 'E:\\Finance\\budget-2026.xlsx',
    mockLocks: [{ pid: 4812, app_name: 'Microsoft Excel', restartable: true }]
  });
  assert.strictEqual(lockCheck.ok, true);
  assert.strictEqual(lockCheck.is_locked, true);
  assert.strictEqual(lockCheck.locking_processes[0].app_name, 'Microsoft Excel');
});

test('Phase 2.5 — Multi-Step Cross-Drive DAG with close_target node and pre-flight file-lock guard', () => {
  process.env.PC_AGENT_HEADLESS_TEST = '1';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-phase2-dag-'));
  try {
    const downloadsDir = path.join(tmpDir, 'Downloads');
    const archiveDir = path.join(tmpDir, 'Archive_D');
    fs.mkdirSync(downloadsDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });
    const srcFile = path.join(downloadsDir, 'seo-report.txt');
    fs.writeFileSync(srcFile, 'Verified AI SEO Report Content 2026', 'utf8');

    // 1. Pre-flight lock guard blocks moving a file that is locked by Word/Excel, preserving the source file
    const lockedDag = detectMultiStepPcDagIntent(
      `open ${downloadsDir}, then move ${srcFile} to ${archiveDir}, and then close ${downloadsDir}`,
      { extraSearchDirs: [tmpDir, downloadsDir, archiveDir] }
    );
    assert.ok(lockedDag, 'Must parse 3-step open -> move -> close DAG');
    assert.strictEqual(lockedDag.steps.length, 3);
    assert.strictEqual(lockedDag.steps[2].type, 'close_target');

    const blockedExec = executeMultiStepPcDag(lockedDag, {
      extraSearchDirs: [tmpDir, downloadsDir, archiveDir],
      mockLocks: [{ pid: 7120, app_name: 'Microsoft Word (WINWORD.EXE)' }]
    });
    assert.strictEqual(blockedExec.ok, false);
    assert.strictEqual(blockedExec.checkpoints[1].code, 'FILE_LOCKED_BY_PROCESS');
    assert.strictEqual(fs.existsSync(srcFile), true, 'Locked source file must remain untouched');
    // Remove partial copy created before unlink check if any
    const partialDest = path.join(archiveDir, 'seo-report.txt');
    if (fs.existsSync(partialDest)) fs.unlinkSync(partialDest);

    // 2. When unlocked, the full 3-step DAG (open Downloads -> move seo-report.txt to Archive_D -> close Downloads) succeeds 100%!
    const cleanExec = executeMultiStepPcDag(lockedDag, {
      extraSearchDirs: [tmpDir, downloadsDir, archiveDir]
    });
    assert.strictEqual(cleanExec.ok, true);
    assert.strictEqual(cleanExec.checkpoints.length, 3);
    assert.strictEqual(cleanExec.checkpoints[0].type, 'open_target');
    assert.strictEqual(cleanExec.checkpoints[1].type, 'move_file');
    assert.strictEqual(cleanExec.checkpoints[2].type, 'close_target');
    assert.strictEqual(fs.existsSync(partialDest), true);
    assert.strictEqual(fs.existsSync(srcFile), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
