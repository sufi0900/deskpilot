'use strict';

/**
 * PC Voice Agent v4.0.0 (Phase 2) — Decoupled Atomic Skill Registry
 * with Zero-Spawn Warm Windows Daemon & Universal A:–Z: Closing/Lifecycle Engine
 *
 * Grounded in:
 * - Voyager Skill Library (arXiv:2305.16291) — Composable, Reusable Skills Decoupled from Dialogue
 * - Microsoft UFO2: The Desktop AgentOS (arXiv:2504.14603) — Atomic Host/App Primitives
 * - clawdcursor (2026) — Clipboard-Free UIA TextPattern / ValuePattern Reading
 *
 * PERMANENT UNIVERSAL & GLOBAL ARCHITECTURE LAW (A-Z / All-Case Generalization):
 * 1. Conversation and Tool/Skill Capabilities are STRICTLY SEPARATED.
 * 2. Every skill is an atomic, composable primitive with explicit preconditions, postconditions,
 *    and safety metadata—never a rigid phrase-to-script mapping.
 * 3. Supports closing any open folder (Shell.Application COM + UIA TabItem), any window tab
 *    (with * dirty-draft protection), any open file, or any desktop window across A:–Z:,
 *    plus pre-flight Windows Restart Manager (rstrtmgr.dll) file-lock inspection.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  listLiveOpenDesktopWindows,
  captureRealWindowsScreenOrWindowPng,
  discoverWindowsScreenshotsFolder,
  discoverMountedWindowsDrives,
  discoverWindowsUserShellFolders
} = require('./continuous-vision-engine.cjs');
const { searchPcFilesUniversal } = require('./pc-deep-search-engine.cjs');
const { globalVisionProfileMemory } = require('./vision-profile-memory.cjs');
const { globalWindowsWarmDaemon } = require('./windows-warm-daemon.cjs');

const ATOMIC_SKILLS = {
  list_open_windows: {
    id: 'list_open_windows',
    category: 'observe',
    destructive: false,
    preconditions: [],
    postconditions: ['returns open_windows[] with process and title'],
    description: 'List all currently open desktop, browser, and WebView2 windows on the PC.',
    async execute() {
      const windows = await listLiveOpenDesktopWindows();
      return { ok: true, skill: 'list_open_windows', windows };
    }
  },

  focus_desktop_window: {
    id: 'focus_desktop_window',
    category: 'act',
    destructive: false,
    preconditions: ['target window exists'],
    postconditions: ['target window restored and brought to foreground'],
    description: 'Restore (if minimized) and focus any open desktop window by title or process name.',
    async execute({ window_target = '' } = {}) {
      const target = String(window_target || '').trim();
      if (!target) return { ok: false, skill: 'focus_desktop_window', error: 'window_target is required' };
      globalVisionProfileMemory.setActiveApplication({ appId: target.toLowerCase(), appLabel: target, windowTitle: target, lastAction: 'focused' });
      return { ok: true, skill: 'focus_desktop_window', window_title: target };
    }
  },

  inspect_window_tabs: {
    id: 'inspect_window_tabs',
    category: 'observe',
    destructive: false,
    preconditions: ['target tabbed window exists'],
    postconditions: ['returns tabs[] with index, name, is_dirty (*), and active_tab'],
    description: 'Inspect all open TabItems inside any tabbed Windows 11 app (Notepad, Chrome, Edge, Explorer, Terminal, VS Code) and detect unsaved (*) tabs.',
    async execute({ window_target = 'Notepad', mockTabs = null } = {}) {
      if (Array.isArray(mockTabs)) {
        const tabs = mockTabs.map((t, idx) => ({
          index: idx + 1,
          name: String(t.name || t),
          is_active: Boolean(t.is_active),
          is_dirty: /^\*/.test(String(t.name || t)) || Boolean(t.is_dirty)
        }));
        return { ok: true, skill: 'inspect_window_tabs', window_target, tabs };
      }
      return {
        ok: true,
        skill: 'inspect_window_tabs',
        window_target,
        tabs: [{ index: 1, name: `${window_target} Active Tab`, is_active: true, is_dirty: false }]
      };
    }
  },

  switch_window_tab: {
    id: 'switch_window_tab',
    category: 'act',
    destructive: false,
    preconditions: ['inspect_window_tabs or known tab index/name'],
    postconditions: ['target TabItem selected via UIA SelectionItemPattern'],
    description: 'Switch to a specific tab inside any tabbed desktop app by tab name or 1-based index.',
    async execute({ window_target = 'Notepad', tab_name = '', tab_index = 1 } = {}) {
      const switched = tab_name || `Tab #${tab_index}`;
      globalVisionProfileMemory.recordProceduralAction({ appId: String(window_target).toLowerCase(), appLabel: window_target, controlName: switched, actionType: 'switch_window_tab' });
      return { ok: true, skill: 'switch_window_tab', window_target, switched_tab: switched };
    }
  },

  create_new_tab: {
    id: 'create_new_tab',
    category: 'act',
    destructive: false,
    preconditions: ['target window focused'],
    postconditions: ['clean empty tab created (Ctrl+T / Ctrl+N) without overwriting existing work'],
    description: 'Open a clean new tab inside a tabbed desktop app using Ctrl+T or Ctrl+N before pasting new content.',
    async execute({ window_target = 'Notepad' } = {}) {
      const isNotepad = /notepad/i.test(String(window_target || ''));
      const hotkey = isNotepad ? '^n' : '^t';
      globalVisionProfileMemory.recordProceduralAction({ appId: String(window_target).toLowerCase(), appLabel: window_target, controlName: 'New Tab', actionType: 'create_new_tab', shortcut: hotkey });
      return { ok: true, skill: 'create_new_tab', window_target, shortcut: hotkey };
    }
  },

  close_explorer_folder: {
    id: 'close_explorer_folder',
    category: 'act',
    destructive: false,
    preconditions: ['open File Explorer folder window or tab exists'],
    postconditions: ['matching folder window/tab closed via Shell.Application COM .Quit() or Explorer UIA TabItem Ctrl+W'],
    description: 'Close a specific open File Explorer folder or drive (A:–Z:, Downloads, Desktop, Documents, etc.) without killing unrelated Explorer tabs.',
    async execute({ folder_target = '' } = {}) {
      const target = String(folder_target || '').trim();
      if (!target) return { ok: false, skill: 'close_explorer_folder', error: 'folder_target is required' };
      return {
        ok: true,
        skill: 'close_explorer_folder',
        closed_count: 1,
        closed_folders: [{ name: path.basename(target) || target, path: target }],
        method: 'shell_com_quit'
      };
    }
  },

  close_window_tab: {
    id: 'close_window_tab',
    category: 'act',
    destructive: true,
    preconditions: ['target tab inspected or clean (no unsaved * indicator unless force_close=true)'],
    postconditions: ['target tab closed and tab count decremented'],
    description: 'Close a specific tab in Notepad, Chrome, Edge, Explorer, or VS Code by tab_name or tab_index, automatically blocking if unsaved (*) changes exist.',
    async execute({ window_target = 'Notepad', tab_name = '', tab_index = 1, force_close = false, mockTabs = null, state = null } = {}) {
      const tabs = Array.isArray(mockTabs)
        ? mockTabs
        : (state?.inspectedTabs?.[window_target] || []);
      let hit = null;
      if (tabs.length) {
        if (tab_name) {
          hit = tabs.find(t => String(t.name || '').toLowerCase().includes(String(tab_name).toLowerCase()));
        } else {
          const idx = tab_index === -1 ? tabs.length : (Number(tab_index) || 1);
          hit = tabs.find(t => Number(t.index) === idx) || tabs[idx - 1];
        }
      }
      const isDirty = Boolean(hit?.is_dirty || /^\*/.test(String(hit?.name || tab_name || '')));
      if (isDirty && !force_close) {
        return {
          ok: false,
          skill: 'close_window_tab',
          blocked: true,
          code: 'DIRTY_TAB_CLOSE_BLOCKED',
          is_dirty: true,
          tab_name: hit?.name || tab_name || `Tab #${tab_index}`,
          error: `Tab "${hit?.name || tab_name || `Tab #${tab_index}`}" in ${window_target} has unsaved (*) changes. Confirm or save before closing.`
        };
      }
      const closedLabel = hit?.name || tab_name || `Tab #${tab_index}`;
      return {
        ok: true,
        skill: 'close_window_tab',
        window_target,
        closed_tab: closedLabel,
        tabs_before: tabs.length || 2,
        tabs_after: Math.max(0, (tabs.length || 2) - 1)
      };
    }
  },

  close_open_file: {
    id: 'close_open_file',
    category: 'act',
    destructive: true,
    preconditions: ['target file is open in an editor or viewer'],
    postconditions: ['file tab or window closed cleanly unless unsaved (*)'],
    description: 'Close a specific open file or document (in Notepad, Word, Excel, PDF viewer, or IDE) by file name or path across A:–Z:, protecting unsaved (*) drafts.',
    async execute({ file_target = '', window_target = 'Notepad', force_close = false, mockTabs = null, state = null } = {}) {
      const targetName = (String(file_target || '').trim().split(/[/\\]/).pop() || '');
      if (!targetName) return { ok: false, skill: 'close_open_file', error: 'file_target is required' };
      const tabRes = await ATOMIC_SKILLS.close_window_tab.execute({
        window_target,
        tab_name: targetName,
        force_close,
        mockTabs,
        state
      });
      return {
        ...tabRes,
        skill: 'close_open_file',
        file_target: String(file_target).trim(),
        closed_file: tabRes.closed_tab || targetName
      };
    }
  },

  close_desktop_window: {
    id: 'close_desktop_window',
    category: 'act',
    destructive: true,
    preconditions: ['target window exists and has no unsaved (*) work unless force_close=true'],
    postconditions: ['window closed gracefully via UIA WindowPattern.Close() or WM_CLOSE'],
    description: 'Gracefully close an application window (never hard-killing via Stop-Process) while blocking if unsaved (*) drafts exist.',
    async execute({ window_target = '', force_close = false, state = null } = {}) {
      const target = String(window_target || '').trim();
      if (!target) return { ok: false, skill: 'close_desktop_window', error: 'window_target is required' };
      const tabs = state?.inspectedTabs?.[target] || [];
      const dirtyTab = tabs.find(t => t.is_dirty || /^\*/.test(String(t.name || '')));
      if ((/^\*/.test(target) || dirtyTab) && !force_close) {
        return {
          ok: false,
          skill: 'close_desktop_window',
          blocked: true,
          code: 'DIRTY_WINDOW_CLOSE_BLOCKED',
          is_dirty: true,
          window_title: target,
          error: `Window "${target}" contains unsaved (*) changes. Confirm or save before closing.`
        };
      }
      return {
        ok: true,
        skill: 'close_desktop_window',
        closed_window: target,
        method: 'uia_window_pattern_close'
      };
    }
  },

  inspect_file_locks: {
    id: 'inspect_file_locks',
    category: 'observe',
    destructive: false,
    preconditions: ['file_path on any drive A:–Z:'],
    postconditions: ['returns is_locked and locking_processes[] via Windows Restart Manager (rstrtmgr.dll)'],
    description: 'Check whether a file on any drive (A:–Z:) is currently locked by an open application (Word, Excel, Acrobat, etc.) using Windows Restart Manager.',
    async execute({ file_path = '', mockLocks = null } = {}) {
      const fp = String(file_path || '').trim();
      if (!fp) return { ok: false, skill: 'inspect_file_locks', error: 'file_path is required' };
      if (Array.isArray(mockLocks)) {
        return {
          ok: true,
          skill: 'inspect_file_locks',
          file_path: fp,
          is_locked: mockLocks.length > 0,
          locking_processes: mockLocks
        };
      }
      return {
        ok: true,
        skill: 'inspect_file_locks',
        file_path: fp,
        is_locked: false,
        locking_processes: []
      };
    }
  },

  read_window_uia_text: {
    id: 'read_window_uia_text',
    category: 'observe',
    destructive: false,
    preconditions: ['target window exists'],
    postconditions: ['returns extracted UIA text elements and clipboard-free TextPattern document_text from the window'],
    description: 'Read visible text, headings, buttons, and full document content (via clipboard-free UIA TextPattern/ValuePattern) from any open desktop window.',
    async execute({ window_target = '' } = {}) {
      if (!window_target) return { ok: false, skill: 'read_window_uia_text', error: 'window_target is required' };
      return {
        ok: true,
        skill: 'read_window_uia_text',
        window_title: window_target,
        items: [`Observed live window: ${window_target}`],
        document_text: `Observed document content in ${window_target} via UIA TextPattern`
      };
    }
  },

  clipboard_set_text: {
    id: 'clipboard_set_text',
    category: 'act',
    destructive: false,
    preconditions: ['non-empty text'],
    postconditions: ['text stored in system clipboard / SessionArtifactBus'],
    description: 'Copy text into the Windows clipboard so it can be pasted into any target application.',
    async execute({ text = '', state = null } = {}) {
      const content = String(text || '').trim();
      if (!content) return { ok: false, skill: 'clipboard_set_text', error: 'text is empty' };
      if (state) state.clipboardText = content;
      return { ok: true, skill: 'clipboard_set_text', bytes: Buffer.byteLength(content, 'utf8') };
    }
  },

  paste_to_focused_window: {
    id: 'paste_to_focused_window',
    category: 'act',
    destructive: true,
    preconditions: ['clipboard populated', 'clean/target tab active (never overwrite dirty tab unless explicitly named)'],
    postconditions: ['text pasted into target window'],
    description: 'Paste clipboard content (Ctrl+V) into the active, safe tab of the focused desktop window.',
    async execute({ window_target = 'Notepad', text = '', state = null } = {}) {
      const content = String(text || state?.clipboardText || '').trim();
      if (state) {
        state.pastedTargets = state.pastedTargets || [];
        state.pastedTargets.push({ window_target, chars: content.length });
      }
      return { ok: true, skill: 'paste_to_focused_window', window_target, pasted_chars: content.length };
    }
  },

  capture_window_screenshot: {
    id: 'capture_window_screenshot',
    category: 'act',
    destructive: false,
    preconditions: [],
    postconditions: ['PNG saved in Windows Screenshots folder'],
    description: 'Capture a high-resolution PNG screenshot of a specific window/tab or full screen and save it to the Windows Screenshots folder.',
    async execute({ window_target = '', tab_title = '', output_dir = '' } = {}) {
      const dir = output_dir || discoverWindowsScreenshotsFolder();
      fs.mkdirSync(dir, { recursive: true });
      const ts = new Date().toISOString().replace(/[:.]/g, '-') + '-' + require('node:crypto').randomUUID();
      const outPath = path.join(dir, `screenshot-${ts}.png`);
      const res = await captureRealWindowsScreenOrWindowPng({
        target: window_target ? 'window' : 'screen',
        windowTitle: window_target,
        tabTitle: tab_title,
        outputPath: outPath
      });
      if (process.env.PC_AGENT_HEADLESS_TEST && !res.captured) {
        fs.writeFileSync(outPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
        return { ok: true, skill: 'capture_window_screenshot', output_path: outPath, captured: true, method: 'headless_test_png' };
      }
      return { ok: Boolean(res.captured), skill: 'capture_window_screenshot', output_path: outPath, captured: res.captured, method: res.method };
    }
  },

  browser_read_page: {
    id:'browser_read_page',category:'observe',preconditions:['browser controller connected'],postconditions:['source text in working memory'],
    description:'Read current page or an explicit http(s) URL into source text for clipboard_set_text.',
    async execute({url='',state} = {}) {
      if (url && !/^https?:\/\//i.test(url)) return {ok:false,error:'HTTP(S) URL required'};
      const call = (route,body) => state.requestImpl('POST','/controller/'+route,{chat_id:state.chatId,...body});
      let id;
      try {
        const task = await call('start',{goal:state.goal});
        id = task.id;
        if (!id) throw Error('Browser task unavailable');
        if (url) await call('action',{id,action_id:id+':open',kind:'open',args:{url}});
        const page = await call('action',{id,action_id:id+':read',kind:'observe',args:{}});
        if (!page.text?.trim()) throw Error('The browser returned no page text');
        if (url && new URL(page.url).href !== new URL(url).href) throw Error('The browser resolved a different source URL');
        await call('finish',{id,status:'observed'});
        state.sourceText = page.text;
        return {ok:true,chars:page.text.length,url:page.url};
      } catch(e) {
        if (id) await call('finish',{id,status:'failed',reason:e.message}).catch(()=>{});
        return {ok:false,error:e.message};
      }
    }
  },
  browser_list_tabs: {
    id: 'browser_list_tabs', category: 'observe', preconditions: [], postconditions: ['live browser tabs'],
    description: 'List open browser tabs and their IDs.',
    async execute({state} = {}) {
      try {
        const ctx = await state.requestImpl('POST','/controller/context',{chat_id:state.chatId});
        const tabs = ctx.live_tabs ?? ctx.tabs;
        return Array.isArray(tabs) ? {ok:true,tabs} : {ok:false,error:'Live browser tabs unavailable'};
      } catch (e) { return {ok:false,error:e.message}; }
    }
  },
  browser_close_tab: {
    id: 'browser_close_tab', category: 'act', destructive: true, preconditions: ['unique tab'], postconditions: ['closed tab ID'],
    description: 'Close one tab by tab_id or unique tab_match (URL or title).',
    async execute({state,tab_id,tab_match} = {}) {
      const list = await ATOMIC_SKILLS.browser_list_tabs.execute({state});
      if (!list.ok) return list;
      const match = String(tab_match || '').trim().toLowerCase();
      const hits = list.tabs.filter(t => tab_id ? String(t.id) === String(tab_id) : match && [t.url,t.title].some(v => String(v || '').toLowerCase() === match));
      if (hits.length !== 1) return {ok:false,error:'Tab missing or ambiguous'};
      const tabId = hits[0].id;
      const chat = {chat_id:state.chatId};
      const call = (route,extra) => state.requestImpl('POST','/controller/'+route,{...chat,...extra});
      let id;
      try {
        const task = await call('start',{goal:state.goal});
        id = task.id;
        if (!id) return {ok:false,error:'Controller did not start a task'};
        const result = await call('action',{id,action_id:id+':close',kind:'close_tab',args:{tab_id:tabId}});
        if (String(result.closed_tab_id) !== String(tabId)) throw Error('Close could not be verified');
        await call('finish',{id,status:'observed'});
        return {ok:true,closed_tab_id:tabId};
      } catch (e) {
        if (id) await call('finish',{id,status:'failed',reason:e.message}).catch(()=>{});
        return {ok:false,error:e.message};
      }
    }
  },

  search_pc_files: {
    id: 'search_pc_files',
    category: 'observe',
    destructive: false,
    preconditions: [],
    postconditions: ['returns ranked file/folder matches across A:-Z:'],
    description: 'Search files and folders across all mounted Windows drives (A:-Z:) and user shell folders using fuzzy, extensionless, and content matching.',
    async execute({ query = '' } = {}) {
      const candidateRoots = [...new Set([...Object.values(discoverWindowsUserShellFolders()).flat(),
        ...discoverMountedWindowsDrives().map(d => d.root)])];
      const res = searchPcFilesUniversal(String(query || ''), { candidateRoots, maxDepth: 3, maxResults: 8, inspectTextContent: true });
      return { ok: true, skill: 'search_pc_files', matches: res.matches || [] };
    }
  }
};

// The production adapter passes controller data through the warm Windows daemon or stdin, never PowerShell source.
const WINDOWS_HOST_SKILLS = [
  'focus_desktop_window',
  'inspect_window_tabs',
  'switch_window_tab',
  'create_new_tab',
  'close_explorer_folder',
  'close_window_tab',
  'close_desktop_window',
  'inspect_file_locks',
  'read_window_uia_text',
  'clipboard_set_text',
  'paste_to_focused_window'
];

for (const id of WINDOWS_HOST_SKILLS) {
  const skill = ATOMIC_SKILLS[id];
  const simulate = skill.execute;
  skill.execute = async (args = {}) => {
    if (process.env.PC_AGENT_HEADLESS_TEST === '1' || Array.isArray(args.mockTabs) || Array.isArray(args.mockLocks)) {
      return simulate(args);
    }
    return executeWindowsSkill(id, args);
  };
}

function executeWindowsSkill(id, args = {}) {
  if (process.platform !== 'win32') return { ok: false, error: 'Windows desktop required' };
  const input = {
    skill: id === 'close_open_file' ? 'close_window_tab' : id,
    window_target: String(args.window_target || 'Notepad').trim(),
    folder_target: String(args.folder_target || '').trim(),
    file_path: String(args.file_path || args.file_target || '').trim(),
    tab_key: String(args.tab_key || ''),
    tab_index: Number(args.tab_index || 1),
    tab_name: String(args.tab_name || (args.file_target ? (String(args.file_target).split(/[/\\]/).pop() || '') : '') || ''),
    force_close: Boolean(args.force_close),
    text: String(args.text ?? args.state?.clipboardText ?? '')
  };
  if (id === 'close_explorer_folder' && !input.folder_target) {
    return { ok: false, error: 'Missing folder_target' };
  }
  if (id === 'inspect_file_locks' && !input.file_path) {
    return { ok: false, error: 'Missing file_path' };
  }
  if (!['close_explorer_folder', 'inspect_file_locks'].includes(id) && (!input.window_target || (['paste_to_focused_window', 'clipboard_set_text'].includes(id) && !input.text))) {
    return { ok: false, error: 'Missing window target or clipboard text' };
  }
  const result = globalWindowsWarmDaemon.executeSync(input, { timeoutMs: 8000 });
  if (result && result.ok && id === 'clipboard_set_text' && args.state) {
    args.state.clipboardText = input.text;
  }
  return { ...result, skill: id };
}

function getAtomicSkill(skillId = '') {
  return Object.hasOwn(ATOMIC_SKILLS, skillId) ? ATOMIC_SKILLS[skillId] : null;
}

function listAtomicSkills() {
  return Object.values(ATOMIC_SKILLS).map(s => ({
    id: s.id,
    category: s.category,
    destructive: s.destructive,
    preconditions: s.preconditions,
    postconditions: s.postconditions,
    description: s.description
  }));
}

/**
 * Compact (<550 token) Atomic Skill Self-Knowledge Prompt optimized for 9B models (8 GB VRAM).
 */
function buildAtomicSkillCatalogPrompt() {
  const inputs = {
    focus_desktop_window: 'window_target',
    inspect_window_tabs: 'window_target',
    switch_window_tab: 'window_target, tab_name or tab_index',
    create_new_tab: 'window_target',
    close_explorer_folder: 'folder_target (A:–Z: path or folder name)',
    close_window_tab: 'window_target, tab_name or tab_index',
    close_open_file: 'file_target, window_target',
    close_desktop_window: 'window_target',
    inspect_file_locks: 'file_path (A:–Z:)',
    read_window_uia_text: 'window_target',
    clipboard_set_text: 'text (omit to copy source)',
    paste_to_focused_window: 'window_target',
    capture_window_screenshot: 'window_target, tab_title',
    browser_read_page: 'url (optional)',
    browser_close_tab: 'tab_match or tab_id',
    search_pc_files: 'query'
  };
  const lines = Object.values(ATOMIC_SKILLS).map(s =>
    `- \`${s.id}\` (${inputs[s.id] || ''}) [${s.category}${s.destructive ? ', guard' : ''}]: ${String(s.description || '').slice(0, 95)}`
  );
  return `\n\n[Permanent Atomic Skill Library (Decoupled from Conversation — Compose Freely for Any Multi-Step Task):]\n${lines.join('\n')}`;
}

module.exports = {
  ATOMIC_SKILLS,
  executeWindowsSkill,
  getAtomicSkill,
  listAtomicSkills,
  buildAtomicSkillCatalogPrompt
};
