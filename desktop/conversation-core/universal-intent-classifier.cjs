'use strict';

/**
 * PC Voice Agent v5.13.0 — Universal Structured-JSON Intent Classifier
 *
 * Sits right behind deterministic fast paths (`clean-tool-bus.cjs`) and before freeform LLM chat.
 * Uses Ollama's structured JSON schema (`format`, `temperature: 0`, `think: false`, `num_predict: 90`)
 * to classify arbitrary unseen English, Hinglish, Urdu-mixed, slang, or typo-heavy phrasings into
 * 6 canonical desktop/conversation actions — and strictly validates any target ID/title against
 * real observed open tabs/windows (zero hallucinated IDs or file paths).
 */

const { enqueueOllamaRequest } = require('./native-tool-agent.cjs');

const UNIVERSAL_INTENT_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['chat', 'overview', 'list_tabs', 'switch_and_read', 'capture_screenshot', 'switch_only']
    },
    target_id: { type: 'string' },
    target_title: { type: 'string' },
    scope: {
      type: 'string',
      enum: ['auto', 'browser', 'notepad', 'desktop']
    },
    confidence: { type: 'number' }
  },
  required: ['action', 'target_id', 'target_title', 'scope', 'confidence'],
  additionalProperties: false
});

const CLASSIFIER_SYSTEM_PROMPT = [
  'You are a strict JSON intent router for a Windows desktop voice assistant.',
  'Classify the user message (English, Hinglish, Urdu-mixed, or typos) into ONE action:',
  '- "chat": general Q&A, explanations, advice, hypotheticals ("what if..."), negative commands ("do not..."), math, or coding.',
  '- "overview": user asks what is currently open or visible on their PC/screen.',
  '- "list_tabs": user asks to list or count open browser or Notepad tabs.',
  '- "switch_and_read": user wants to open/jump to/check/analyze/review/read details or revenue/status of a specific open tab or Notepad file.',
  '- "capture_screenshot": user wants a screenshot ("ss", "screenshot", "ss le lo") of a specific tab/window or the active focus.',
  '- "switch_only": user only wants to bring a specific open tab/window to the front without reading or taking a screenshot.',
  'Rules:',
  '1. Only pick a target_id that appears verbatim in the [OPEN CANDIDATES] or [ACTIVE FOCUS] list below. Never invent IDs.',
  '2. If the user says "it", "this", "iska", "that tab", use [ACTIVE FOCUS] if present.',
  '3. If uncertain or conversational, return action="chat" with confidence=0.9.'
].join('\n');

function shouldSkipUniversalClassifier(text = '') {
  const s = String(text || '').trim();
  if (!s || s.length > 320) return true;
  // Never run desktop classifier on pure conceptual/how-to/hypothetical/negative/math/coding queries
  if (/^(?:how\s+(?:do\s+i|to|does)|why\s+does|what\s+if|suppose|do\s+not|don'?t|never|explain\s+what|can\s+you\s+explain\s+what)\b/i.test(s)) {
    return true;
  }
  if (/\b(?:calculate|vram|megajoules|btus?|tokens?\/sec|write\s+a\s+(?:python|js|javascript|html)\s+(?:script|program|code))\b/i.test(s)) {
    return true;
  }
  return false;
}

function buildCompactCandidatesBlock({ snapshot = null, activeFocus = null, history = [] } = {}) {
  const candidates = [];
  const validIds = new Set();

  if (snapshot) {
    for (const b of (snapshot.browserTabs || []).slice(0, 14)) {
      if (!b?.id) continue;
      validIds.add(String(b.id).toUpperCase());
      candidates.push(`[${b.id}] (browser) ${String(b.title || '').slice(0, 70)}`);
    }
    for (const n of (snapshot.notepadTabs || []).slice(0, 6)) {
      if (!n?.id) continue;
      validIds.add(String(n.id).toUpperCase());
      candidates.push(`[${n.id}] (notepad) ${String(n.title || '').slice(0, 70)}`);
    }
    for (const w of (snapshot.windows || []).slice(0, 6)) {
      if (!w?.id) continue;
      validIds.add(String(w.id).toUpperCase());
      candidates.push(`[${w.id}] (window) ${String(w.title || '').slice(0, 70)}`);
    }
  }

  if (activeFocus?.id) {
    validIds.add(String(activeFocus.id).toUpperCase());
  }

  const prevAsst = Array.isArray(history)
    ? ([...history].reverse().find(m => m && m.role === 'assistant' && typeof m.text === 'string')?.text || '').slice(0, 180)
    : '';

  const lines = [];
  if (activeFocus?.id || activeFocus?.title) {
    lines.push(`[ACTIVE FOCUS] ${activeFocus.id ? `[${activeFocus.id}] ` : ''}${activeFocus.title || ''} (${activeFocus.scope || 'auto'})`);
  }
  if (candidates.length) {
    lines.push('[OPEN CANDIDATES]');
    lines.push(...candidates);
  }
  if (prevAsst) {
    lines.push(`[LAST ASSISTANT] ${prevAsst.replace(/\s+/g, ' ')}`);
  }
  return { contextText: lines.join('\n'), validIds };
}

function mapClassifiedIntentToBusAction(parsed, { validIds = new Set(), activeFocus = null, rawText = '' } = {}) {
  if (!parsed || typeof parsed !== 'object') return null;
  const action = String(parsed.action || 'chat').trim();
  const confidence = Number(parsed.confidence ?? 0);
  if (action === 'chat' || !Number.isFinite(confidence) || confidence < 0.65) {
    return null;
  }

  if (action === 'overview') {
    return {
      kind: 'cleanIntent',
      cleanIntent: { intent: 'inspect_desktop_overview', scope: 'desktop', filter: '' }
    };
  }

  if (action === 'list_tabs') {
    const scope = parsed.scope === 'notepad' ? 'notepad' : 'browser';
    return {
      kind: 'cleanIntent',
      cleanIntent: {
        intent: scope === 'notepad' ? 'inspect_notepad_state' : 'inspect_browser_tabs',
        scope,
        filter: String(parsed.target_title || '').trim(),
        wantsCount: false
      }
    };
  }

  // Action requires a validated target (never accept an unverified/hallucinated ID)
  const rawId = String(parsed.target_id || '').replace(/[\[\]\s]/g, '').toUpperCase();
  const rawTitle = String(parsed.target_title || '').trim();

  let verifiedId = '';
  if (rawId && validIds.has(rawId)) {
    verifiedId = rawId;
  } else if (rawId && !validIds.has(rawId)) {
    // Reject hallucinated ID!
    return null;
  }

  const finalId = verifiedId || (!rawTitle && activeFocus?.id ? String(activeFocus.id).toUpperCase() : '');
  const finalTitle = rawTitle || (finalId && activeFocus?.id?.toUpperCase() === finalId ? (activeFocus.title || '') : '');

  if (!finalId && !finalTitle) {
    return null;
  }

  const inferredScope = parsed.scope && parsed.scope !== 'auto'
    ? parsed.scope
    : (finalId.startsWith('N') || /\.txt$/i.test(finalTitle) ? 'notepad' : 'browser');

  if (action === 'capture_screenshot') {
    return {
      kind: 'cleanAction',
      cleanAction: {
        intent: 'focus_or_switch_target',
        symbolicId: finalId,
        targetQuery: finalTitle || finalId,
        scope: inferredScope,
        captureScreenshot: true,
        classifiedByUniversalModel: true,
        rawText
      }
    };
  }

  if (action === 'switch_and_read') {
    return {
      kind: 'cleanAction',
      cleanAction: {
        intent: 'inspect_specific_tab_content',
        symbolicId: finalId,
        targetQuery: finalTitle || finalId,
        scope: inferredScope,
        readContent: true,
        detailedReview: true,
        captureScreenshot: false,
        classifiedByUniversalModel: true,
        rawText
      }
    };
  }

  if (action === 'switch_only') {
    return {
      kind: 'cleanAction',
      cleanAction: {
        intent: 'focus_or_switch_target',
        symbolicId: finalId,
        targetQuery: finalTitle || finalId,
        scope: inferredScope,
        captureScreenshot: false,
        classifiedByUniversalModel: true,
        rawText
      }
    };
  }

  return null;
}

async function classifyUniversalDesktopIntent({
  text = '',
  history = [],
  model = 'qwen3.5:9b-q4_K_M',
  fetchImpl = fetch,
  snapshot = null,
  activeFocus = null,
  signal = null,
  timeoutMs = 15000
} = {}) {
  if (shouldSkipUniversalClassifier(text) || typeof fetchImpl !== 'function') return null;

  const { contextText, validIds } = buildCompactCandidatesBlock({ snapshot, activeFocus, history });
  const userMessage = contextText
    ? `${contextText}\n\n[USER MESSAGE]\n${String(text).trim()}`
    : `[USER MESSAGE]\n${String(text).trim()}`;

  const controller = new AbortController();
  const onAbort = () => controller.abort(signal?.reason || new Error('Aborted'));
  if (signal) {
    if (signal.aborted) return null;
    signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(new Error('CLASSIFIER_TIMEOUT')), Math.max(1000, Number(timeoutMs) || 15000));

  try {
    const res = await enqueueOllamaRequest(() => fetchImpl('http://127.0.0.1:11434/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        format: UNIVERSAL_INTENT_SCHEMA,
        keep_alive: '60m',
        options: { temperature: 0, num_ctx: 4096, num_predict: 90 },
        messages: [
          { role: 'system', content: CLASSIFIER_SYSTEM_PROMPT },
          { role: 'user', content: userMessage }
        ]
      })
    }));
    if (!res || !res.ok) return null;
    const data = await res.json();
    const rawContent = String(data?.message?.content || '').trim();
    if (!rawContent) return null;
    const parsed = JSON.parse(rawContent);
    return mapClassifiedIntentToBusAction(parsed, { validIds, activeFocus, rawText: String(text).trim() });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

module.exports = {
  UNIVERSAL_INTENT_SCHEMA,
  shouldSkipUniversalClassifier,
  buildCompactCandidatesBlock,
  mapClassifiedIntentToBusAction,
  classifyUniversalDesktopIntent
};
