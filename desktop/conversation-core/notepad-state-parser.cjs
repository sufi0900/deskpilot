'use strict';

/**
 * PC Voice Agent v5.1 — Exact Windows 11 Notepad Binary State Parser
 *
 * Parses BOTH official Windows 11 Notepad state directories under:
 *   %LOCALAPPDATA%\Packages\Microsoft.WindowsNotepad_8wekyb3d8bbwe\LocalState\
 *     1. WindowState\*.bin  -> Exact NumberTabs (uLEB128), ordered 16-byte GUID list, and 0-based ActiveTab index
 *                              (works even when the WinUI 3 Notepad window is MINIMIZED!)
 *     2. TabState\<GUID>.bin -> Exact uLEB128 structural binary parser for Saved & Unsaved tabs + UnsavedChunk replay
 *                              (eliminates heuristic UTF-16LE header noise like "ăāĀ"!)
 *
 * Format references:
 * - ogmini/Notepad-State-Library (https://github.com/ogmini/Notepad-State-Library)
 * - u0041 Exploring Windows Artifacts: Notepad Files (https://u0041.co/posts/articals/exploring-windows-artifacts-notepad-files/)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * Decodes an Unsigned LEB128 (uLEB128) integer from a Buffer starting at `offset`.
 * Returns `{ value, nextOffset }`.
 */
function readUleb128(buf, offset) {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length && shift <= 56) {
    const byte = buf[pos++];
    result += (byte & 0x7f) * Math.pow(2, shift);
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: pos };
    }
    shift += 7;
  }
  return { value: 0, nextOffset: pos };
}

/**
 * Encodes a non-negative integer as Unsigned LEB128 (uLEB128) bytes.
 */
function encodeUleb128(num) {
  const bytes = [];
  let n = Math.max(0, Math.floor(Number(num) || 0));
  do {
    let b = n & 0x7f;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    bytes.push(b);
  } while (n > 0);
  return Buffer.from(bytes);
}

/**
 * Formats a 16-byte Windows mixed-endian GUID Buffer into standard lowercase `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`.
 */
function formatWindowsGuid(buf, offset = 0) {
  if (!Buffer.isBuffer(buf) || offset + 16 > buf.length) return '';
  const hex = (start, end, rev = false) => {
    const slice = Array.from(buf.subarray(offset + start, offset + end));
    if (rev) slice.reverse();
    return slice.map(b => b.toString(16).padStart(2, '0')).join('');
  };
  return `${hex(0, 4, true)}-${hex(4, 6, true)}-${hex(6, 8, true)}-${hex(8, 10, false)}-${hex(10, 16, false)}`;
}

/**
 * Encodes a standard UUID string into a 16-byte Windows mixed-endian GUID Buffer.
 */
function encodeWindowsGuid(guidStr) {
  const clean = String(guidStr || '').replace(/[^a-fA-F0-9]/g, '');
  if (clean.length !== 32) return Buffer.alloc(16);
  const raw = Buffer.from(clean, 'hex');
  const out = Buffer.alloc(16);
  out[0] = raw[3]; out[1] = raw[2]; out[2] = raw[1]; out[3] = raw[0];
  out[4] = raw[5]; out[5] = raw[4];
  out[6] = raw[7]; out[7] = raw[6];
  raw.copy(out, 8, 8, 16);
  return out;
}

/**
 * Checks whether a decoded string is genuine human/code text (rejecting binary header garbage like "ăāĀ").
 */
function isCleanReadableText(str = '') {
  const s = String(str || '').trim();
  if (!s) return false;
  // Reject strings composed predominantly of Latin Extended-A/B header artifacts (U+0100..U+024F)
  let asciiOrStandard = 0;
  let latinExtArtifacts = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 9 || c === 10 || c === 13 || (c >= 0x20 && c <= 0x7e) || (c >= 0x0600 && c <= 0x06ff) || (c >= 0x0900 && c <= 0x097f)) {
      asciiOrStandard++;
    } else if (c >= 0x0100 && c <= 0x024f) {
      latinExtArtifacts++;
    }
  }
  if (latinExtArtifacts > 0 && asciiOrStandard === 0) return false;
  if (s.length <= 6 && latinExtArtifacts >= Math.ceil(s.length * 0.5)) return false;
  return asciiOrStandard > 0;
}

/**
 * Builds a spec-accurate Windows 11 Notepad `WindowState\*.bin` binary buffer for testing.
 */
function buildWindowStateBuffer({ tabGuids = [], activeTabIndex = 0 } = {}) {
  const magic = Buffer.from([0x4e, 0x50, 0x00, 0x00]); // NP + seq + flag
  const countBuf = encodeUleb128(tabGuids.length);
  const guidBufs = tabGuids.map(g => encodeWindowsGuid(g));
  const activeBuf = encodeUleb128(activeTabIndex);
  const tail = Buffer.from([0x00, 0x00, 0x00, 0x00]);
  return Buffer.concat([magic, countBuf, ...guidBufs, activeBuf, tail]);
}

/**
 * Parses a Windows 11 Notepad `WindowState\*.bin` buffer to extract exact tab count, ordered tab GUIDs, and active tab index.
 */
function parseWindowStateBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) {
    return { tabCount: 0, tabGuids: [], activeTabIndex: 0 };
  }
  // Verify 'NP' signature
  if (buf[0] !== 0x4e || buf[1] !== 0x50) {
    return { tabCount: 0, tabGuids: [], activeTabIndex: 0 };
  }
  let pos = 2;
  // Skip sequence/unknown header bytes until NumberTabs uLEB128 (standard layout: offset 3 or 4)
  // Try offset 4 first (NP + 0x00 + 0x00), then offset 3 (NP + 0x00)
  for (const startPos of [4, 3]) {
    pos = startPos;
    const { value: numTabs, nextOffset } = readUleb128(buf, pos);
    if (numTabs >= 1 && numTabs <= 256 && nextOffset + numTabs * 16 <= buf.length) {
      const guids = [];
      let gPos = nextOffset;
      for (let i = 0; i < numTabs; i++) {
        guids.push(formatWindowsGuid(buf, gPos));
        gPos += 16;
      }
      const { value: activeIdx } = gPos < buf.length ? readUleb128(buf, gPos) : { value: 0 };
      return {
        tabCount: numTabs,
        tabGuids: guids,
        activeTabIndex: activeIdx < numTabs ? activeIdx : 0
      };
    }
  }
  return { tabCount: 0, tabGuids: [], activeTabIndex: 0 };
}

/**
 * Builds a spec-accurate Windows 11 Notepad `TabState\<GUID>.bin` binary buffer using exact `uLEB128` lengths.
 */
function buildSpecTabStateBuffer({ savedPath = '', text = '', unsavedChunks = [] } = {}) {
  const parts = [];
  parts.push(Buffer.from([0x4e, 0x50, 0x00])); // 'NP' + 0x00
  const isSaved = Boolean(savedPath);
  parts.push(Buffer.from([isSaved ? 0x01 : 0x00])); // file_saved_to_path

  if (isSaved) {
    parts.push(encodeUleb128(savedPath.length));
    parts.push(Buffer.from(savedPath, 'utf16le'));
    parts.push(encodeUleb128(Buffer.byteLength(text, 'utf8'))); // file_size
    parts.push(Buffer.from([0x05, 0x01])); // UTF-8 + CRLF
    parts.push(encodeUleb128(133700000000000000)); // FILETIME
    parts.push(Buffer.alloc(32, 0xab)); // SHA-256 placeholder
    parts.push(Buffer.from([0x00, 0x01])); // delimiter
  } else {
    parts.push(Buffer.from([0x01])); // unsaved marker
  }

  parts.push(encodeUleb128(0)); // selection_start
  parts.push(encodeUleb128(0)); // selection_end
  parts.push(Buffer.from([0x01, 0x00, 0x00, 0x00])); // ConfigBlock (WordWrap, RTL, ShowUnicode, Unknown)
  parts.push(encodeUleb128(text.length)); // content_length in UTF-16 code units
  parts.push(Buffer.from(text, 'utf16le'));
  parts.push(Buffer.from([unsavedChunks.length > 0 ? 0x01 : 0x00])); // contain_unsaved_data
  parts.push(Buffer.alloc(4, 0x00)); // CRC32

  for (const ch of unsavedChunks) {
    const addText = String(ch.addText || '');
    parts.push(encodeUleb128(ch.cursorPos || 0));
    parts.push(encodeUleb128(ch.delCount || 0));
    parts.push(encodeUleb128(addText.length));
    if (addText.length > 0) parts.push(Buffer.from(addText, 'utf16le'));
    parts.push(Buffer.alloc(4, 0x00)); // chunk CRC32
  }
  return Buffer.concat(parts);
}

/**
 * Applies sequential `UnsavedChunk` edit operations (cursorPos, delCount, addText) to reconstruct live unsaved text.
 */
function applyUnsavedChunks(baseText, buf, startPos) {
  let text = String(baseText || '');
  let pos = startPos;
  let safety = 0;
  while (pos + 7 < buf.length && safety < 500) {
    safety++;
    const c1 = readUleb128(buf, pos);
    const c2 = readUleb128(buf, c1.nextOffset);
    const c3 = readUleb128(buf, c2.nextOffset);
    const cursorPos = c1.value;
    const delCount = c2.value;
    const addCount = c3.value;
    const byteLen = addCount * 2;
    if (cursorPos > text.length + 64 || delCount > text.length + 64 || addCount > 65536 || c3.nextOffset + byteLen + 4 > buf.length) {
      break;
    }
    const added = addCount > 0 ? buf.subarray(c3.nextOffset, c3.nextOffset + byteLen).toString('utf16le') : '';
    if (added && !isCleanReadableText(added)) break;
    const clampedPos = Math.min(text.length, Math.max(0, cursorPos));
    text = text.slice(0, clampedPos) + added + text.slice(clampedPos + delCount);
    pos = c3.nextOffset + byteLen + 4; // skip chunk CRC32
  }
  return text;
}

/**
 * Structurally parses a Windows 11 Notepad `TabState\<GUID>.bin` buffer using exact `uLEB128` field boundaries.
 * Zero heuristic header-byte artifacts ("ăāĀ" is structurally impossible).
 */
function parseTabStateBufferStrict(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 10) {
    return { ok: false, savedPath: '', text: '', firstLine: '', keywords: [] };
  }

  let savedPath = '';
  let content = '';
  let parsedStructurally = false;

  // 1. Primary Structural uLEB128 Parser (matches Windows 11 Notepad NP format)
  if (buf[0] === 0x4e && buf[1] === 0x50 && buf[2] === 0x00) {
    try {
      const savedFlag = buf[3];
      let pos = 4;

      if (savedFlag === 0x01) {
        const pLen = readUleb128(buf, pos);
        pos = pLen.nextOffset;
        if (pLen.value > 0 && pLen.value < 1024 && pos + pLen.value * 2 <= buf.length) {
          const candPath = buf.subarray(pos, pos + pLen.value * 2).toString('utf16le');
          if (/^[A-Za-z]:\\/.test(candPath)) {
            savedPath = candPath;
            pos += pLen.value * 2;
            const fSize = readUleb128(buf, pos);
            pos = fSize.nextOffset;
            pos += 2; // encoding + cr_type
            const ts = readUleb128(buf, pos);
            pos = ts.nextOffset;
            pos += 32; // SHA-256
            if (pos + 2 <= buf.length && buf[pos] === 0x00 && buf[pos + 1] === 0x01) pos += 2;
          }
        }
      } else if (savedFlag === 0x00) {
        if (pos < buf.length && buf[pos] === 0x01) pos += 1;
      }

      // Parse selectionStart, selectionEnd, ConfigBlock (4 bytes), contentLength (uLEB128), UTF-16LE content
      const selStart = readUleb128(buf, pos);
      const selEnd = readUleb128(buf, selStart.nextOffset);
      let cfgPos = selEnd.nextOffset;
      if (cfgPos + 4 <= buf.length) {
        cfgPos += 4; // ConfigBlock
        const cLen = readUleb128(buf, cfgPos);
        const textStart = cLen.nextOffset;
        const textBytes = cLen.value * 2;
        if (cLen.value >= 0 && textStart + textBytes <= buf.length) {
          let baseText = cLen.value > 0 ? buf.subarray(textStart, textStart + textBytes).toString('utf16le') : '';
          let afterText = textStart + textBytes;
          if (afterText + 5 <= buf.length) {
            const hasUnsaved = buf[afterText] === 0x01;
            afterText += 5; // 1 byte unsaved flag + 4 byte CRC32
            if (hasUnsaved && afterText < buf.length) {
              baseText = applyUnsavedChunks(baseText, buf, afterText);
            }
          }
          if ((baseText && isCleanReadableText(baseText)) || (savedPath && !baseText)) {
            content = baseText;
            parsedStructurally = true;
          }
        }
      }
    } catch {}
  }

  // 2. Fallback clean ASCII/UTF-16LE scanner ONLY if structural header differed (strictly rejecting Latin-Extended header noise like "ăāĀ")
  if (!parsedStructurally) {
    const cleanRuns = [];
    for (const align of [0, 1]) {
      let chars = [];
      for (let i = align; i < Math.min(buf.length - 1, 128 * 1024); i += 2) {
        const code = buf.readUInt16LE(i);
        const isSafe = code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code <= 0x7e) || (code >= 0x0600 && code <= 0x06ff);
        if (isSafe) {
          chars.push(String.fromCharCode(code));
        } else {
          if (chars.length >= 3) {
            const run = chars.join('').trim();
            if (run.length >= 3 && isCleanReadableText(run)) cleanRuns.push(run);
          }
          chars = [];
        }
      }
      if (chars.length >= 3) {
        const run = chars.join('').trim();
        if (run.length >= 3 && isCleanReadableText(run)) cleanRuns.push(run);
      }
    }
    for (const r of cleanRuns) {
      const m = /^([A-Za-z]:\\[^\r\n*?"<>|]+\.[A-Za-z0-9]{1,8})$/.exec(r);
      if (!savedPath && m) savedPath = m[1];
    }
    const textRuns = cleanRuns.filter(r => r !== savedPath && !/^[A-Za-z]:\\/.test(r) && r !== 'NP');
    textRuns.sort((a, b) => b.length - a.length);
    content = textRuns[0] || '';
  }

  const cleanText = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const lines = cleanText.split('\n').map(l => l.trim()).filter(Boolean);
  const firstLine = (lines[0] || (savedPath ? path.win32.basename(savedPath) : 'Untitled')).slice(0, 90);

  const stopWords = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'are', 'was', 'were', 'have', 'has', 'not', 'but', 'can', 'will', 'all', 'any']);
  const freq = new Map();
  for (const tok of cleanText.toLowerCase().replace(/[^a-z0-9_.-]+/g, ' ').split(/\s+/)) {
    if (tok.length >= 3 && !stopWords.has(tok) && !/^\d+$/.test(tok)) {
      freq.set(tok, (freq.get(tok) || 0) + 1);
    }
  }
  const keywords = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(e => e[0]);

  return {
    ok: Boolean(cleanText || savedPath),
    savedPath,
    text: cleanText,
    firstLine,
    keywords
  };
}

/**
 * Reads ALL open Windows 11 Notepad windows & tabs by joining `WindowState\*.bin` (exact tab count, order, active tab)
 * with `TabState\<GUID>.bin` (saved path + clean inside text). Works identically whether Notepad is Active, Maximized, or Minimized.
 */
function readWindows11NotepadCompleteState({ customLocalStateDir = '', customTabStateDir = '' } = {}) {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const defaultLocalState = path.join(
    localAppData,
    'Packages',
    'Microsoft.WindowsNotepad_8wekyb3d8bbwe',
    'LocalState'
  );
  const localStateDir = customLocalStateDir || process.env.PCVA_NOTEPAD_LOCALSTATE_DIR || defaultLocalState;
  const tabStateDir = customTabStateDir || process.env.PCVA_NOTEPAD_TABSTATE_DIR || path.join(localStateDir, 'TabState');
  const windowStateDir = path.join(localStateDir, 'WindowState');

  // 1. Parse WindowState\*.bin to get authoritative window-to-tab GUID ordering & active tab index
  const windowStates = [];
  if (fs.existsSync(windowStateDir)) {
    try {
      const wsFiles = fs.readdirSync(windowStateDir)
        .filter(fn => /\.bin$/i.test(fn) && !/\.[01]\.bin$/i.test(fn))
        .map(fn => {
          const fullPath = path.join(windowStateDir, fn);
          let mtimeMs = 0;
          try { mtimeMs = fs.statSync(fullPath).mtimeMs; } catch {}
          return { fn, fullPath, mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      for (const wf of wsFiles) {
        try {
          const parsedWs = parseWindowStateBuffer(fs.readFileSync(wf.fullPath));
          if (parsedWs.tabCount > 0) {
            windowStates.push({ file: wf.fn, ...parsedWs });
          }
        } catch {}
      }
    } catch {}
  }

  // 2. Parse all TabState\*.bin files keyed by GUID
  const tabByGuid = new Map();
  const orderedFallbackTabs = [];
  if (fs.existsSync(tabStateDir)) {
    try {
      const tsFiles = fs.readdirSync(tabStateDir, { withFileTypes: true })
        .filter(e => e.isFile() && /\.bin$/i.test(e.name) && !/\.[01]\.bin$/i.test(e.name))
        .map(e => {
          const fullPath = path.join(tabStateDir, e.name);
          let mtimeMs = 0;
          let size = 0;
          try {
            const st = fs.statSync(fullPath);
            mtimeMs = st.mtimeMs;
            size = st.size;
          } catch {}
          return { name: e.name, guid: e.name.replace(/\.bin$/i, '').toLowerCase(), fullPath, mtimeMs, size };
        })
        .filter(f => f.size > 4)
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      for (let i = 0; i < tsFiles.length; i++) {
        const f = tsFiles[i];
        try {
          const parsed = parseTabStateBufferStrict(fs.readFileSync(f.fullPath));
          if (!parsed.ok) continue;
          const title = parsed.savedPath
            ? path.win32.basename(parsed.savedPath)
            : (parsed.firstLine || `Untitled Tab #${i + 1}`);
          const preview = parsed.text.length > 260 ? `${parsed.text.slice(0, 257)}...` : parsed.text;
          const entry = {
            guid: f.guid,
            tabStateFile: f.name,
            title,
            savedPath: parsed.savedPath || '',
            isSaved: Boolean(parsed.savedPath),
            firstLine: parsed.firstLine,
            contentPreview: preview,
            fullText: parsed.text,
            charCount: parsed.text.length,
            lineCount: parsed.text ? parsed.text.split('\n').length : 0,
            keywords: parsed.keywords,
            mtimeMs: f.mtimeMs
          };
          tabByGuid.set(f.guid, entry);
          orderedFallbackTabs.push(entry);
        } catch {}
      }
    } catch {}
  }

  // 3. Join WindowState ordering with TabState contents
  const tabs = [];
  const seenGuids = new Set();
  if (windowStates.length > 0) {
    for (let wIdx = 0; wIdx < windowStates.length; wIdx++) {
      const ws = windowStates[wIdx];
      for (let tIdx = 0; tIdx < ws.tabGuids.length; tIdx++) {
        const guid = ws.tabGuids[tIdx].toLowerCase();
        seenGuids.add(guid);
        const ts = tabByGuid.get(guid);
        tabs.push({
          ...(ts || {
            guid,
            tabStateFile: `${guid}.bin`,
            title: `Untitled Tab #${tIdx + 1}`,
            savedPath: '',
            isSaved: false,
            firstLine: `Untitled Tab #${tIdx + 1}`,
            contentPreview: '',
            fullText: '',
            charCount: 0,
            lineCount: 0,
            keywords: []
          }),
          windowIndex: wIdx + 1,
          tabIndex: tIdx + 1,
          isActiveTab: tIdx === ws.activeTabIndex,
          source: ts ? 'windowstate_plus_tabstate_uleb128' : 'windowstate_guid_only'
        });
      }
    }
  }

  // Append any TabState tabs not listed in WindowState (e.g. direct TabState-only test dir)
  for (const ts of orderedFallbackTabs) {
    if (seenGuids.has(ts.guid)) continue;
    tabs.push({
      ...ts,
      windowIndex: 1,
      tabIndex: tabs.length + 1,
      isActiveTab: tabs.length === 0,
      source: 'tabstate_uleb128'
    });
  }

  return {
    windowCount: windowStates.length || (tabs.length > 0 ? 1 : 0),
    tabCount: tabs.length,
    windowStates,
    tabs
  };
}

module.exports = {
  readUleb128,
  encodeUleb128,
  formatWindowsGuid,
  encodeWindowsGuid,
  isCleanReadableText,
  buildWindowStateBuffer,
  parseWindowStateBuffer,
  buildSpecTabStateBuffer,
  parseTabStateBufferStrict,
  readWindows11NotepadCompleteState
};
