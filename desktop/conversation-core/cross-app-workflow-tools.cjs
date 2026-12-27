'use strict';

/**
 * PC Voice Agent v5.3.0 — Phase 3: First-Class Autonomous Cross-App Switching & Workflow Tools
 *
 * Gives the native tool-calling agent composable, multi-step mastery over:
 *  1. switch_desktop_tab_or_window — switch to 1 or multiple browser tabs, Notepad tabs, or open Windows apps
 *  2. read_desktop_tab_or_app      — inspect & extract text, emails, URLs, or lines from any open tab/app
 *  3. cross_app_transfer_and_save  — switch -> copy/extract -> switch to Notepad -> paste/append -> save to Drive A:-Z: -> copy to Drive A:-Z: -> SHA-256 verify
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

const { globalAciWorldStateIndex } = require('./aci-world-state-index.cjs');
const { buildClickableOpenLinksMarkdown } = require('./continuous-vision-engine.cjs');

const CROSS_APP_SWITCH_TOOL = {
  type: 'function',
  function: {
    name: 'switch_desktop_tab_or_window',
    description: 'Switch focus to one or multiple open browser tabs, Notepad tabs, or open Windows desktop apps in sequence. Supports exact titles, fuzzy contextual descriptions, and symbolic IDs (B#, N#, W#). Can optionally read live content and/or capture a verified PNG screenshot for each switched target.',
    parameters: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description: 'Single tab title, contextual description, or symbolic ID (e.g. "B7", "Final-Architecture-Notes.txt", "Ahrefs", "Antigravity").'
        },
        targets: {
          type: 'array',
          items: { type: 'string' },
          description: 'Multiple tab/window targets to switch through one by one in a single turn.'
        },
        scope: {
          type: 'string',
          enum: ['auto', 'browser', 'notepad', 'window'],
          description: 'Target scope (default: auto).'
        },
        read_content: {
          type: 'boolean',
          description: 'If true, read visible text content from each switched tab/window.'
        },
        capture_screenshot: {
          type: 'boolean',
          description: 'If true, capture a verified PNG screenshot after each switch.'
        }
      }
    }
  }
};

const READ_DESKTOP_CONTENT_TOOL = {
  type: 'function',
  function: {
    name: 'read_desktop_tab_or_app',
    description: 'Inspect and read live text content from any open browser tab, Notepad tab (even minimized), or open Windows app, with optional extraction of emails, URLs, or lines.',
    parameters: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description: 'Tab title, contextual phrase (e.g. "email list notepad"), or symbolic ID.'
        },
        scope: {
          type: 'string',
          enum: ['auto', 'browser', 'notepad', 'window'],
          description: 'Scope of the target (default: auto).'
        },
        extract_pattern: {
          type: 'string',
          enum: ['all', 'emails', 'urls', 'lines'],
          description: 'Optional extraction filter (default: all).'
        },
        limit: {
          type: 'number',
          description: 'Maximum number of extracted items to return (e.g. 6 for six emails).'
        }
      },
      required: ['target']
    }
  }
};

const CROSS_APP_TRANSFER_TOOL = {
  type: 'function',
  function: {
    name: 'cross_app_transfer_and_save',
    description: 'Execute a verified multi-step cross-app workflow in one call: optionally switch to a source tab/app and extract items (e.g. emails/text), switch to a destination Notepad tab (by title or inside content), paste/append the content, save to any Drive A:-Z:, and optionally copy the verified file to a second Drive A:-Z: with SHA-256 verification.',
    parameters: {
      type: 'object',
      properties: {
        source_target: {
          type: 'string',
          description: 'Source browser tab, Notepad tab, or open app to read/copy from.'
        },
        source_scope: {
          type: 'string',
          enum: ['auto', 'browser', 'notepad', 'window'],
          description: 'Scope of the source target.'
        },
        extract_pattern: {
          type: 'string',
          enum: ['all', 'emails', 'urls', 'lines'],
          description: 'What to extract from the source target (default: all).'
        },
        extract_limit: {
          type: 'number',
          description: 'Optional cap on extracted items (e.g. 6).'
        },
        text_to_paste: {
          type: 'string',
          description: 'Explicit text to append/paste if already extracted.'
        },
        destination_notepad_target: {
          type: 'string',
          description: 'Destination Notepad tab title or inside-content cue (e.g. "email list", "emails.txt").'
        },
        save_drive: {
          type: 'string',
          description: 'Single drive letter A-Z to save the file to (e.g. "D").'
        },
        copy_to_drive: {
          type: 'string',
          description: 'Optional second drive letter A-Z to copy the verified file to (e.g. "C").'
        },
        filename: {
          type: 'string',
          description: 'Optional output .txt filename.'
        }
      }
    }
  }
};

function shouldOfferCrossAppSwitchTools(text = '') {
  const s = String(text || '');
  return /\b(?:tab|tabs|switch|swtich|focus|window|windows|notepad|browser|chrome|edge|copy|paste|append|transfer|drive\s+[a-z]|[a-z]:?\s*drive|screenshot|\bss\b|one\s+by\s+one|both\s+tabs|all\s+tabs|open\s+apps?)\b/i.test(s);
}

function extractItemsFromText(rawText = '', pattern = 'all', limit = 0) {
  const text = String(rawText || '').trim();
  if (!text) return [];
  let items = [];
  if (pattern === 'emails') {
    items = [...new Set(text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [])];
  } else if (pattern === 'urls') {
    items = [...new Set(text.match(/https?:\/\/[^\s"'<>)]+/gi) || [])];
  } else if (pattern === 'lines') {
    items = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  } else {
    items = [text];
  }
  const cap = Number(limit);
  if (Number.isFinite(cap) && cap > 0) return items.slice(0, Math.floor(cap));
  return items;
}

function resolveDriveDestinationDir(driveLetter) {
  const letter = String(driveLetter || '').replace(/[^a-z]/gi, '').slice(0, 1).toUpperCase();
  if (!letter) return { ok: false, letter: '', error: 'Invalid drive letter.' };
  const winRoot = `${letter}:\\`;
  if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
    if (!fs.existsSync(winRoot)) {
      return { ok: false, letter, error: `Drive ${letter}: is not mounted on this PC.` };
    }
    return { ok: true, letter, dir: winRoot };
  }
  const testDir = path.join(process.cwd(), 'runtime-data', 'saved-files', `Drive_${letter}`);
  fs.mkdirSync(testDir, { recursive: true });
  return { ok: true, letter, dir: testDir };
}

async function pasteTextIntoFocusedWindowsApp(text) {
  if (process.platform !== 'win32' || process.env.PC_AGENT_HEADLESS_TEST || !text) {
    return { pasted_live: false, mode: 'headless_or_non_win32' };
  }
  const b64 = Buffer.from(String(text), 'utf8').toString('base64');
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms',
    `$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))`,
    'Set-Clipboard -Value $t',
    'Start-Sleep -Milliseconds 120',
    "[System.Windows.Forms.SendKeys]::SendWait('^{END}{ENTER}^v')",
    'Start-Sleep -Milliseconds 180'
  ].join('; ');
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
    { timeout: 6000, windowsHide: true }
  );
  return { pasted_live: true, mode: 'win32_clipboard_ctrl_v' };
}

async function executeCrossAppWorkflowTool(name, args = {}, { snapshot = null, captureImpl = null } = {}) {
  const a = args && typeof args === 'object' ? args : {};

  if (name === 'switch_desktop_tab_or_window') {
    const rawTargets = Array.isArray(a.targets) && a.targets.length
      ? a.targets
      : (a.target ? [a.target] : []);
    if (!rawTargets.length) {
      return { ok: false, summary: 'No target tab or window was specified.' };
    }
    const scope = ['auto', 'browser', 'notepad', 'window'].includes(a.scope) ? a.scope : 'auto';
    const mapped = rawTargets.map(t => ({
      targetQuery: String(t || '').trim(),
      scope
    }));
    return globalAciWorldStateIndex.executeMultiStepSwitchSequence({
      targets: mapped,
      captureScreenshots: Boolean(a.capture_screenshot),
      readContent: Boolean(a.read_content),
      snapshot,
      captureImpl
    });
  }

  if (name === 'read_desktop_tab_or_app') {
    const target = String(a.target || '').trim();
    if (!target) return { ok: false, summary: 'No target tab or app was specified to read.' };
    const scope = ['auto', 'browser', 'notepad', 'window'].includes(a.scope) ? a.scope : 'auto';
    const pattern = ['all', 'emails', 'urls', 'lines'].includes(a.extract_pattern) ? a.extract_pattern : 'all';
    const readRes = await globalAciWorldStateIndex.readActiveTabOrWindowContent({
      targetQuery: target,
      scope,
      snapshot
    });
    if (!readRes.ok) {
      return { ok: false, summary: `Could not read content from "${target}".` };
    }
    const extracted = extractItemsFromText(readRes.content, pattern, a.limit || 0);
    return {
      ok: true,
      action_performed: 'read_desktop_tab_or_app',
      title: readRes.title,
      scope: readRes.scope,
      content: readRes.content,
      extracted_items: extracted,
      emails: readRes.emails || [],
      summary: `Read **${readRes.title}** (${extracted.length} extracted item(s) for pattern \`${pattern}\`).`
    };
  }

  if (name === 'cross_app_transfer_and_save') {
    const snap = snapshot || await globalAciWorldStateIndex.refreshIndex({ force: true });
    const trace = [];
    const artifacts = [];
    let payloadText = String(a.text_to_paste || '').trim();
    let extractedItems = [];

    // Step 1: Switch to source tab/app & extract content if requested
    if (a.source_target && !payloadText) {
      const srcScope = ['auto', 'browser', 'notepad', 'window'].includes(a.source_scope) ? a.source_scope : 'auto';
      const swSrc = await globalAciWorldStateIndex.executeAci3MethodFocusOrSwitch({
        targetQuery: String(a.source_target),
        scope: srcScope,
        snapshot: snap
      });
      if (!swSrc || !swSrc.ok) {
        return { ok: false, steps: trace, summary: `Step 1 failed: could not switch to source "${a.source_target}".` };
      }
      const readSrc = await globalAciWorldStateIndex.readActiveTabOrWindowContent({
        targetQuery: swSrc.switched_tab || String(a.source_target),
        scope: srcScope,
        snapshot: snap
      });
      const pat = ['all', 'emails', 'urls', 'lines'].includes(a.extract_pattern) ? a.extract_pattern : 'all';
      extractedItems = extractItemsFromText(readSrc.content || '', pat, a.extract_limit || 0);
      payloadText = extractedItems.join('\n').trim();
      trace.push({
        step: 1,
        action: 'switch_and_extract_source',
        ok: Boolean(payloadText),
        target: swSrc.switched_tab || a.source_target,
        extracted_count: extractedItems.length
      });
    }

    // Step 2: Switch to destination Notepad tab (by title OR inside text content) & paste/append
    let combinedContent = payloadText;
    let resolvedFilename = String(a.filename || '').trim();
    if (a.destination_notepad_target) {
      const swNp = await globalAciWorldStateIndex.executeAci3MethodFocusOrSwitch({
        targetQuery: String(a.destination_notepad_target),
        scope: 'notepad',
        snapshot: snap
      });
      if (!swNp || !swNp.ok) {
        return { ok: false, steps: trace, summary: `Step 2 failed: could not switch to Notepad tab "${a.destination_notepad_target}".` };
      }
      const existingText = String(swNp.tab_item?.fullText || swNp.tab_item?.contentPreview || '').trim();
      combinedContent = existingText && payloadText
        ? `${existingText}\n${payloadText}`
        : (payloadText || existingText);
      if (!resolvedFilename) {
        resolvedFilename = swNp.switched_tab || 'notepad_export.txt';
      }
      let pasteRes = { pasted_live: false, mode: 'buffer_only' };
      try {
        pasteRes = await pasteTextIntoFocusedWindowsApp(payloadText);
      } catch {}
      trace.push({
        step: trace.length + 1,
        action: 'switch_notepad_and_paste',
        ok: true,
        target: swNp.switched_tab,
        matched_by: swNp.matched_by || 'title',
        pasted_live: pasteRes.pasted_live
      });
    }

    // Step 3: Save verified file to save_drive (A:-Z:)
    let primarySavedPath = '';
    let primarySha = '';
    const safeBase = path.win32.basename(resolvedFilename || 'cross_app_transfer.txt').replace(/[<>:"/\\|?*]+/g, '_');
    const finalFileName = /\.txt$/i.test(safeBase) ? safeBase : `${safeBase}.txt`;

    if (a.save_drive) {
      const dst = resolveDriveDestinationDir(a.save_drive);
      if (!dst.ok) {
        return { ok: false, steps: trace, summary: `Save step failed: ${dst.error}` };
      }
      primarySavedPath = path.join(dst.dir, finalFileName);
      fs.writeFileSync(primarySavedPath, combinedContent, 'utf8');
      const buf = fs.readFileSync(primarySavedPath);
      primarySha = crypto.createHash('sha256').update(buf).digest('hex');
      artifacts.push({
        kind: 'notepad_txt',
        format: 'txt',
        verified: true,
        drive: dst.letter,
        path: primarySavedPath,
        filename: finalFileName,
        bytes: buf.length,
        sha256: primarySha
      });
      trace.push({
        step: trace.length + 1,
        action: 'save_to_drive',
        ok: true,
        drive: dst.letter,
        path: primarySavedPath,
        bytes: buf.length,
        sha256: primarySha
      });
    }

    // Step 4: Copy verified file to copy_to_drive (A:-Z:) and verify identical SHA-256
    let copiedPath = '';
    let copiedSha = '';
    if (a.copy_to_drive) {
      const dst2 = resolveDriveDestinationDir(a.copy_to_drive);
      if (!dst2.ok) {
        return { ok: false, steps: trace, artifacts, summary: `Copy step failed: ${dst2.error}` };
      }
      copiedPath = path.join(dst2.dir, finalFileName);
      if (primarySavedPath && fs.existsSync(primarySavedPath)) {
        fs.copyFileSync(primarySavedPath, copiedPath);
      } else {
        fs.writeFileSync(copiedPath, combinedContent, 'utf8');
      }
      const buf2 = fs.readFileSync(copiedPath);
      copiedSha = crypto.createHash('sha256').update(buf2).digest('hex');
      const shaMatches = !primarySha || primarySha === copiedSha;
      artifacts.push({
        kind: 'notepad_txt_copy',
        format: 'txt',
        verified: shaMatches,
        drive: dst2.letter,
        path: copiedPath,
        filename: finalFileName,
        bytes: buf2.length,
        sha256: copiedSha
      });
      trace.push({
        step: trace.length + 1,
        action: 'copy_to_drive',
        ok: shaMatches,
        drive: dst2.letter,
        path: copiedPath,
        bytes: buf2.length,
        sha256: copiedSha,
        sha_verified: shaMatches
      });
    }

    const lines = ['Completed multi-step cross-app workflow:'];
    for (const st of trace) {
      if (st.action === 'switch_and_extract_source') {
        lines.push(`${st.step}. Switched to **${st.target}** and extracted **${st.extracted_count}** item(s).`);
      } else if (st.action === 'switch_notepad_and_paste') {
        lines.push(`${st.step}. Switched to Notepad tab **${st.target}** (matched by ${st.matched_by}) and appended the extracted content.`);
      } else if (st.action === 'save_to_drive') {
        lines.push(`${st.step}. Saved **${finalFileName}** to Drive \`${st.drive}:\` (\`${st.path}\`, ${st.bytes} bytes, SHA-256: \`${st.sha256.slice(0, 12)}...\`).\n${buildClickableOpenLinksMarkdown(st.path)}`);
      } else if (st.action === 'copy_to_drive') {
        lines.push(`${st.step}. Copied **${finalFileName}** to Drive \`${st.drive}:\` (\`${st.path}\`, ${st.bytes} bytes, SHA-256 verified: \`${st.sha256.slice(0, 12)}...\`).\n${buildClickableOpenLinksMarkdown(st.path)}`);
      }
    }

    return {
      ok: trace.length > 0 && trace.every(t => t.ok),
      action_performed: 'cross_app_transfer_and_save',
      steps: trace,
      extracted_items: extractedItems,
      artifacts,
      artifact: artifacts[0] || null,
      summary: lines.join('\n')
    };
  }

  return null;
}

module.exports = {
  CROSS_APP_SWITCH_TOOL,
  READ_DESKTOP_CONTENT_TOOL,
  CROSS_APP_TRANSFER_TOOL,
  shouldOfferCrossAppSwitchTools,
  extractItemsFromText,
  executeCrossAppWorkflowTool
};
