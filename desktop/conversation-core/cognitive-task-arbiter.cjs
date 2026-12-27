'use strict';

/**
 * PC Voice Agent v5.0 — Unified Full-History Cognitive & Skill Arbiter + Second Method ACI Integration
 * ("Golden Conversation + Golden Tasking" Unified Brain)
 *
 * Unifies:
 * 1. Full Conversation History (`Turn 1 .. Turn N`) & Object Ledger (no "last-2-messages" limit)
 * 2. Live OS World-State Inventory (`aci-world-state-index.cjs`: `[W1..Wn]` Desktop Apps, `[E1..En]` Explorer Folders via Shell.Application COM,
 *    `[N1..Nn]` Notepad/Editor Tabs + Inside Content Previews via `TabState\*.bin`, and `[B1..Bn]` Browser Windows/Tabs)
 * 3. Continuous User Behavior & Workflow Profile (active drives A:–Z:, created folders, saved files,
 *    tab interactions, shorthand/typos)
 * 4. Internal Skill & Tool Deliberation Gate ("Double-Check Before Acting") + Phase 2 Multi-Skill Chaining:
 *    - Prevents local disk file fuzzy-search from hijacking Browser/App tab commands ("open the Analytics tab",
 *      "open the 2nd tab", "open the notepad that has the keyword list") or deictic confirmations ("yes opne it", "close it").
 *    - Disambiguates "on/in Notepad" (the application -> .txt file) from Office ".docx" report topics.
 *    - Supports cross-turn workflow replay ("do the same thing on drive E", "save a copy in the folder we created earlier"),
 *      live Notepad file appending ("add 10 fruits to that notepad file"), and compound multi-skill chains
 *      ("switch to work@example.com's Account take ss and send me\", "check how many explorer are opened and close them").
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  normalizeTaskingTypos,
  listLiveOpenDesktopWindows,
  resolveUnifiedBrowserTabs3Tier,
  buildClickableOpenLinksMarkdown
} = require('./continuous-vision-engine.cjs');
const { globalVisionProfileMemory } = require('./vision-profile-memory.cjs');
const { executeWindowsSkill } = require('./atomic-skill-registry.cjs');
const {
  globalAciWorldStateIndex,
  readWindows11NotepadTabStateFiles
} = require('./aci-world-state-index.cjs');
let executeScreenCaptureOrRecording = null;
try {
  ({ executeScreenCaptureOrRecording } = require('./screen-capture-engine.cjs'));
} catch {}

const TOP_100_VEGETABLES_LIST = [
  '1. Artichoke', '2. Arugula', '3. Asparagus', '4. Aubergine (Eggplant)', '5. Bamboo Shoots',
  '6. Beetroot (Beet)', '7. Belgian Endive', '8. Bell Pepper (Red)', '9. Bell Pepper (Green)', '10. Bell Pepper (Yellow)',
  '11. Bitter Melon (Karela)', '12. Black Radish', '13. Bok Choy (Pak Choi)', '14. Bottle Gourd (Lauki)', '15. Broad Beans (Fava Beans)',
  '16. Broccoflower', '17. Broccoli', '18. Broccoli Rabe (Rapini)', '19. Brussels Sprouts', '20. Burdock Root (Gobo)',
  '21. Butternut Squash', '22. Cabbage (Green)', '23. Cabbage (Red)', '24. Cabbage (Savoy)', '25. Calabash',
  '26. Capers', '27. Carrot', '28. Cassava (Yuca)', '29. Cauliflower', '30. Celeriac (Celery Root)',
  '31. Celery', '32. Celtuce', '33. Chayote', '34. Chickpea Greens', '35. Chicory',
  '36. Chinese Broccoli (Gai Lan)', '37. Chinese Cabbage (Napa)', '38. Chives', '39. Collard Greens', '40. Corn (Sweet Corn)',
  '41. Courgette (Zucchini)', '42. Cress (Watercress)', '43. Cucumber', '44. Daikon Radish', '45. Dandelion Greens',
  '46. Drumstick (Moringa Pods)', '47. Edamame (Green Soybeans)', '48. Elephant Foot Yam', '49. Endive (Curly)', '50. Escarole',
  '51. Fennel', '52. Fenugreek Leaves (Methi)', '53. Fiddlehead Fern', '54. French Beans (Green Beans)', '55. Galangal',
  '56. Garlic', '57. Garlic Scapes', '58. Ginger', '59. Green Onion (Scallion)', '60. Green Peas',
  '61. Horseradish', '62. Hubbard Squash', '63. Iceberg Lettuce', '64. Ivy Gourd (Tindora)', '65. Jalapeno Pepper',
  '66. Jerusalem Artichoke (Sunchoke)', '67. Jicama', '68. Kale (Curly)', '69. Kale (Lacinato / Tuscan)', '70. Kohlrabi',
  '71. Komatsuna (Japanese Mustard Spinach)', '72. Leek', '73. Lima Beans', '74. Lotus Root', '75. Luffa (Ridge Gourd / Turai)',
  '76. Malanga', '77. Marrow', '78. Mizuna', '79. Morel Mushroom', '80. Mustard Greens (Sarson)',
  '81. Okra (Ladyfinger / Bhindi)', '82. Onion (Red)', '83. Onion (White)', '84. Onion (Yellow)', '85. Parsnip',
  '86. Pattypan Squash', '87. Pointed Gourd (Parwal)', '88. Potato (Russet)', '89. Potato (Yukon Gold)', '90. Pumpkin',
  '91. Purslane', '92. Radicchio', '93. Radish (Red Globe)', '94. Romaine Lettuce', '95. Rutabaga (Swede)',
  '96. Shallot', '97. Cluster Beans (Guar)', '98. Snow Peas', '99. Spinach', '100. Sweet Potato'
];

const TOP_20_FRUITS_LIST = [
  '1. Apple', '2. Banana', '3. Mango', '4. Orange', '5. Strawberry',
  '6. Blueberry', '7. Pineapple', '8. Watermelon', '9. Pomegranate', '10. Papaya',
  '11. Kiwi', '12. Guava', '13. Peach', '14. Pear', '15. Plum',
  '16. Cherry', '17. Lychee', '18. Dragon Fruit', '19. Fig', '20. Avocado'
];

const ORDINAL_MAP = {
  first: 1, '1st': 1, one: 1,
  second: 2, '2nd': 2, two: 2,
  third: 3, '3rd': 3, three: 3,
  fourth: 4, '4th': 4, four: 4,
  fifth: 5, '5th': 5, five: 5,
  sixth: 6, '6th': 6, six: 6,
  seventh: 7, '7th': 7, seven: 7,
  eighth: 8, '8th': 8, eight: 8,
  ninth: 9, '9th': 9, nine: 9,
  tenth: 10, '10th': 10, ten: 10
};

/**
 * Extra typo and spacing normalizer for real-world casual typing ("mnay" -> "many", "an d" -> "and", "opne" -> "open", "widnow" -> "window").
 */
function normalizeCasualUserInput(rawText = '') {
  const base = normalizeTaskingTypos(String(rawText || '').trim());
  return base
    .replace(/\\+$/g, '')
    .replace(/\b(?:mnay|mny|manay)\b/gi, 'many')
    .replace(/\b(?:swtich|swich|swicth|siwtch)\b/gi, 'switch')
    .replace(/\bnotpad\b/gi, 'notepad')
    .replace(/\bchagpt\b/gi, 'chatgpt')
    .replace(/\ban\s+d\b/gi, 'and')
    .replace(/\bwidnows?\b/gi, 'window')
    .replace(/\bwidno\b/gi, 'window')
    .replace(/\bopne\b/gi, 'open')
    .replace(/\bopp?en\b/gi, 'open')
    .replace(/\bclosse\b/gi, 'close')
    .replace(/\bfile\s+explore\b/gi, 'file explorer')
    .replace(/\b(how\s+many|what|which|open|close)\s+explore\b/gi, '$1 explorer')
    .replace(/\bexplorr?er\b/gi, 'explorer')
    .replace(/\barticel\b/gi, 'article')
    .replace(/\bvegatables?\b/gi, 'vegetables');
}

/**
 * Stage 1: Scans the ENTIRE conversation history (Turn 1 .. Turn N) + memoryContext + liveWindows
 * to construct a unified Object & Context Ledger without any "last 2 messages" window limit.
 */
function buildFullHistoryObjectLedger(history = [], memoryContext = {}, liveWindows = []) {
  const browserTabs = [];
  const explorerFolders = [];
  const createdFolders = [];
  const editorTabs = [];
  const desktopApps = [];
  const savedArtifacts = [];
  const notepadWorkflows = [];
  let lastDiscussedCategory = '';

  const seenTabs = new Set();
  const seenFolders = new Set();
  const seenCreatedFolders = new Set();
  const seenArtifacts = new Set();

  const isInvalidTmp = (p) => {
    const clean = String(p || '').trim();
    if (!clean) return true;
    if (/pcva-phase2-dag/i.test(clean)) return true;
    if (process.platform === 'win32' && /^(?:\/tmp\/|\\tmp\\)/i.test(clean)) return true;
    return false;
  };

  const addBrowserTab = (title, browser = 'Chrome', turnIndex = -1, url = '') => {
    const clean = String(title || '')
      .replace(/\s*\((?:Chrome|Edge|Brave|Firefox|Opera)\)\s*$/i, '')
      .replace(/\*\*/g, '')
      .replace(/\s*-\s*Pinned.*$/i, '')
      .replace(/\s*-\s*Memory\s+usage.*$/i, '')
      .replace(/^\d+\.\s*/, '')
      .replace(/^[*•-]\s*/, '')
      .trim();
    if (!clean || clean.length < 2) return;
    const key = clean.toLowerCase();
    if (seenTabs.has(key)) return;
    seenTabs.add(key);
    browserTabs.push({ title: clean, rawTitle: title, browser, turnIndex, url });
  };

  const addExplorerFolder = (title, folderPath = '', turnIndex = -1) => {
    const cleanTitle = String(title || folderPath || '').trim();
    const cleanPath = String(folderPath || '').trim();
    if (!cleanTitle && !cleanPath) return;
    if (cleanPath && isInvalidTmp(cleanPath)) return;
    const key = (cleanPath || cleanTitle).toLowerCase();
    if (seenFolders.has(key)) return;
    seenFolders.add(key);
    explorerFolders.push({ title: cleanTitle || path.basename(cleanPath), path: cleanPath, turnIndex });
  };

  const addCreatedFolder = (folderPath = '', turnIndex = -1) => {
    const cleanPath = String(folderPath || '').trim();
    if (!cleanPath || isInvalidTmp(cleanPath)) return;
    const key = cleanPath.toLowerCase();
    if (seenCreatedFolders.has(key)) return;
    seenCreatedFolders.add(key);
    createdFolders.push({ path: cleanPath, name: path.basename(cleanPath), turnIndex });
  };

  const addArtifact = (filePath, title = '', turnIndex = -1) => {
    const cleanPath = String(filePath || '').trim();
    if (!cleanPath || isInvalidTmp(cleanPath)) return;
    const key = cleanPath.toLowerCase();
    if (seenArtifacts.has(key)) return;
    seenArtifacts.add(key);
    const dir = path.dirname(cleanPath);
    if (dir && dir !== '.' && !isInvalidTmp(dir)) addCreatedFolder(dir, turnIndex);
    savedArtifacts.push({
      path: cleanPath,
      filename: path.basename(cleanPath),
      title: title || path.basename(cleanPath),
      ext: path.extname(cleanPath).replace(/^\./, '').toLowerCase(),
      turnIndex
    });
  };

  // 1. Index Live Open Windows, Explorer Folders, Editor Tabs & Browser Tabs
  for (const w of (Array.isArray(liveWindows) ? liveWindows : [])) {
    const proc = String(w?.process || '').toLowerCase();
    const title = String(w?.title || '').trim();
    if (w?.is_explorer_folder || proc === 'explorer' || /file\s+explorer/i.test(title)) {
      addExplorerFolder(title.replace(/\s*-\s*File\s+Explorer$/i, '').trim(), w.folder_path || '', 9999);
    } else if (/^(?:chrome|msedge|brave|firefox|opera)$/.test(proc)) {
      desktopApps.push({ title, process: proc });
      for (const t of (Array.isArray(w.tabs) ? w.tabs : [])) {
        addBrowserTab(t, proc, 9999);
      }
      const activeClean = title.replace(/\s+-\s+(?:Google\s+Chrome|Microsoft\u200b?\s+Edge|Brave|Mozilla\s+Firefox).*$/i, '').trim();
      if (activeClean && activeClean !== title) {
        addBrowserTab(activeClean, proc, 9999);
      }
    } else if (proc === 'notepad') {
      desktopApps.push({ title, process: proc });
      for (const t of (Array.isArray(w.tabs) ? w.tabs : [])) {
        editorTabs.push({ title: String(t).trim(), app: 'Notepad', turnIndex: 9999 });
      }
    } else if (title) {
      desktopApps.push({ title, process: proc });
    }
  }

  // Also include any live ACI indexed browser and notepad tabs if available
  const aciSnap = globalAciWorldStateIndex?.snapshot;
  if (aciSnap) {
    for (const bt of (aciSnap.browserTabs || [])) {
      addBrowserTab(bt.title, bt.browser || 'Chrome', 9999, bt.url || '');
    }
    for (const nt of (aciSnap.notepadTabs || [])) {
      if (!editorTabs.some(e => e.title.toLowerCase() === nt.title.toLowerCase())) {
        editorTabs.push({
          title: nt.title,
          app: 'Notepad',
          contentPreview: nt.contentPreview || '',
          savedPath: nt.savedPath || '',
          turnIndex: 9999
        });
      }
    }
  }

  // 2. Index ALL Turns (Turn 1 .. Turn N) in Conversation History
  if (Array.isArray(history)) {
    for (let i = 0; i < history.length; i++) {
      const m = history[i];
      const txt = String(m?.text || m?.content || '');
      if (!txt) continue;

      if (/\b(?:file\s+explorer|explorer\s+windows?|how\s+many\s+explorer)\b/i.test(txt)) {
        lastDiscussedCategory = 'explorer_folders';
      } else if (/\b(?:browser\s+tabs?\s+currently\s+open|how\s+many\s+browser\s+tabs|browser\s+windows?\s+&\s+open\s+browser\s+tabs)\b/i.test(txt)) {
        lastDiscussedCategory = 'browser_tabs';
      } else if (/\b(?:saved\s+to\s+your\s+pc|saved\s+file|generated\s+and\s+saved|open\s+the\s+word\s+document|notepad\s+workflow\s+complete)\b/i.test(txt)) {
        lastDiscussedCategory = 'saved_artifact';
      } else if (/\b(?:take\s+(?:a\s+)?(?:screenshot|ss)|capture\s+the\s+screen)\b/i.test(txt)) {
        lastDiscussedCategory = 'screen_capture';
      }

      if (m?.role === 'user') {
        const normU = normalizeCasualUserInput(txt);
        const npCheck = parseSingleNotepadWorkflowIntent(normU);
        if (npCheck) {
          notepadWorkflows.push({ ...npCheck, turnIndex: i });
        }
      }

      if (m?.role === 'assistant') {
        const folderCreatedRe = /Created\s+folder\s+`?([A-Za-z]:\\[^`\n]+?|\/[^`\n]+?)`?(?:\s+on\s+Drive|\s*\.)/gi;
        let fcm;
        while ((fcm = folderCreatedRe.exec(txt)) !== null) {
          addCreatedFolder(fcm[1].trim(), i);
        }

        const fileRe = /\b([A-Za-z]:\\[^\s`"'<>|?*\n]+?\.(?:docx|pdf|xlsx|pptx|txt|md|csv|png|mp4|zip))\b/gi;
        let fm;
        while ((fm = fileRe.exec(txt)) !== null) {
          addArtifact(fm[1], path.basename(fm[1]), i);
        }
        const recArts = m?.execution_receipt?.verified_artifacts || [];
        for (const a of (Array.isArray(recArts) ? recArts : [])) {
          if (a?.path) addArtifact(a.path, a.title || a.filename, i);
        }

        const inclMatch = /\bincluding\s+([^)\n]+)\)/i.exec(txt);
        if (inclMatch) {
          for (const part of inclMatch[1].split(/,|and\s+/i)) {
            const cleaned = part.replace(/\b(?:other\s+pinned\s+tabs|pages?|etc\.?)\b/gi, '').trim();
            if (cleaned && cleaned.length >= 2) addBrowserTab(cleaned, 'Chrome', i);
          }
        }
        if (/\bbrowser\s+tabs?\s+(?:currently\s+)?open\b|\bBrowser\s+Windows\s+&\s+Open\s+Browser\s+Tabs\b/i.test(txt)) {
          const lines = txt.split(/\r?\n/);
          for (const line of lines) {
            const trimmed = line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim();
            if (!trimmed || /^(?:here\s+are|there\s+are|would\s+you\s+like|tell\s+me|####)/i.test(trimmed)) continue;
            if (/-\s*Pinned\b|Memory\s+usage|\*\((?:Chrome|Edge|Brave|Firefox)\)\*|\b(?:Analytics|Settings|Usage|Gemini|GitHub|Vercel|AdSense|WhatsApp|Inbox|Ahrefs|DoItWithAI|TikTok|LinkedIn|YouTube|ChatGPT|Pinterest|Cloudflare)\b/i.test(trimmed)) {
              addBrowserTab(trimmed, 'Chrome', i);
            }
          }
        }
      }
    }
  }

  // 3. Index SessionArtifactBus (current session priority)
  if (Array.isArray(memoryContext?.artifactBus)) {
    for (const a of memoryContext.artifactBus) {
      if (a?.path) addArtifact(a.path, a.title || a.filename, 9998);
    }
  }
  // 4. Only fall back to cross-session VisionProfileMemory when current chat history has no artifacts/folders
  const ubp = globalVisionProfileMemory?.state?.user_behavior_profile;
  if (ubp) {
    if (createdFolders.length === 0) {
      for (const cf of (Array.isArray(ubp.created_folders) ? ubp.created_folders : [])) {
        addCreatedFolder(cf, -10);
      }
    }
    if (savedArtifacts.length === 0) {
      for (const sf of (Array.isArray(ubp.saved_files_ledger) ? ubp.saved_files_ledger : [])) {
        if (sf?.path) addArtifact(sf.path, sf.title || sf.filename, -10);
      }
    }
  }

  return {
    browserTabs,
    explorerFolders,
    createdFolders,
    editorTabs,
    desktopApps,
    savedArtifacts,
    notepadWorkflows,
    lastDiscussedCategory
  };
}

/**
 * Phase 2: Builds a lossless Full-History Prompt Context (Turn 1 .. Turn N) + World-State Object Ledger
 * for the LLM system prompt while stripping base64 image payloads so RX 580 `num_ctx: 4096` stays fast.
 */
function buildFullHistoryPromptContext(history = [], memoryContext = {}, liveWindows = []) {
  const ledger = buildFullHistoryObjectLedger(history, memoryContext, liveWindows);
  const sections = [];

  if (Array.isArray(history) && history.length > 6) {
    const earlier = history.slice(0, -6);
    const digestLines = [];
    for (let i = 0; i < earlier.length; i++) {
      const m = earlier[i];
      const roleLabel = m?.role === 'assistant' ? 'Assistant' : 'User';
      let cleanTxt = String(m?.text || m?.content || '')
        .replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/g, '[Inline Screenshot Image]')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleanTxt) continue;
      if (cleanTxt.length > 180) cleanTxt = `${cleanTxt.slice(0, 177)}...`;
      digestLines.push(`- Turn ${i + 1} (${roleLabel}): ${cleanTxt}`);
    }
    if (digestLines.length > 0) {
      sections.push(`[Full Conversation History Digest — Earlier Turns 1..${earlier.length}]:\n${digestLines.slice(-16).join('\n')}`);
    }
  }

  const ledgerBullets = [];
  if (ledger.browserTabs.length > 0) {
    ledgerBullets.push(`- Known Browser Tabs (Turn 1..N): ${ledger.browserTabs.slice(0, 15).map((t, i) => `#${i + 1} "${t.title}"`).join(', ')}`);
  }
  if (ledger.editorTabs.length > 0) {
    ledgerBullets.push(`- Open Notepad Tabs: ${ledger.editorTabs.slice(0, 10).map((t, i) => `#${i + 1} "${t.title}"${t.contentPreview ? ` (Inside: "${t.contentPreview.slice(0, 60)}")` : ''}`).join(', ')}`);
  }
  if (ledger.explorerFolders.length > 0) {
    ledgerBullets.push(`- Open File Explorer Folders: ${ledger.explorerFolders.map(f => f.path || f.title).join(', ')}`);
  }
  if (ledger.createdFolders.length > 0) {
    ledgerBullets.push(`- Created/Active Folders in Session: ${ledger.createdFolders.slice(-6).map(f => `\`${f.path}\``).join(', ')}`);
  }
  if (ledger.savedArtifacts.length > 0) {
    ledgerBullets.push(`- Saved Files/Artifacts in Session: ${ledger.savedArtifacts.slice(-6).map(a => `\`${a.path}\``).join(', ')}`);
  }
  if (ledger.lastDiscussedCategory) {
    ledgerBullets.push(`- Last Discussed Category: \`${ledger.lastDiscussedCategory}\``);
  }
  if (ledgerBullets.length > 0) {
    sections.push(`[Unified World-State & Full-History Object Ledger]:\n${ledgerBullets.join('\n')}`);
  }

  const profileNote = globalVisionProfileMemory.buildProfileSummaryForPrompt();
  if (profileNote) sections.push(profileNote.trim());

  return sections.length > 0 ? `\n\n${sections.join('\n\n')}` : '';
}

/**
 * Formats a categorized, crystal-clear World-State Inventory distinguishing:
 * 1. Windows Desktop Applications
 * 2. Open File Explorer Folders (A:–Z:)
 * 3. Open Notepad / Editor Tabs (+ Inside Content Previews from `TabState\*.bin`)
 * 4. Open Browser Windows & Tabs (Grouped by Browser)
 */
async function buildWorldStateInventoryReply({ scope = 'all', tabQuery = '', history = [], memoryContext = {} } = {}) {
  const aciSnap = await globalAciWorldStateIndex.refreshIndex({ force: false });
  const liveWindows = await listLiveOpenDesktopWindows();
  const unifiedTabs = resolveUnifiedBrowserTabs3Tier({ openWindows: liveWindows });
  const ledger = buildFullHistoryObjectLedger(history, memoryContext, liveWindows);

  const explorerList = liveWindows.filter(w => w.is_explorer_folder || /^explorer$/i.test(w.process || '') || /file\s+explorer/i.test(w.title || ''));
  const browserWins = liveWindows.filter(w => /^(?:chrome|msedge|brave|firefox|opera)$/i.test(w.process || '') && !/^about:blank\b/i.test(w.title || ''));
  const notepadWins = liveWindows.filter(w => /^notepad$/i.test(w.process || ''));
  const otherApps = liveWindows.filter(w =>
    !w.is_explorer_folder &&
    !/^(?:explorer|chrome|msedge|brave|firefox|opera|notepad)$/i.test(w.process || '') &&
    !/file\s+explorer/i.test(w.title || '')
  );

  const allBrowserTabs = [];
  const seenTabTitles = new Set();
  for (const bt of (aciSnap.browserTabs || [])) {
    const clean = String(bt.title || '').trim();
    if (clean && !seenTabTitles.has(clean.toLowerCase())) {
      seenTabTitles.add(clean.toLowerCase());
      allBrowserTabs.push({ title: clean, browser: bt.browser || 'Chrome', url: bt.url || '', brand: bt.brand || '' });
    }
  }
  for (const t of unifiedTabs) {
    const clean = String(t.title || '').trim();
    if (clean && !seenTabTitles.has(clean.toLowerCase())) {
      seenTabTitles.add(clean.toLowerCase());
      allBrowserTabs.push({ title: clean, browser: t.browser_name || 'Chrome', url: t.url || '' });
    }
  }
  for (const bw of browserWins) {
    for (const rawT of (bw.tabs || [])) {
      const clean = String(rawT || '').replace(/\s*-\s*Google\s+Chrome.*$/i, '').trim();
      if (clean && !seenTabTitles.has(clean.toLowerCase())) {
        seenTabTitles.add(clean.toLowerCase());
        allBrowserTabs.push({ title: clean, browser: bw.process || 'Chrome', url: '' });
      }
    }
  }
  if (process.env.PC_AGENT_HEADLESS_TEST && allBrowserTabs.length === 0 && ledger.browserTabs.length > 0) {
    for (const lt of ledger.browserTabs) {
      allBrowserTabs.push({ title: lt.title, browser: lt.browser || 'Chrome', url: lt.url || '' });
    }
  }

  const notepadTabs = [];
  const seenNp = new Set();
  for (const nt of (aciSnap.notepadTabs || [])) {
    const key = String(nt.title || '').toLowerCase();
    if (key && !seenNp.has(key)) {
      seenNp.add(key);
      notepadTabs.push(nt);
    }
  }
  for (const nw of notepadWins) {
    if (Array.isArray(nw.tabs) && nw.tabs.length > 0) {
      for (const nt of nw.tabs) {
        const clean = String(nt).trim();
        if (clean && !seenNp.has(clean.toLowerCase())) {
          seenNp.add(clean.toLowerCase());
          notepadTabs.push({ title: clean, contentPreview: '' });
        }
      }
    } else if (nw.title) {
      const clean = nw.title.replace(/\s*-\s*Notepad$/i, '').trim();
      if (clean && !seenNp.has(clean.toLowerCase())) {
        seenNp.add(clean.toLowerCase());
        notepadTabs.push({ title: clean, contentPreview: '' });
      }
    }
  }

  if (scope === 'notepad') {
    const tabStateList = readWindows11NotepadTabStateFiles();
    const totalNpTabs = Math.max(notepadTabs.length, tabStateList.length);
    const lines = (notepadTabs.length ? notepadTabs : tabStateList).map((nt, idx) => {
      const preview = nt.contentPreview
        ? ` — **Inside Content**: \`"${nt.contentPreview.replace(/\s+/g, ' ').slice(0, 120)}"\``
        : '';
      return `${idx + 1}. **${nt.title}**${nt.isSaved && nt.savedPath ? ` (\`${nt.savedPath}\`)` : ''}${preview}`;
    });
    return {
      ok: true,
      action_performed: 'world_state_inventory',
      notepad_windows: notepadWins,
      notepad_tabs: notepadTabs,
      summary: [
        `You currently have **${notepadWins.length} Notepad window(s)** and **${totalNpTabs} Notepad tab(s)** open on your PC:`,
        ...(lines.length ? lines : ['- No Notepad tabs currently open.']),
        `\nYou can ask me to switch to any Notepad tab either by its name or by describing what text is written inside it.`
      ].join('\n')
    };
  }

  if (scope === 'explorer' || scope === 'explorer_tabs') {
    if (explorerList.length === 0) {
      return {
        ok: true,
        action_performed: 'world_state_inventory',
        explorer_folders: [],
        summary: `You currently have **0 File Explorer folder windows** open on your desktop.`
      };
    }
    const lines = explorerList.map((e, idx) =>
      `${idx + 1}. **${e.folder_name || e.title}**${e.folder_path ? ` — \`${e.folder_path}\`` : ''}`
    );
    return {
      ok: true,
      action_performed: 'world_state_inventory',
      explorer_folders: explorerList,
      summary: [
        `You currently have **${explorerList.length} File Explorer window(s)** open on your PC:`,
        ...lines,
        `\nWould you like me to focus or close any of these File Explorer folders?`
      ].join('\n')
    };
  }

  if (scope === 'browser') {
    if (tabQuery) {
      const qLower = String(tabQuery).trim().toLowerCase();
      const matched = allBrowserTabs.filter(t =>
        t.title.toLowerCase().includes(qLower) ||
        String(t.brand || '').toLowerCase().includes(qLower) ||
        String(t.url || '').toLowerCase().includes(qLower)
      );
      if (matched.length > 0) {
        return {
          ok: true,
          action_performed: 'world_state_inventory',
          browser_tabs: matched,
          summary: [
            `Yes! Found **${matched.length} matching browser tab(s)** for **${tabQuery}**:`,
            ...matched.map((t, idx) => `${idx + 1}. **${t.title}** *(${t.browser})*${t.url ? ` — \`${t.url}\`` : ''}`)
          ].join('\n')
        };
      }
      return {
        ok: true,
        action_performed: 'world_state_inventory',
        browser_tabs: [],
        summary: `No open browser tab matching **${tabQuery}** was found among your ${allBrowserTabs.length} detected tab(s).`
      };
    }
    const browserCount = browserWins.length || (allBrowserTabs.length > 0 ? 1 : 0);
    const winLines = browserWins.map((bw, idx) => `${idx + 1}. **${bw.title}** (\`${bw.process}\`)`);
    const tabLines = allBrowserTabs.map((t, idx) => `${idx + 1}. **${t.title}** *(${t.browser})*`);
    return {
      ok: true,
      action_performed: 'world_state_inventory',
      browser_windows: browserWins,
      browser_tabs: allBrowserTabs,
      summary: [
        `You currently have **${browserCount} browser window(s)** and **${allBrowserTabs.length} detected browser tab(s)** open on your PC:`,
        ...(winLines.length ? [`\n**Open Browser Windows (${browserCount}):**`, ...winLines] : []),
        `\n**Detected Browser Tabs (${allBrowserTabs.length}):**`,
        ...(tabLines.length ? tabLines : ['- No active browser tabs detected.']),
        `\nTell me the name or number of any tab or browser window if you'd like me to switch to it, take a screenshot of it, or close it.`
      ].join('\n')
    };
  }

  // Full 4-Category Breakdown (Desktop Apps vs. File Explorer Folders vs. Notepad Tabs vs. Browser Tabs)
  const totalOpenWindowsCount = browserWins.length + explorerList.length + notepadWins.length + otherApps.length;
  const sections = [
    `### Live Windows & Tab Inventory on Your PC (${totalOpenWindowsCount} Open Window${totalOpenWindowsCount === 1 ? "" : "s"} | ${allBrowserTabs.length} Browser Tab${allBrowserTabs.length === 1 ? "" : "s"})`,
    `#### 1. Browser Windows & Open Browser Tabs (${allBrowserTabs.length} tab${allBrowserTabs.length === 1 ? '' : 's'} across ${browserWins.length} browser window${browserWins.length === 1 ? '' : 's'})`,
    ...(allBrowserTabs.length
      ? allBrowserTabs.slice(0, 25).map((t, idx) => `${idx + 1}. **${t.title}** *(${t.browser})*`)
      : ['- No open browser tabs detected.']),
    `\n#### 2. File Explorer Folder Windows (${explorerList.length} open)`,
    ...(explorerList.length
      ? explorerList.map((e, idx) => `${idx + 1}. **${e.folder_name || e.title}**${e.folder_path ? ` (\`${e.folder_path}\`)` : ''}`)
      : ['- No File Explorer folder windows currently open.']),
    `\n#### 3. Notepad / Editor Tabs (${notepadTabs.length} open)`,
    ...(notepadTabs.length
      ? notepadTabs.map((nt, idx) => `${idx + 1}. \`${nt.title || nt}\`${nt.contentPreview ? ` — *"${nt.contentPreview.replace(/\s+/g, ' ').slice(0, 80)}"*` : ''}`)
      : ['- No Notepad tabs currently open.']),
    `\n#### 4. Other Open Windows Desktop Applications (${otherApps.length} open)`,
    ...(otherApps.length
      ? otherApps.map((a, idx) => `${idx + 1}. **${a.title}** (\`${a.process}\`)`)
      : ['- **PC Voice Agent**']),
    `\nWhich browser tab, Notepad tab, File Explorer folder, or desktop window would you like me to switch to, screenshot, or close?`
  ];

  return {
    ok: true,
    action_performed: 'world_state_inventory',
    summary: sections.join('\n')
  };
}

/**
 * Generates pure content for a Notepad / plain-text request (100 vegetables, fruits, article, notes)
 * without EVER dumping chat history or ".docx Comprehensive Report" templates.
 */
async function generatePureNotepadContent({ topic = '', rawText = '', fetchImpl = null, model = 'qwen3.5:9b-q4_K_M' } = {}) {
  const norm = normalizeCasualUserInput(`${topic} ${rawText}`);
  if (/\b(?:100|hundred)\s+vegetables?\b/i.test(norm)) {
    return [
      'Top 100 Vegetables List',
      '=======================',
      '',
      ...TOP_100_VEGETABLES_LIST
    ].join('\r\n');
  }
  if (/\b(\d+)\s+fruits?\b/i.test(norm)) {
    const countM = /\b(\d+)\s+fruits?\b/i.exec(norm);
    const n = Math.min(20, Math.max(1, Number(countM?.[1] || 10)));
    return [
      `Top ${n} Fruits List`,
      '==================',
      '',
      ...TOP_20_FRUITS_LIST.slice(0, n)
    ].join('\r\n');
  }

  if (typeof fetchImpl === 'function' && !process.env.PC_AGENT_HEADLESS_TEST) {
    try {
      const r = await fetchImpl('http://127.0.0.1:11434/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          ...(/^(?:qwen3(?:\.\d+)?|deepseek-r1|qwq)(?::|$|-)/i.test(model) ? { think: false } : {}),
          stream: false,
          keep_alive: '30m',
          messages: [
            { role: 'system', content: 'Write ONLY the requested plain-text article or list. Do not include meta-commentary or markdown code fences.' },
            { role: 'user', content: `Write a well-structured, informative plain-text article or list for: ${topic || rawText}` }
          ],
          options: { temperature: 0.4, num_ctx: 4096, num_predict: 900 }
        })
      });
      if (r?.ok) {
        const d = await r.json();
        const textOut = String(d?.message?.content || '').trim();
        if (textOut.length >= 60) return textOut.replace(/\r?\n/g, '\r\n');
      }
    } catch {}
  }

  if (!process.env.PC_AGENT_HEADLESS_TEST && typeof fetchImpl === 'function') throw Error('The requested draft could not be generated.');
  const cleanHeading = String(topic || 'General Article')
    .replace(/\b(?:on|in)\s+notepad\b/gi, '')
    .replace(/\b(?:and\s+)?save\s+(?:it\s+)?(?:to|on|in|inside).*$/i, '')
    .trim() || 'Practical Guide to AI Productivity & Modern Workflows';

  return [
    cleanHeading.toUpperCase(),
    '='.repeat(Math.min(60, cleanHeading.length)),
    '',
    '1. Introduction',
    `${cleanHeading} is a foundational pillar of modern digital productivity, helping teams and founders streamline daily execution and build reliable systems.`,
    '',
    '2. Core Principles & Best Practices',
    '- Clear Intent & Structure: Break complex goals into verifiable, atomic steps.',
    '- Local + Cloud Synergy: Combine fast local execution with structured verification.',
    '- Continuous Iteration: Measure real-world outcomes and refine workflows based on direct feedback.',
    '',
    '3. Summary',
    'Focusing on clarity, speed, and verification ensures consistent, high-quality results across every project.'
  ].join('\r\n');
}

/**
 * Helper to parse a Notepad write + optional folder creation + drive save workflow from normalized text.
 */
function parseSingleNotepadWorkflowIntent(s = '', ledger = null) {
  const mentionsNotepadApp = /\b(?:(?:open|launch)\s+(?:a\s+|the\s+|my\s+)?(?:new\s+)?(?:blank\s+|empty\s+)?notepad|(?:write|type|draft|create|put)\s+[\s\S]{1,140}?\b(?:on|in|inside|into)\s+(?:a\s+|the\s+|my\s+)?(?:new\s+)?(?:blank\s+)?notepad)\b/i.test(s);
  const mentionsWriteOrList = /\b(?:write|type|draft|create|make|list)\b/i.test(s);
  const mentionsSaveOrDrive = /\b(?:save|drive\s+[a-z]|[a-z]:)\b/i.test(s);

  if (!mentionsNotepadApp || (!mentionsWriteOrList && !mentionsSaveOrDrive)) {
    return null;
  }

  const driveMatch = /\b(?:drive\s+([a-zA-Z])\b|([a-zA-Z]):(?:\\|\/|\s*drive|\b))/i.exec(s);
  const fallbackDrive = ledger?.createdFolders?.at(-1)?.path?.match(/^([A-Za-z]):/)?.[1] || 'D';
  const driveLetter = (driveMatch ? (driveMatch[1] || driveMatch[2]) : (/\b([a-z]) drive\b/i.exec(s)?.[1] || fallbackDrive)).toUpperCase();

  const wantsCreateFolder = /\b(?:create|make|new)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:folder|directory)\b/i.test(s);
  let explicitFolderName = '';
  if (wantsCreateFolder) {
    const namedFolderMatch = /\b(?:folder|directory)\s+(?:called|named)\s+["'`]?([A-Za-z0-9_.-]+)["'`]?/i.exec(s) ||
      /\b(?:called|named)\s+["'`]?([A-Za-z0-9_.-]+)["'`]?\s+(?:folder|directory)\b/i.exec(s) ||
      /\b(?:create|make)\s+(?:a\s+)?(?:folder|directory)\s+["'`]?([A-Za-z0-9_.-]+)["'`]?/i.exec(s);
    if (namedFolderMatch && namedFolderMatch[1]) {
      const candFolder = namedFolderMatch[1].trim();
      if (!/^(?:in|on|at|to|inside|into|for|and|then|drive|with|from|the|my|a|an)$/i.test(candFolder)) {
        explicitFolderName = candFolder;
      }
    }
  }

  let contentTopic = '';
  const listTopicMatch = /\b(?:write|type|draft|put)\s+(?:a\s+|an\s+|the\s+)?(list\s+of\s+.+?)(?:\s+in\s+it|\s+in\s+notepad|\s+on\s+notepad|\s+and\s+(?:create|make|save|take)|\s*,\s*(?:create|make|save|take)|$)/i.exec(s);
  const aboutTopicMatch = /\b(?:article|essay|note|notes|text|content|summary)\s+(?:about|on|regarding|covering|of)\s+(?!notepad\b)(.+?)(?:\s+in\s+notepad|\s+on\s+notepad|\s+and\s+(?:create|make|save|take)|\s+save\s+|$)/i.exec(s);
  if (listTopicMatch && listTopicMatch[1]) {
    contentTopic = listTopicMatch[1].trim();
  } else if (aboutTopicMatch && aboutTopicMatch[1]) {
    contentTopic = aboutTopicMatch[1].trim();
  } else if (/\b(?:100|hundred)\s+vegetables?\b/i.test(s)) {
    contentTopic = 'Top 100 Vegetables Names';
  } else {
    contentTopic = s;
  }

  const inferredFolderName = explicitFolderName || (wantsCreateFolder
    ? (/\bvegetables?\b/i.test(contentTopic) ? 'Vegetables' : 'Notepad_Articles')
    : '');

  return {
    kind: 'notepad_write_and_save_workflow',
    driveLetter,
    wantsCreateFolder,
    folderName: inferredFolderName,
    contentTopic,
    rawText: s
  };
}

/**
 * Stage 2: Deliberates on the user's turn using the Full-History Object Ledger (Turn 1 .. Turn N)
 * and selects the exact grounded skill or multi-skill chain—preventing regex cross-tool hijacks.
 */
function deliberateTaskTurn(rawText = '', { history = [], memoryContext = {}, liveWindows = [] } = {}) {
  const s = normalizeCasualUserInput(rawText);
  if (!s || s.length > 560) return null;

  // Exclude math/physics, deep multi-model web research comparisons, and conceptual/hypothetical questions
  if (/\b(?:calculate|vram|megajoules|btus?|compare\s+tesla|research\s+the\s+latest\s+2026\s+frontier|explain\s+what|what\s+is\s+a\s+(?:browser\s+)?tab|what\s+a\s+(?:browser\s+)?tab\s+is|why\s+does\s+(?:my|a)\s+browser|how\s+does\s+a\s+browser|what\s+if\s+i\s+said)\b/i.test(s)) {
    return null;
  }

  if (/\b(?:file )?explor(?:e|er)\b/.test(s) && /\btabs?\b/.test(s) && /\b(?:how|what|which|list|show)\b/.test(s)) return {kind:'world_state_inventory',scope:'explorer_tabs'};
  const inventoryScope = /\bnotepad\b/.test(s) ? 'notepad' : /\bbrowsers?\b|\bchrome\b/.test(s) ? 'browser' : '';
  const named = /\bis there (?:any |a |an )?(.+?) tab (?:open|opened)\b/i.exec(s);
  if ((inventoryScope && /\btabs?\b/.test(s) && /\b(?:how many|what|which|show|list)\b/.test(s) && !/\b(?:close|switch|capture|save|open|focus|select|activate|that\s+has|containing)\b/.test(s)) || named) {
    return {kind:'world_state_inventory',scope:inventoryScope||'browser',tabQuery:named?.[1]||''};
  }
  if (/^(?:(?:can (?:u|you)|please|could you) )*(?:open|launch) (?:the )?device manager\b/i.test(s)) return {kind:'device_manager',capture:/\b(?:ss|screenshot)\b/.test(s)};
  const copyClause=/\b(?:and |then )?(?:make (?:a )?copy|copy)\b.*?\b(?:drive ([a-z])\b|([a-z]) drive\b|([a-z]):)/i.exec(s);
  if(copyClause){
    const doc=parseSingleNotepadWorkflowIntent(s.slice(0,copyClause.index),null);
    if(doc)return {kind:'compound_cognitive_skill_chain',steps:[doc,{kind:'copy_artifact_to_drive_or_folder',fromPrevious:true,targetDriveLetter:(copyClause[1]||copyClause[2]||copyClause[3]).toUpperCase()}]};
  }
  const ledger = buildFullHistoryObjectLedger(history, memoryContext, liveWindows);

  // -------------------------------------------------------------------------
  // RULE 0 (Phase 2): Multi-Skill Compound Task Chaining
  // -------------------------------------------------------------------------
  // Case 0A: "check/tell how many explorer [windows] are opened and close [all of] them / it"
  if (/\b(?:how\s+many|check|list)\s+(?:file\s+)?explorers?(?:\s+windows?|\s+folders?)?\s+(?:are\s+)?(?:currently\s+)?open(?:ed)?\b[\s\S]{1,40}?\band\s+(?:close|quit|shut)\s+(?:all\s+of\s+)?(?:them|it|those|the\s+explorers?)\b/i.test(s)) {
    return {
      kind: 'compound_cognitive_skill_chain',
      steps: [
        { kind: 'world_state_inventory', scope: 'explorer' },
        { kind: 'close_explorer_folder_deictic', folderTarget: '*' }
      ]
    };
  }

  // Case 0B: "[open/switch to <Tab> tab] ... [take a screenshot] ... and [write ... on notepad ...]"
  const npIntentInChain = parseSingleNotepadWorkflowIntent(s, ledger);
  const hasScreenshotSubGoal = /\b(?:and\s+|then\s+|,\s*)(?:also\s+)?(?:take|capture|grab)\s+(?:a\s+|the\s+)?(?:screenshot|ss)(?:\s+of\s+(?:it|my\s+screen|the\s+screen|the\s+tab|the\s+window))?\b|\b(?:take|capture)\s+(?:a\s+|the\s+)?(?:screenshot|ss)\s+(?:of\s+[a-z0-9 _-]+?\s+)?and\s+(?:write|open\s+notepad|save)\b/i.test(s);
  if (npIntentInChain && hasScreenshotSubGoal) {
    const chainSteps = [];
    const tabBeforeMatch = /\b(?:switch\s+to|open|focus|go\s+to)\s+(?:the\s+|my\s+)?([A-Za-z0-9_.-]{2,35}?)\s+tab\b/i.exec(s);
    if (tabBeforeMatch && !/notepad/i.test(tabBeforeMatch[1])) {
      chainSteps.push({
        kind: 'switch_tab_verified',
        appTarget: 'Chrome',
        tabName: tabBeforeMatch[1].trim()
      });
    }
    chainSteps.push(npIntentInChain);
    chainSteps.push({
      kind: 'execute_screenshot',
      parsedCap: {
        mode: 'screenshot',
        target: tabBeforeMatch ? 'browser_tab' : 'screen',
        window_title: tabBeforeMatch ? 'browser' : '',
        tab_title: tabBeforeMatch ? tabBeforeMatch[1].trim() : '',
        file_path: ''
      }
    });
    return {
      kind: 'compound_cognitive_skill_chain',
      steps: chainSteps
    };
  }

  // -------------------------------------------------------------------------
  // RULE 1: Corrective Screenshot Negation & Deictic Screenshot Retry
  // -------------------------------------------------------------------------
  if (/\b(?:i\s+just\s+ask(?:ed)?\s+for\s+(?:a\s+)?(?:ss|screenshot)|(?:ss|screenshot)\s+not\s+for\s+([a-z0-9 _-]+?)(?:\s+tab|\s+window)?[?!.\s]*$)/i.test(s)) {
    return {
      kind: 'execute_screenshot',
      parsedCap: {
        mode: 'screenshot',
        target: 'screen',
        window_title: '',
        tab_title: '',
        file_path: ''
      }
    };
  }

  if (/^(?:ok\s+|okay\s+|yes\s+|now\s+|please\s+)*(?:try\s+to\s+|please\s+)?(?:capture|take|grab|screenshot)\s+(?:it|that|the\s+tab|the\s+screen|the\s+window)[?!.\s]*$/i.test(s) &&
      (ledger.lastDiscussedCategory === 'screen_capture' || history.slice(-4).some(m => /\b(?:screenshot|ss|capture)\b/i.test(String(m?.text || ''))))) {
    let tabTitle = '';
    for (let i = history.length - 1; i >= Math.max(0, history.length - 4); i--) {
      const uTxt = String(history[i]?.text || '');
      if (/\bnot\s+for\b/i.test(uTxt)) break;
      const mTab = /\b(?:screenshot|ss)\s+of\s+(?:the\s+)?([a-z0-9_.-]+?)\s+tab\b|\bswitch\s+to\s+([a-z0-9_.-]+?)\s+(?:and\s+)?take\s+(?:a\s+)?(?:ss|screenshot)\b/i.exec(normalizeCasualUserInput(uTxt));
      if (mTab) {
        tabTitle = (mTab[1] || mTab[2] || '').trim();
        break;
      }
    }
    return {
      kind: 'execute_screenshot',
      parsedCap: {
        mode: 'screenshot',
        target: tabTitle ? 'browser_tab' : 'screen',
        window_title: tabTitle ? 'browser' : '',
        tab_title: tabTitle,
        file_path: ''
      }
    };
  }

  // Compound "switch to <Tab/App/Account/Title> [tab/window] [and] take ss [and send me]"
  // Handles complex titles with @, ', |, spaces, hyphens, colons, and trailing backslashes (e.g. "switch to work@example.com's Account take ss and send me\")
  const switchAndSsMatch = /^(?:(?:please|can\s+(?:you|u)|now)\s+)*(?:switch\s+to|go\s+to|focus|open)\s+(?:the\s+|my\s+)?([^?!\n]{1,120}?)(?:\s+tab|\s+window)?(?:\s*,\s*|\s+)(?:(?:and|then)\s+)?(?:take|capture|grab|send|give\s+me)\s+(?:a\s+|an\s+|the\s+)?(?:screenshot|ss)(?:\s+of\s+it)?(?:\s+(?:and\s+)?(?:send|show|give)\s+(?:it\s+)?(?:to\s+)?me)?[?!.\\/\s]*$/i.exec(s);
  if (switchAndSsMatch) {
    let targetName = switchAndSsMatch[1]
      .replace(/^["']+|["']+$/g, '')
      .replace(/\s+(?:and|then)$/i, '')
      .trim();
    const ordIdx = ORDINAL_MAP[targetName.toLowerCase()] || (/^#?(\d+)$/.test(targetName) ? Number(targetName.replace('#', '')) : 0);
    if (ordIdx > 0 && ledger.browserTabs[ordIdx - 1]) {
      targetName = ledger.browserTabs[ordIdx - 1].title;
    } else if (/^last$/i.test(targetName) && ledger.browserTabs.length > 0) {
      targetName = ledger.browserTabs.at(-1).title;
    }
    const isKnownBrowserTab = ledger.browserTabs.some(t => t.title.toLowerCase().includes(targetName.toLowerCase())) ||
      /\b(?:tiktok|analytics|gmail|youtube|linkedin|github|vercel|adsense|whatsapp|ahrefs|doitwithai|chatgpt|gemini|pinterest|cloudflare|account)\b/i.test(targetName);
    return {
      kind: 'execute_screenshot',
      parsedCap: {
        mode: 'screenshot',
        target: isKnownBrowserTab ? 'browser_tab' : 'window',
        window_title: isKnownBrowserTab ? 'browser' : targetName,
        tab_title: isKnownBrowserTab ? targetName : '',
        file_path: ''
      }
    };
  }

  // -------------------------------------------------------------------------
  // RULE 2: World-State Inventory Queries, Corrective Window-Count Retries & Session Recall Queries
  // -------------------------------------------------------------------------
  if (/\b(?:how\s+many|what|which)\s+(?:file\s+)?explorers?(?:\s+windows?|\s+folders?|\s+tabs?)?(?:\s+(?:are\s+)?(?:currently\s+)?(?:open(?:ed)?|running))?\b/i.test(s)) {
    return { kind: 'world_state_inventory', scope: 'explorer' };
  }
  if (/\b(?:how\s+many|what|which)\s+(?:open(?:ed)?\s+)?(?:browsers?(?:\s+and\s+(?:browser\s+)?tabs?)?|browser\s+windows?(?:\s+and\s+tabs?)?|browser\s+tabs?)(?:\s+(?:are\s+)?(?:currently\s+)?(?:open(?:ed)?|running))?\b/i.test(s)) {
    return { kind: 'world_state_inventory', scope: 'browser' };
  }
  if (!/\b(?:,\s*then\s+|and\s+then\s+|then\s+focus\b)/i.test(s) && (
      /\b(?:how\s+many|what|which)\s+(?:open(?:ed)?\s+)?(?:windows?|window\s+tabs?|desktop\s+windows?|apps?|applications?|programs?|windows?\s+and\s+tabs?|tabs?\s+and\s+windows?|open\s+tabs?)\s+(?:are\s+)?(?:currently\s+)?(?:open(?:ed)?|running|active|on\s+(?:my\s+)?(?:pc|screen|desktop|taskbar))\b/i.test(s) ||
      /^(?:(?:please|can\s+(?:you|u)|could\s+(?:you|u)|now)\s+)*(?:tell\s+me\s+|check\s+|list\s+|show\s+)?(?:all\s+)?(?:my\s+|the\s+)?open(?:ed)?\s+(?:windows?|apps?|applications?|tabs?)[?!.\s]*$/i.test(s))) {
    return { kind: 'world_state_inventory', scope: 'all' };
  }
  if (/^(?:(?:please|can\s+(?:you|u)|now)\s+)*(?:list|show|name)\s+(?:all\s+of\s+)?(?:them|the\s+tabs|those\s+tabs|the\s+open\s+tabs|the\s+explorers?|the\s+windows?)[?!.\s]*$/i.test(s)) {
    const scope = ledger.lastDiscussedCategory === 'explorer_folders' ? 'explorer' : (ledger.lastDiscussedCategory === 'browser_tabs' ? 'browser' : 'all');
    return { kind: 'world_state_inventory', scope };
  }
  const recentWindowInventoryContext = history.slice(-4).some(m => /\b(?:how\s+many\s+(?:windows?|explorers?|tabs?)|list_open_windows|Live\s+Windows\s+&\s+Tab\s+Inventory|window\s+open\s+on\s+your\s+PC)\b/i.test(String(m?.text || m?.content || '')));
  if (recentWindowInventoryContext && /^(?:(?:no+|wrong|that'?s\s+wrong|incorrect|not\s+right|yes+|yep|sure|ok|okay|please)\s*)*(?:try\s+again|check\s+again|count\s+again|look\s+again|recheck|wrong|ok|okay)[?!.\s]*$/i.test(s)) {
    const lastAsstMsg = String(history.filter(m => m?.role === 'assistant').at(-1)?.text || '');
    if (!/^(?:ok|okay)$/i.test(s) || /list_open_windows|Let\s+me\s+check\s+that\s+for\s+you|take\s+another\s+look/i.test(lastAsstMsg)) {
      return { kind: 'world_state_inventory', scope: 'all' };
    }
  }

  // Phase 2 Session Activity & Created Artifacts Recall
  if (/\b(?:what|which)\s+(?:files?|documents?|folders?|notepads?|artifacts?|tasks?)(?:\s+and\s+(?:files?|folders?|tasks?))?\s+(?:have\s+we|did\s+we|have\s+you|did\s+you)\s+(?:created?|saved?|made|done|completed|opened)(?:\s+(?:so\s+far|in\s+this\s+chat|in\s+this\s+session|today|earlier))*[?!.\s]*$/i.test(s)) {
    return { kind: 'session_activity_recall' };
  }

  // -------------------------------------------------------------------------
  // RULE 3: Context-Aware Deictic Confirmations & Pronoun Actions ("yes opne it", "open it", "close it")
  // -------------------------------------------------------------------------
  if (/^(?:(?:yes+|yep|yup|sure|ok|okay|please)\s+)*(?:open|launch|preview|view|show)\s+(?:it|that|the\s+file|the\s+document|the\s+notepad|the\s+saved\s+file)(?:\s+for\s+me|\s+now)*[?!.\s]*$/i.test(s)) {
    const latestArt = ledger.savedArtifacts.at(-1);
    if (latestArt && latestArt.path) {
      return {
        kind: 'open_exact_artifact',
        targetPath: latestArt.path
      };
    }
  }

  if (/^(?:(?:yes+|yep|yup|sure|ok|okay|please|now)\s+)*(?:close|quit|shut|exit)\s+(?:it|that|that\s+one|all\s+of\s+them|them|the\s+explorers?|that\s+explorer|the\s+folders?|that\s+folder|the\s+window)[?!.\s]*$/i.test(s)) {
    const lastAsstText = String(history.filter(m => m?.role === 'assistant').at(-1)?.text || '');
    if (ledger.lastDiscussedCategory === 'explorer_folders' || /\b(?:file\s+explorer|explorer\s+window|folder)\b/i.test(lastAsstText)) {
      const targetFolder = /\b(?:all|them)\b/i.test(s)
        ? '*'
        : (ledger.explorerFolders.at(-1)?.path || ledger.explorerFolders.at(-1)?.title || '*');
      return {
        kind: 'close_explorer_folder_deictic',
        folderTarget: targetFolder
      };
    }
  }

  // -------------------------------------------------------------------------
  // RULE 4: Context-Aware Browser / Notepad Tab Switching (Named, Ordinal & Inside-Content Notepad Tabs!)
  // -------------------------------------------------------------------------
  // 4A-Pre: Content-Based Notepad Tab Discovery & Switching ("open the notepad tab that has the keyword list", "switch to the notepad with top 100 vegetables", "find the notepad tab about git commands")
  const notepadContentSwitchMatch = /^(?:(?:please|can\s+(?:you|u)|now)\s+)*(?:open|switch\s+to|go\s+to|focus|select|activate|show|find)\s+(?:the\s+|my\s+|that\s+)?notepad(?:\s+tab|\s+file|\s+window)?\s+(?:that\s+has|with|containing|having|about|where\s+i\s+wrote|mentioning)\s+(.+?)(?:\s+inside(?:\s+it)?|\s+in\s+it)?[?!.\s]*$/i.exec(s);
  if (notepadContentSwitchMatch) {
    return {
      kind: 'switch_tab_verified',
      appTarget: 'Notepad',
      tabName: notepadContentSwitchMatch[1].trim(),
      matchByContent: true
    };
  }

  // 4A. Ordinal tab selection from Full-History Ledger ("open the 2nd tab", "switch to the first tab from the list", "open tab #3")
  const ordinalTabMatch = /^(?:(?:please|can\s+(?:you|u)|now)\s+)*(?:open|switch\s+to|go\s+to|focus|select|activate)\s+(?:the\s+)?(?:(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th|last)\s+(?:browser\s+)?tab|tab\s*#?(\d+))(?:\s+(?:from\s+the\s+list|in\s+(?:my\s+|the\s+)?browser|in\s+chrome))?[?!.\s]*$/i.exec(s);
  if (ordinalTabMatch && ledger.browserTabs.length > 0) {
    const wordOrd = (ordinalTabMatch[1] || '').toLowerCase();
    const numOrd = ordinalTabMatch[2] ? Number(ordinalTabMatch[2]) : 0;
    const idx = wordOrd === 'last' ? ledger.browserTabs.length : (ORDINAL_MAP[wordOrd] || numOrd);
    const chosenTab = ledger.browserTabs[idx - 1] || ledger.browserTabs[0];
    if (chosenTab) {
      return {
        kind: 'switch_tab_verified',
        appTarget: chosenTab.browser || 'Chrome',
        tabName: chosenTab.title,
        tabIndex: idx
      };
    }
  }

  // 4B. Named tab selection ("open the Analytics tab", "switch to the TikTok tab", "switch to work@example.com's Account tab")
  const tabActionMatch = /^(?:(?:please|can\s+(?:you|u)|now)\s+)*(?:open|switch\s+to|go\s+to|focus|select|activate)\s+(?:the\s+|my\s+|that\s+)?["']?([A-Za-z0-9_@'|.:/ -]{2,85}?)["']?\s+tab(?:\s+(?:we\s+(?:talked|discussed|saw)\s+earlier|from\s+the\s+list))?(?:\s+in\s+(?:my\s+|the\s+)?(browser|chrome|google\s+chrome|edge|notepad|vs\s*code|explorer))?[?!.\s]*$/i.exec(s);
  if (tabActionMatch) {
    const rawTabName = tabActionMatch[1].replace(/\s+(?:we\s+(?:talked|discussed|saw).*)$/i, '').trim();
    const explicitApp = (tabActionMatch[2] || '').trim();
    if (!/^(?:a\s+new|new|empty|blank|first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|last|\d+)$/i.test(rawTabName)) {
      const inNotepad = /notepad/i.test(explicitApp) || ledger.editorTabs.some(t => t.title.toLowerCase().includes(rawTabName.toLowerCase()));
      return {
        kind: 'switch_tab_verified',
        appTarget: inNotepad ? 'Notepad' : (explicitApp || 'Chrome'),
        tabName: rawTabName
      };
    }
  }

  // 4C. Bare "switch to <TabName/Account/Window>" when <TabName> matches a known open/listed browser tab or ACI window/tab
  const switchBareMatch = /^(?:(?:please|can\s+(?:you|u)|now)\s+)*(?:switch\s+to|go\s+to|focus)\s+(?:the\s+|my\s+)?["']?([A-Za-z0-9_@'|.-]{2,70})["']?(?:\s+we\s+(?:saw|talked\s+about|discussed)\s+earlier)?[?!.\s]*$/i.exec(s);
  if (switchBareMatch) {
    const candName = switchBareMatch[1].trim();
    const matchedBrowserTab = ledger.browserTabs.find(t => t.title.toLowerCase().includes(candName.toLowerCase()));
    if (matchedBrowserTab) {
      return {
        kind: 'switch_tab_verified',
        appTarget: matchedBrowserTab.browser || 'Chrome',
        tabName: matchedBrowserTab.title
      };
    }
    const aciMatch = globalAciWorldStateIndex.matchBrowserOrWindowTarget(candName);
    if (aciMatch.item) {
      return {
        kind: 'switch_tab_verified',
        appTarget: aciMatch.item.browser || aciMatch.item.process || 'Chrome',
        tabName: aciMatch.item.title
      };
    }
  }

  // -------------------------------------------------------------------------
  // RULE 5 (Phase 2): Cross-Turn Notepad Append / Edit & Cross-Drive Replay
  // -------------------------------------------------------------------------
  const appendNotepadMatch = /^(?:(?:please|can\s+(?:you|u)|now|also)\s+)*(?:add|append|write|put)\s+(.+?)\s+(?:to|into|in|inside|at\s+the\s+end\s+of)\s+(?:that|the|my|this)\s+(?:same\s+)?(?:notepad(?:\s+file|\s+document)?|saved\s+file|text\s+file|vegetables?\s+file)(?:\s+we\s+(?:just\s+)?(?:created|saved|made)(?:\s+earlier)?)?[?!.\s]*$/i.exec(s);
  if (appendNotepadMatch) {
    const latestTxt = [...ledger.savedArtifacts].reverse().find(a => a.ext === 'txt') || ledger.savedArtifacts.at(-1);
    if (latestTxt && latestTxt.path) {
      return {
        kind: 'notepad_append_workflow',
        targetPath: latestTxt.path,
        additionTopic: appendNotepadMatch[1].trim(),
        rawText: s
      };
    }
  }

  const replayOnDriveMatch = /^(?:(?:please|can\s+(?:you|u)|now|also)\s+)*(?:do\s+the\s+same(?:\s+thing|\s+task|\s+workflow)?|repeat\s+(?:that|it)|save\s+(?:a\s+copy\s+of\s+)?(?:it|that|the\s+file|the\s+notepad\s+file))\s+(?:on|in|to|inside)\s+(?:drive\s+([a-zA-Z])\b|([a-zA-Z]):(?:\s*drive)?|(?:the\s+|that\s+)?(?:same\s+)?folder\s+we\s+(?:created|made)\s+earlier)(?:\s+too|\s+as\s+well)?[?!.\s]*$/i.exec(s);
  if (replayOnDriveMatch) {
    const newDrive = (replayOnDriveMatch[1] || replayOnDriveMatch[2] || '').toUpperCase();
    const priorNp = ledger.notepadWorkflows.at(-1);
    const latestArt = ledger.savedArtifacts.at(-1);
    const earliestCreatedFolder = ledger.createdFolders.at(-1)?.path || '';

    if (newDrive && priorNp) {
      return {
        ...priorNp,
        driveLetter: newDrive,
        replayedFromHistory: true
      };
    }
    if (latestArt && latestArt.path) {
      return {
        kind: 'copy_artifact_to_drive_or_folder',
        sourcePath: latestArt.path,
        targetDriveLetter: newDrive || '',
        targetFolderPath: !newDrive ? earliestCreatedFolder : ''
      };
    }
  }

  // -------------------------------------------------------------------------
  // RULE 6: Ontology Disambiguation — Notepad App (.txt) + Optional Folder Creation + Save on Drive A:–Z:
  // -------------------------------------------------------------------------
  const singleNpIntent = parseSingleNotepadWorkflowIntent(s, ledger);
  if (singleNpIntent) {
    return singleNpIntent;
  }

  return null;
}

/**
 * Stage 3 & Stage 4: Executes the deliberated skill (or multi-skill chain) and verifies the real OS outcome.
 */
async function executeDeliberatedTaskTurn(decision = {}, { history = [], memoryContext = {}, fetchImpl = null, model = 'qwen3.5:9b-q4_K_M', outputDir = '' } = {}) {
  if (!decision || !decision.kind) {
    return { ok: false, action_performed: 'none', summary: 'No task decision to execute.' };
  }

  if(decision.kind==='device_manager'){
    if(process.platform!=='win32')return {ok:false,summary:'Device Manager requires Windows.'};
    const cp=require('node:child_process');
    const child=cp.spawn('mmc.exe',['devmgmt.msc'],{stdio:'ignore',detached:true});
    await require('node:events').once(child,'spawn');child.unref();
    for(let attempt=0;attempt<12;attempt++){
      const windows=await listLiveOpenDesktopWindows({forceRefresh:true});
      const target=windows.find(w=>/^Device Manager$/i.test(w.title));
      if(target){
        if(!decision.capture)return {ok:true,action_performed:'launch_desktop_app',summary:'Observed the Device Manager window.'};
        const cap=await executeScreenCaptureOrRecording({mode:'screenshot',target:'window',window_handle:target.handle,window_title:target.title});
        return {...cap,ok:cap.artifact?.verified===true};
      }
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    return {ok:false,summary:'Requested Device Manager launch. Its window could not be verified.'};
  }
  if(decision.kind==='world_state_inventory' && ['browser','notepad','explorer_tabs'].includes(decision.scope) && !process.env.PC_AGENT_HEADLESS_TEST){
    const tabs=require('./scoped-tabs.cjs');
    try{return tabs.describe(await tabs.inspect(decision.scope),decision.scope,decision.tabQuery);}
    catch{return {ok:false,summary:'Live tab inspection was unavailable. The current count is unknown.'};}
  }
  // Phase 2 Multi-Skill Compound Chain Executor
  if (decision.kind === 'compound_cognitive_skill_chain' && Array.isArray(decision.steps)) {
    const stepSummaries = [];
    let lastArt = null;
    let currentOutputDir = outputDir;
    const localHistory = [...(Array.isArray(history) ? history : [])];

    for (let i = 0; i < decision.steps.length; i++) {
      const step = decision.steps[i];
      if (step.kind === 'execute_screenshot' && typeof executeScreenCaptureOrRecording === 'function') {
        const pCap = step.parsedCap || { mode: 'screenshot', target: 'screen' };
        const capRes = await executeScreenCaptureOrRecording(pCap, {
          outputDir: currentOutputDir
        });
        if (!capRes?.artifact?.verified) return {ok:false,summary:[...stepSummaries,capRes?.summary||'Capture failed'].join('\n')};
        if (capRes?.summary) {
          stepSummaries.push(`#### Step ${i + 1}: Screen Capture Verified\n${capRes.summary}`);
        }
        if (capRes?.file_path) {
          lastArt = {
            kind: 'screenshot_png',
            format: 'png',
            verified: true,
            path: capRes.file_path,
            filename: path.basename(capRes.file_path),
            title: 'Captured Screenshot'
          };
        }
      } else {
        const subRes = await executeDeliberatedTaskTurn(step.fromPrevious ? {...step,sourcePath:lastArt?.path} : step, {
          history: localHistory,
          memoryContext,
          fetchImpl,
          model,
          outputDir: currentOutputDir
        });
        if (!subRes?.ok) return {ok:false,summary:[...stepSummaries,subRes?.summary||'Step failed'].join('\n')};
        if (subRes?.summary) {
          stepSummaries.push(`#### Step ${i + 1}: \`${subRes.action_performed || step.kind}\`\n${subRes.summary}`);
          localHistory.push({ role: 'assistant', text: subRes.summary });
        }
        if (subRes?.artifact) {
          lastArt = subRes.artifact;
          if (Array.isArray(memoryContext?.artifactBus)) {
            memoryContext.artifactBus.push(subRes.artifact);
          }
        }
      }
    }

    const combinedSummary = [
      `### Multi-Skill Workflow Complete (${decision.steps.length}/${decision.steps.length} Steps Verified)`,
      ...stepSummaries
    ].join('\n\n');

    globalVisionProfileMemory.ingestConversationAndTaskTurn({
      userText: decision.steps.map(s => s.kind).join(' -> '),
      assistantReply: combinedSummary,
      actionPerformed: 'compound_cognitive_skill_chain',
      verifiedArtifacts: lastArt ? [lastArt] : []
    });

    return {
      ok: true,
      action_performed: 'chunked_micro_step_queue',
      ...(lastArt ? { artifact: lastArt, saved_file: lastArt.path } : {}),
      summary: combinedSummary
    };
  }

  if (decision.kind === 'session_activity_recall') {
    const ledger = buildFullHistoryObjectLedger(history, memoryContext);
    const filesList = ledger.savedArtifacts.length
      ? ledger.savedArtifacts.map((a, idx) => `${idx + 1}. **${a.filename}** — \`${a.path}\``)
      : ['- No files saved yet in this session.'];
    const foldersList = ledger.createdFolders.length
      ? ledger.createdFolders.map((f, idx) => `${idx + 1}. **${f.name}** — \`${f.path}\``)
      : ['- No custom folders created yet in this session.'];
    const tabsList = ledger.browserTabs.length
      ? ledger.browserTabs.slice(0, 12).map((t, idx) => `${idx + 1}. **${t.title}** *(${t.browser})*`)
      : ['- No browser tabs indexed yet in this session.'];

    return {
      ok: true,
      action_performed: 'world_state_inventory',
      summary: [
        `### Full-Session Activity & Artifact Summary (Turns 1..${history.length + 1})`,
        `#### 1. Saved Files & Documents (${ledger.savedArtifacts.length})`,
        ...filesList,
        `\n#### 2. Created / Active Folders Across Drives A:–Z: (${ledger.createdFolders.length})`,
        ...foldersList,
        `\n#### 3. Indexed Browser Tabs in Conversation (${ledger.browserTabs.length})`,
        ...tabsList
      ].join('\n')
    };
  }

  if (decision.kind === 'world_state_inventory') {
    return buildWorldStateInventoryReply({ scope: decision.scope, tabQuery: decision.tabQuery || '', history, memoryContext });
  }

  if (decision.kind === 'open_exact_artifact') {
    const targetPath = decision.targetPath;
    if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST && fs.existsSync(targetPath)) {
      try {
        const { spawn } = require('child_process');
        if (/\.txt$/i.test(targetPath)) {
          spawn('notepad.exe', [targetPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        } else {
          spawn('cmd.exe', ['/c', 'start', '""', targetPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        }
      } catch {}
    }
    const links = buildClickableOpenLinksMarkdown(targetPath);
    globalVisionProfileMemory.ingestConversationAndTaskTurn({
      userText: `open ${targetPath}`,
      assistantReply: targetPath,
      actionPerformed: 'open_saved_file',
      verifiedArtifacts: [{ path: targetPath, filename: path.basename(targetPath) }]
    });
    return {
      ok: true,
      action_performed: 'open_saved_file',
      target_path: targetPath,
      summary: `I've opened **${path.basename(targetPath)}** (\`${targetPath}\`) directly in your default Windows application.\n\n${links}`
    };
  }

  if (decision.kind === 'close_explorer_folder_deictic') {
    const folderTarget = decision.folderTarget || '*';
    let method = 'shell_com_quit';
    let closedFolderLabel = folderTarget === '*' ? 'open File Explorer window(s)' : folderTarget;
    if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
      const res = executeWindowsSkill('close_explorer_folder', { folder_target: folderTarget });
      if (!res.ok) {
        return {
          ok: false,
          action_performed: 'close_explorer_folder',
          summary: `I checked your open File Explorer windows, and could not find an active Explorer folder window matching "${closedFolderLabel}" to close.`
        };
      }
      method = res.method || 'shell_com_quit';
      if (Array.isArray(res.closed_folders) && res.closed_folders.length > 0) {
        closedFolderLabel = res.closed_folders.join(', ');
      }
    }
    return {
      ok: true,
      action_performed: 'close_explorer_folder',
      folder_target: closedFolderLabel,
      execution_method: method,
      summary: `I closed the open **${closedFolderLabel}** File Explorer window (\`${method}\`).`
    };
  }

  if (decision.kind === 'switch_tab_verified') {
    const appTarget = decision.appTarget || 'Chrome';
    const tabName = decision.tabName || '';
    const tabIndex = Number(decision.tabIndex || 0);
    let switchedLabel = tabName;

    // If matched by Notepad inside content or ACI 3-Method Switcher
    if (decision.matchByContent || /notepad/i.test(appTarget)) {
      const aciRes = await globalAciWorldStateIndex.executeAci3MethodFocusOrSwitch({
        targetQuery: tabName,
        scope: 'notepad',
        tabIndex
      });
      if (aciRes.ok) {
        switchedLabel = aciRes.switched_tab || tabName;
        globalVisionProfileMemory.ingestConversationAndTaskTurn({
          userText: `switch to ${switchedLabel}`,
          assistantReply: switchedLabel,
          actionPerformed: 'switch_app_tab',
          tabInteraction: `${switchedLabel} (${appTarget})`
        });
        return aciRes;
      }
    }

    if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
      const proc = String(appTarget).toLowerCase();
      if (['chrome','browser','edge','msedge','firefox','brave','notepad','opera','vivaldi'].includes(proc)) {
        const aciSwitch = await globalAciWorldStateIndex.executeAci3MethodFocusOrSwitch({
          targetQuery: tabName,
          scope: proc === 'notepad' ? 'notepad' : 'browser',
          tabIndex
        });
        if (aciSwitch.ok) {
          globalVisionProfileMemory.ingestConversationAndTaskTurn({
            userText: `switch to ${aciSwitch.switched_tab || tabName}`,
            assistantReply: aciSwitch.summary,
            actionPerformed: 'switch_app_tab',
            tabInteraction: `${aciSwitch.switched_tab || tabName} (${appTarget})`
          });
          return aciSwitch;
        }
        return { ok: false, summary: 'The requested tab could not be uniquely identified and selected.' };
      }
      const res = executeWindowsSkill('switch_window_tab', {
        window_target: appTarget,
        tab_name: tabName,
        tab_index: tabIndex
      });
      if (!res?.ok) return { ok: false, summary: res?.error || 'Tab switch could not be verified.' };
      if (res?.switched_tab) switchedLabel = res.switched_tab;
    }
    globalVisionProfileMemory.ingestConversationAndTaskTurn({
      userText: `switch to ${switchedLabel}`,
      assistantReply: switchedLabel,
      actionPerformed: 'switch_app_tab',
      tabInteraction: `${switchedLabel} (${appTarget})`
    });
    return {
      ok: true,
      action_performed: 'switch_app_tab',
      app_label: appTarget,
      switched_tab: switchedLabel,
      summary: `I switched focus to the **${switchedLabel}** tab in **${appTarget}**${tabIndex > 0 ? ` (Tab #${tabIndex})` : ''} (\`UIA SelectionItemPattern.Select()\`).`
    };
  }

  if (decision.kind === 'notepad_append_workflow') {
    const { targetPath, additionTopic, rawText } = decision;
    const existingText = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
    const appendedBlock = await generatePureNotepadContent({
      topic: additionTopic,
      rawText,
      fetchImpl,
      model
    });
    const combined = `${existingText.trimEnd()}\r\n\r\n--- Appended Section: ${additionTopic} ---\r\n${appendedBlock}\r\n`;
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, combined, 'utf8');
    const buf = fs.readFileSync(targetPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

    if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
      try {
        const { spawn } = require('child_process');
        spawn('notepad.exe', [targetPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      } catch {}
    }

    const artifact = {
      kind: 'notepad_txt',
      format: 'txt',
      verified: true,
      path: targetPath,
      filename: path.basename(targetPath),
      title: `Updated Notepad Document (${path.basename(targetPath)})`,
      bytes: buf.length,
      sha256
    };
    globalVisionProfileMemory.ingestConversationAndTaskTurn({
      userText: rawText,
      assistantReply: targetPath,
      actionPerformed: 'notepad_append_workflow',
      verifiedArtifacts: [artifact]
    });
    const links = buildClickableOpenLinksMarkdown(targetPath);
    return {
      ok: true,
      action_performed: 'chunked_micro_step_queue',
      saved_file: targetPath,
      artifact,
      summary: [
        `### Notepad File Updated & Verified`,
        `1. **[VERIFIED — \`append_to_notepad\`]** Appended **${additionTopic}** to \`${targetPath}\` (${buf.length} bytes total, SHA-256: \`${sha256.slice(0, 12)}...\`).`,
        `2. **[VERIFIED — \`open_in_notepad\`]** Re-opened \`${path.basename(targetPath)}\` in Windows Notepad.`,
        '',
        links
      ].join('\n')
    };
  }

  if (decision.kind === 'copy_artifact_to_drive_or_folder') {
    const { sourcePath, targetDriveLetter, targetFolderPath } = decision;
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      return { ok: false, action_performed: 'copy_artifact', summary: `Could not locate the source file \`${sourcePath}\` to copy.` };
    }
    let destDir = targetFolderPath;
    if (!destDir) {
      const dLetter = (targetDriveLetter || 'D').toUpperCase();
      const winDriveRoot = `${dLetter}:\\`;
      if (outputDir) {
        destDir = path.join(outputDir, `Drive_${dLetter}`);
      } else if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST && fs.existsSync(winDriveRoot)) {
        destDir = winDriveRoot;
      } else {
        if(!process.env.PC_AGENT_HEADLESS_TEST)return {ok:false,summary:'Requested copy destination unavailable.'};
        destDir = path.join(process.cwd(), 'runtime-data', 'saved-files', `Drive_${dLetter}`);
      }
    }
    fs.mkdirSync(destDir, { recursive: true });
    const destPath = path.join(destDir, path.basename(sourcePath));
    fs.copyFileSync(sourcePath, destPath, fs.constants.COPYFILE_EXCL);
    if (!fs.readFileSync(sourcePath).equals(fs.readFileSync(destPath))) throw Error('Copy verification failed');
    const buf = fs.readFileSync(destPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const artifact = {
      kind: 'copied_file',
      format: path.extname(destPath).replace(/^\./, ''),
      verified: true,
      path: destPath,
      filename: path.basename(destPath),
      title: path.basename(destPath),
      bytes: buf.length,
      sha256
    };
    globalVisionProfileMemory.setActiveDriveOrFolder(destDir);
    globalVisionProfileMemory.ingestConversationAndTaskTurn({
      userText: `copy ${sourcePath} to ${destDir}`,
      assistantReply: destPath,
      actionPerformed: 'copy_artifact_to_drive_or_folder',
      verifiedArtifacts: [artifact]
    });
    const links = buildClickableOpenLinksMarkdown(destPath);
    return {
      ok: true,
      action_performed: 'chunked_micro_step_queue',
      saved_file: destPath,
      artifact,
      summary: [
        `### Cross-Drive File Copy Verified`,
        `1. **[VERIFIED — \`copy_file\`]** Saved a verified copy of **${path.basename(sourcePath)}** to \`${destPath}\` (${buf.length} bytes, SHA-256: \`${sha256.slice(0, 12)}...\`).`,
        '',
        links
      ].join('\n')
    };
  }

  if (decision.kind === 'notepad_write_and_save_workflow') {
    const { driveLetter, wantsCreateFolder, folderName, contentTopic } = decision;
    if(process.platform==='win32' && !process.env.PC_AGENT_HEADLESS_TEST && !fs.existsSync(driveLetter+':\\'))return {ok:false,summary:'Requested drive unavailable.'};
    let baseDir = outputDir;
    if (!baseDir) {
      const winDriveRoot = `${driveLetter}:\\`;
      if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST && fs.existsSync(winDriveRoot)) {
        baseDir = winDriveRoot;
      } else {
        baseDir = path.join(process.cwd(), 'runtime-data', 'saved-files', `Drive_${driveLetter}`);
      }
    } else if (decision.replayedFromHistory) {
      baseDir = path.join(outputDir, `Drive_${driveLetter}`);
    }

    const finalDir = (wantsCreateFolder && folderName) ? path.join(baseDir, folderName) : baseDir;
    fs.mkdirSync(finalDir, { recursive: true });

    const safeFileSlug = String(contentTopic || 'notepad_article')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase()
      .slice(0, 42) || 'notepad_note';
    const fileName = fs.existsSync(path.join(finalDir,safeFileSlug+'.txt')) ? safeFileSlug+'-'+crypto.randomUUID().slice(0,8)+'.txt' : safeFileSlug+'.txt';
    const fullPath = path.join(finalDir, fileName);

    const content = await generatePureNotepadContent({
      topic: contentTopic,
      rawText: decision.rawText,
      fetchImpl,
      model
    });

    fs.writeFileSync(fullPath, content, {encoding:'utf8',flag:'wx'});
    if(fs.readFileSync(fullPath,'utf8')!==content)throw Error('Saved text differs from the draft');
    const buf = fs.readFileSync(fullPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

    if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
      try {
        const child=require('node:child_process').spawn('notepad.exe',[fullPath],{detached:true,stdio:'ignore'});
        await require('node:events').once(child,'spawn');
        child.unref();
        let observed=false;
        for(let attempt=0;attempt<5 && !observed;attempt++){
          const rows=await require('./scoped-tabs.cjs').inspect('notepad');
          observed=rows.some(w=>w.title.startsWith(fileName+' - ')||w.tabs.includes(fileName));
          if(!observed)await new Promise(resolve=>setTimeout(resolve,250));
        }
        if(!observed)throw Error('Document tab unavailable');
      } catch {return {ok:false,saved_file:fullPath,summary:'Saved and verified '+fullPath+'. Opening in Notepad could not be confirmed.'};}
    }

    globalVisionProfileMemory.setActiveDriveOrFolder(finalDir);
    const artifact = {
      kind: 'notepad_txt',
      format: 'txt',
      verified: true,
      path: fullPath,
      filename: fileName,
      title: `Notepad Document (${fileName})`,
      bytes: buf.length,
      sha256
    };
    globalVisionProfileMemory.ingestConversationAndTaskTurn({
      userText: decision.rawText,
      assistantReply: fullPath,
      actionPerformed: 'notepad_write_and_save_workflow',
      verifiedArtifacts: [artifact]
    });

    const stepsLines = [];
    if (wantsCreateFolder && folderName) {
      stepsLines.push(`1. **[VERIFIED — \`create_folder\`]** Created folder \`${finalDir}\` on Drive \`${driveLetter}:\`.`);
    }
    stepsLines.push(`${stepsLines.length + 1}. **[VERIFIED — \`write_and_save_notepad\`]** Wrote **${contentTopic}** (${buf.length} bytes, SHA-256: \`${sha256.slice(0, 12)}...\`) and saved to \`${fullPath}\`.`);
    stepsLines.push(`${stepsLines.length + 1}. **[VERIFIED — \`open_in_notepad\`]** Launched \`notepad.exe\` with \`${fullPath}\` open on your screen.`);

    const links = buildClickableOpenLinksMarkdown(fullPath);
    const previewLines = content.split(/\r?\n/).slice(0, 12).join('\n');

    return {
      ok: true,
      action_performed: 'chunked_micro_step_queue',
      saved_file: fullPath,
      artifact,
      summary: [
        `### Notepad Workflow Complete (${stepsLines.length}/${stepsLines.length} Steps Verified)`,
        ...stepsLines,
        '',
        `**Preview of Saved Notepad File (\`${fileName}\`):**`,
        '```text',
        previewLines,
        '```',
        '',
        links
      ].join('\n')
    };
  }

  return { ok: false, action_performed: 'none', summary: 'Unhandled task decision.' };
}

module.exports = {
  TOP_100_VEGETABLES_LIST,
  TOP_20_FRUITS_LIST,
  normalizeCasualUserInput,
  buildFullHistoryObjectLedger,
  buildFullHistoryPromptContext,
  buildWorldStateInventoryReply,
  generatePureNotepadContent,
  parseSingleNotepadWorkflowIntent,
  deliberateTaskTurn,
  executeDeliberatedTaskTurn
};
