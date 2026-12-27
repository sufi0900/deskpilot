'use strict';

/**
 * PC Voice Agent v1.4.1 — Universal System-Wide Deep Fuzzy File, Folder & Content Search Engine
 *
 * UNIVERSAL & GLOBAL ARCHITECTURE RULE (A–Z / All-Case Generalization):
 * - NEVER hardcodes specific drive letters (C/D/E), specific folder names, or specific filenames.
 * - Dynamically enumerates ALL mounted drives (A:\ through Z:\) and OS-registered User Shell Folders (including OneDrive).
 * - Resolves user file/folder queries even when:
 *   1. The user does NOT know the file extension (.png, .xlsx, .docx, .pdf, .mp4, .md, etc.).
 *   2. The user only remembers a partial, misspelled, or phonetic fragment of the name.
 *   3. The user only describes the category/context ("an image somewhere on my D or F drive", "a spreadsheet I worked on recently", "a note containing keyword X").
 *   4. The user refers deictically to a previously inspected drive or directory.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const UNIVERSAL_EXTENSION_MAP = {
  image: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg', '.ico', '.avif', '.tiff', '.heic'],
  video: ['.mp4', '.mkv', '.webm', '.avi', '.mov', '.wmv', '.flv', '.m4v'],
  audio: ['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac', '.wma'],
  document: ['.pdf', '.docx', '.doc', '.txt', '.md', '.rtf', '.odt', '.tex', '.epub'],
  spreadsheet: ['.xlsx', '.xls', '.csv', '.tsv', '.ods'],
  presentation: ['.pptx', '.ppt', '.odp', '.key'],
  code: ['.js', '.cjs', '.mjs', '.jsx', '.ts', '.tsx', '.py', '.html', '.css', '.json', '.yaml', '.yml', '.sh', '.ps1', '.sql', '.cpp', '.c', '.cs', '.java', '.go', '.rs'],
  archive: ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz'],
  executable: ['.exe', '.msi', '.bat', '.cmd', '.appimage'],
  library: ['.dll', '.sys', '.so', '.dylib'],
  shortcut: ['.lnk', '.url']
};

const SKIP_SYSTEM_DIRS = new Set([
  'node_modules', '.git', '.venv', 'venv', '__pycache__', '.pytest_cache',
  'windows', 'program files', 'program files (x86)', 'programdata', 'appdata',
  '$recycle.bin', 'system volume information', 'recovery', 'perflogs', 'msocache',
  'intel', 'amd', 'nvidia', '.cache', '.npm', '.vscode-server', 'dist-build'
]);

function classifyUniversalCategory(entryName = '', isDir = false) {
  if (isDir) return 'folder';
  const ext = path.extname(String(entryName || '')).toLowerCase();
  for (const [cat, exts] of Object.entries(UNIVERSAL_EXTENSION_MAP)) {
    if (exts.includes(ext)) return cat;
  }
  return 'file';
}

/**
 * Computes character-trigram + subsequence similarity (0.0 to 1.0) so misspelled or partial queries
 * without extensions still match their intended file or folder universally.
 */
function computeFuzzySimilarity(queryToken = '', targetWord = '') {
  const a = String(queryToken || '').toLowerCase().trim();
  const b = String(targetWord || '').toLowerCase().trim();
  if (!a || !b) return 0;
  if (a === b) return 1.0;
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return 0;
  if (b.startsWith(a) || (a.length >= 4 && a.startsWith(b) && b.length >= 3)) return 0.9;
  if (b.includes(a) && a.length >= 3) return 0.8;

  // Subsequence check (e.g. "kwrds" -> "keywords", "dtwithai" -> "doitwithai")
  let ai = 0;
  for (let bi = 0; bi < b.length && ai < a.length; bi++) {
    if (a[ai] === b[bi]) ai++;
  }
  const subseqRatio = ai / a.length;

  // Bigram Dice coefficient for typo resilience (e.g. "portflo" -> "portfolio", "gemni" -> "gemini")
  if (a.length < 2 || b.length < 2) return subseqRatio >= 0.85 ? 0.65 : 0;
  const bigramsA = new Set();
  for (let i = 0; i < a.length - 1; i++) bigramsA.add(a.slice(i, i + 2));
  const bigramsB = new Set();
  for (let i = 0; i < b.length - 1; i++) bigramsB.add(b.slice(i, i + 2));
  let intersect = 0;
  for (const bg of bigramsA) {
    if (bigramsB.has(bg)) intersect++;
  }
  const dice = (2 * intersect) / (bigramsA.size + bigramsB.size);
  return Math.max(dice, subseqRatio >= 0.9 ? 0.72 : 0);
}

/**
 * Parses any natural-language file/folder search or open request into universal semantic dimensions:
 * - queryTokens: meaningful name/context keywords
 * - desiredCategory: image | video | audio | document | spreadsheet | presentation | code | archive | executable | library | folder | null
 * - explicitDriveLetter: 'A'..'Z' if the user named a specific drive ("in D drive", "on F:", "inside G drive")
 * - wantsRecent: boolean if user said "recent", "latest", "newest", "last modified", "today"
 */
function parseUniversalFileQueryDimensions(rawQuery = '') {
  const s = String(rawQuery || '').trim();
  const lower = s.toLowerCase();

  let desiredCategory = null;
  if (/\b(?:image|img|photo|picture|pic|wallpaper|logo|banner|thumbnail|screenshot|png|jpg|jpeg|webp|gif|svg)\b/i.test(s)) desiredCategory = 'image';
  else if (/\b(?:excel|spreadsheet|sheet|workbook|xlsx|xls|csv|tsv)\b/i.test(s)) desiredCategory = 'spreadsheet';
  else if (/\b(?:powerpoint|presentation|slides?|deck|pptx|ppt)\b/i.test(s)) desiredCategory = 'presentation';
  else if (/\b(?:video|movie|clip|recording|mp4|mkv|webm|avi|mov)\b/i.test(s)) desiredCategory = 'video';
  else if (/\b(?:audio|song|music|podcast|voice|mp3|wav|flac|m4a)\b/i.test(s)) desiredCategory = 'audio';
  else if (/\b(?:code|script|program\s+file|source\s+file|json|python|javascript|typescript|html|css)\b/i.test(s)) desiredCategory = 'code';
  else if (/\b(?:zip|archive|compressed|rar|7z|tar)\b/i.test(s)) desiredCategory = 'archive';
  else if (/\b(?:dll|library|driver\s+file|\.dll)\b/i.test(s)) desiredCategory = 'library';
  else if (/\b(?:document|doc|docx|word\s+file|word\s+doc|pdf|text\s+file|txt|note|notes|report|article|readme|markdown|md)\b/i.test(s)) desiredCategory = 'document';
  else if (/\b(?:folder|directory|dir|subfolder|repo|repository|project\s+folder)\b/i.test(s)) desiredCategory = 'folder';

  const driveMatch = /\b(?:([A-Za-z]):(?:[\\/]|(?:\s*drive)?\b)|([A-Za-z])\s+drive(?:\s+root)?\b)/i.exec(s);
  const explicitDriveLetter = driveMatch ? (driveMatch[1] || driveMatch[2]).toUpperCase() : null;
  const wantsRecent = /\b(?:recent|recently|latest|newest|last\s+modified|today|just\s+saved|last)\b/i.test(lower);

  const STOP_WORDS = new Set([
    'can', 'you', 'u', 'please', 'plz', 'kindly', 'open', 'launch', 'start', 'run', 'view', 'show', 'see', 'read',
    'inspect', 'find', 'locate', 'search', 'look', 'check', 'where', 'up', 'the', 'my', 'a', 'an', 'this', 'that',
    'thar', 'those', 'these', 'which', 'is', 'are', 'was', 'were', 'visible', 'showing', 'present', 'located',
    'saved', 'stored', 'placed', 'lying', 'somewhere', 'anywhere', 'inside', 'on', 'in', 'into', 'from', 'at',
    'to', 'for', 'me', 'right', 'now', 'there', 'here', 'desktop', 'downloads', 'download', 'documents', 'document',
    'pictures', 'picture', 'photos', 'photo', 'image', 'img', 'pic', 'videos', 'video', 'music', 'folder', 'folders',
    'directory', 'dir', 'file', 'files', 'icon', 'icons', 'shortcut', 'app', 'application', 'program', 'software',
    'taskbar', 'pc', 'computer', 'laptop', 'windows', 'system', 'screen', 'drive', 'root', 'word', 'excel', 'sheet',
    'spreadsheet', 'pdf', 'powerpoint', 'text', 'note', 'ok', 'okay', 'bro', 'bhai', 'will', 'all', 'some', 'named',
    'called', 'like', 'something', 'about', 'related', 'recent', 'latest', 'newest'
  ]);

  const queryTokens = lower
    .replace(/\b[a-z]:[\\/]?/gi, ' ')
    .replace(/\b[a-z]\s+drive\b/gi, ' ')
    .replace(/[^a-z0-9._-]+/g, ' ')
    .split(/\s+/)
    .filter(tok => tok.length >= 2 && !STOP_WORDS.has(tok));

  const parenSuffixMatch = /\((\d+)\)/.exec(s);
  const requiredParenNumber = parenSuffixMatch ? parenSuffixMatch[1] : null;

  return {
    rawQuery: s,
    queryTokens,
    desiredCategory,
    explicitDriveLetter,
    wantsRecent,
    requiredParenNumber
  };
}

/**
 * Performs a bounded, fast multi-depth search across candidate root directories (any drive A-Z, user shell folders,
 * active working-memory folder, or custom test directories) and returns ranked matches.
 */
function searchPcFilesUniversal(rawQuery = '', {
  candidateRoots = [],
  maxDepth = 3,
  maxVisitedDirs = 120,
  maxResults = 10,
  inspectTextContent = true
} = {}) {
  const dims = parseUniversalFileQueryDimensions(rawQuery);
  if (dims.queryTokens.length === 0 && !dims.desiredCategory && !dims.wantsRecent) {
    return { dims, matches: [] };
  }

  const matches = [];
  const visitedDirs = new Set();
  let dirsScanned = 0;

  function scoreCandidate(entryName, fullPath, isDir, rootBoost, depth) {
    const ext = isDir ? '' : path.extname(entryName).toLowerCase();
    const stem = (isDir ? entryName : path.basename(entryName, ext)).toLowerCase();
    const normStem = stem.replace(/[^a-z0-9]+/g, ' ').trim();
    const stemWords = normStem.split(/\s+/).filter(Boolean);
    const category = classifyUniversalCategory(entryName, isDir);

    const requiredNumbers = dims.queryTokens.filter(t => /^\d+$/.test(t));
    if (requiredNumbers.length > 0) {
      for (const reqNum of requiredNumbers) {
        if (!stemWords.includes(reqNum) && !new RegExp('(?:^|[^0-9])' + reqNum + '(?:[^0-9]|$)').test(entryName)) {
          return;
        }
      }
    }
    if (dims.requiredParenNumber && !entryName.includes(`(${dims.requiredParenNumber})`) && !stemWords.includes(dims.requiredParenNumber)) {
      return;
    }

    let tokenScore = 0;
    let matchedTokenCount = 0;

    if (dims.queryTokens.length > 0) {
      for (const qTok of dims.queryTokens) {
        if (stem === qTok || normStem === qTok || entryName.toLowerCase() === qTok) {
          tokenScore += 65;
          matchedTokenCount++;
          continue;
        }
        let bestWordSim = 0;
        for (const w of stemWords) {
          const sim = computeFuzzySimilarity(qTok, w);
          if (sim > bestWordSim) bestWordSim = sim;
        }
        const wholeSim = computeFuzzySimilarity(qTok, stem.replace(/[^a-z0-9]/g, ''));
        const bestSim = Math.max(bestWordSim, wholeSim);

        if (bestSim >= 0.95) {
          tokenScore += 55;
          matchedTokenCount++;
        } else if (bestSim >= 0.80) {
          tokenScore += 42;
          matchedTokenCount++;
        } else if (bestSim >= 0.68) {
          tokenScore += 28;
          matchedTokenCount++;
        }
      }

      // Optional text-content fallback for small text/markdown/json/csv files when filename didn't match
      if (matchedTokenCount === 0 && inspectTextContent && !isDir && ['.txt', '.md', '.json', '.csv'].includes(ext)) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size > 0 && stat.size <= 64 * 1024) {
            const snippet = fs.readFileSync(fullPath, 'utf8').slice(0, 4096).toLowerCase();
            for (const qTok of dims.queryTokens) {
              if (qTok.length >= 3 && snippet.includes(qTok)) {
                tokenScore += 30;
                matchedTokenCount++;
              }
            }
          }
        } catch {}
      }

      if (matchedTokenCount === 0) return;
    } else if (dims.desiredCategory && category !== dims.desiredCategory) {
      return;
    }

    let totalScore = tokenScore + rootBoost - (depth * 4);
    if (dims.queryTokens.length > 0 && matchedTokenCount === dims.queryTokens.length) {
      totalScore += 25;
    }

    if (dims.desiredCategory) {
      if (category === dims.desiredCategory) {
        totalScore += 55;
      } else if (dims.desiredCategory === 'image' && isDir) {
        totalScore -= 30;
      } else if (dims.desiredCategory === 'folder' && !isDir) {
        totalScore -= 30;
      } else if (dims.desiredCategory !== 'folder' && isDir) {
        totalScore -= 15;
      }
    }

    if (dims.requiredParenNumber) {
      if (entryName.includes(`(${dims.requiredParenNumber})`)) totalScore += 45;
      else totalScore -= 15;
    }

    let mtimeMs = 0;
    try {
      mtimeMs = fs.statSync(fullPath).mtimeMs || 0;
      if (dims.wantsRecent && mtimeMs > 0) {
        const ageHours = Math.max(0, (Date.now() - mtimeMs) / (1000 * 3600));
        if (ageHours <= 24) totalScore += 25;
        else if (ageHours <= 168) totalScore += 12;
      }
    } catch {}

    matches.push({
      name: entryName,
      fullPath,
      isDir,
      category,
      score: totalScore,
      matchedTokenCount,
      mtimeMs
    });
  }

  function walkDir(dirPath, rootBoost, depth) {
    if (depth > maxDepth || dirsScanned >= maxVisitedDirs) return;
    if (!dirPath || visitedDirs.has(dirPath)) return;
    visitedDirs.add(dirPath);
    if (!fs.existsSync(dirPath)) return;

    let entries = [];
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
      dirsScanned++;
    } catch {
      return;
    }

    const subDirsToWalk = [];
    for (const entry of entries) {
      if (!entry || !entry.name || entry.name.startsWith('.') || /^desktop\.ini$/i.test(entry.name)) continue;
      const lowerName = entry.name.toLowerCase();
      if (SKIP_SYSTEM_DIRS.has(lowerName)) continue;
      const fullPath = path.join(dirPath, entry.name);
      const isDir = entry.isDirectory();
      scoreCandidate(entry.name, fullPath, isDir, rootBoost, depth);
      if (isDir && depth < maxDepth) {
        subDirsToWalk.push(fullPath);
      }
    }

    for (const sub of subDirsToWalk.slice(0, 25)) {
      if (dirsScanned >= maxVisitedDirs) break;
      walkDir(sub, rootBoost, depth + 1);
    }
  }

  for (const rootSpec of candidateRoots) {
    const dir = typeof rootSpec === 'string' ? rootSpec : rootSpec.dir;
    const boost = typeof rootSpec === 'object' && Number.isFinite(rootSpec.boost) ? rootSpec.boost : 15;
    walkDir(dir, boost, 0);
  }

  matches.sort((a, b) => (b.score - a.score) || (b.mtimeMs - a.mtimeMs));
  return {
    dims,
    matches: matches.slice(0, maxResults)
  };
}

module.exports = {
  UNIVERSAL_EXTENSION_MAP,
  classifyUniversalCategory,
  computeFuzzySimilarity,
  parseUniversalFileQueryDimensions,
  searchPcFilesUniversal
};
