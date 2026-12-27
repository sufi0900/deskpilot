'use strict';

/**
 * PC Voice Agent v5.1.1 — Clean Two-Conversation Architecture (Phase 1: Unified Desktop Action Router + Playwright Isolation)
 *
 * Layer 1: Conversation A (User <-> Intent & Action Resolver + Typed Turn Artifact Cache)
 * Layer 2: Conversation B (Brain <-> Pure-JSON Tool Bus & 3-Method Real-Desktop Action Executor — NEVER opens Playwright about:blank for personal tabs!)
 * Layer 3: Response Synthesizer (Formats clean, strictly-scoped human Markdown answers tailored to the exact question)
 */

const {
  globalAciWorldStateIndex,
  inferBrandFromTitleOrUrl
} = require('./aci-world-state-index.cjs');
const { readWindows11NotepadCompleteState } = require('./notepad-state-parser.cjs');
const { globalContinuousVisionDaemon } = require('./continuous-vision-engine.cjs');

/**
 * Shared typo & casual-phrasing normalizer for Layer 1 intent & action understanding.
 */
function normalizeCleanUserText(rawText = '') {
  rawText = String(rawText || '').replace(/\bcna\b/gi, 'can').replace(/\b(?:wht|waht)\b/gi, 'what').replace(/\b(?:anlyze|analize|anlayze|anlyse)\b/gi, 'analyze').replace(/\b(?:currernlt|curently|currenly|currnetly)\b/gi, 'currently').replace(/\bteh\b/gi, 'the');
  return String(rawText || '')
    .trim()
    .replace(/\\+$/g, '')
    .replace(/\b(?:swtich|swich|swicth|siwtch)\b/gi, 'switch')
    .replace(/\b(?:mnay|mny|manay)\b/gi, 'many')
    .replace(/\bnotpad\b/gi, 'notepad')
    .replace(/\bchagpt\b/gi, 'chatgpt')
    .replace(/\bahref\b/gi, 'ahrefs')
    .replace(/\bopens\b/gi, 'opened')
    .replace(/\b(?:screanshot|screnshot|screenshoot)\b/gi, 'screenshot')
    .replace(/\b(?:adn|nad)\b/gi, 'and')
    .replace(/\b(?:tbas|tabss)\b/gi, 'tabs')
    .replace(/\bbrowsers\b/gi, 'browser')
    .replace(/\bnotepads\b/gi, 'notepad')
    .replace(/\b(?:windwos|widnows)\b/gi, 'windows')
    .replace(/\s+/g, ' ');
}

/**
 * Typed Turn Artifact Cache (inspired by InterGenJLU/jarvis 2026 Interaction Artifact Cache).
 */
class TurnArtifactCache {
  constructor() {
    this.byChat = new Map();
  }

  record(chatId = 'default', { toolName = '', scope = '', filter = '', data = null, userText = '', actionObj = null } = {}) {
    const key = String(chatId || 'default');
    const prev = this.byChat.get(key) || { history: [], latestSnapshot: null };
    const entry = {
      at: Date.now(),
      toolName,
      scope,
      filter,
      userText,
      data,
      actionObj
    };
    prev.history.push(entry);
    if (prev.history.length > 12) prev.history.shift();
    if (data && (data.windows || data.browserTabs || data.notepadTabs)) {
      prev.latestSnapshot = data;
    }
    this.byChat.set(key, prev);
    return entry;
  }

  getLast(chatId = 'default') {
    const rec = this.byChat.get(String(chatId || 'default'));
    return rec && rec.history.length ? rec.history[rec.history.length - 1] : null;
  }

  getHistory(chatId = 'default') {
    const rec = this.byChat.get(String(chatId || 'default'));
    return rec ? rec.history : [];
  }

  setPendingDisambiguation(chatId = 'default', pending = null) {
    const key = String(chatId || 'default');
    const prev = this.byChat.get(key) || { history: [], latestSnapshot: null };
    prev.pendingDisambiguation = pending;
    this.byChat.set(key, prev);
  }

  getPendingDisambiguation(chatId = 'default') {
    const rec = this.byChat.get(String(chatId || 'default'));
    return rec?.pendingDisambiguation || null;
  }

  setActiveFocus(chatId = 'default', focus = null) {
    const key = String(chatId || 'default');
    const prev = this.byChat.get(key) || { history: [], latestSnapshot: null };
    prev.activeFocus = focus ? { ...focus, updatedAt: Date.now() } : null;
    this.byChat.set(key, prev);
  }

  getActiveFocus(chatId = 'default') {
    const rec = this.byChat.get(String(chatId || 'default'));
    return rec?.activeFocus || null;
  }

  clear(chatId = 'default') {
    this.byChat.delete(String(chatId || 'default'));
  }
}

const globalTurnArtifactCache = new TurnArtifactCache();

/**
 * Phase 3 (v5.4.0): Classify live page/app state and produce a warm, human-first narration
 * to display at the top of every screenshot reply (instead of raw developer byte/bounding-box dumps).
 */
function classifyAndNarratePageState({ title = '', scope = 'browser', content = '', tabItem = null, detailedReview = false, savedPath = '', url = '' } = {}) {
  const cleanTitle = String(title || tabItem?.title || 'the requested tab').trim();
  const raw = String(content || tabItem?.fullText || tabItem?.contentPreview || '').trim();
  const low = raw.toLowerCase();

  // 1. Network / DNS / Server Error Page
  const errCodeMatch = /\b(ERR_[A-Z0-9_]+|DNS_PROBE_[A-Z0-9_]+|502\s+Bad\s+Gateway|503\s+Service\s+Unavailable|404\s+Not\s+Found)\b/i.exec(raw);
  const isSiteUnreachable = /this\s+site\s+can['’]?t\s+be\s+reached|no\s+internet|aw,\s*snap!|server\s+ip\s+address\s+could\s+not\s+be\s+found|unable\s+to\s+connect/i.test(raw);
  if (errCodeMatch || isSiteUnreachable) {
    const code = errCodeMatch ? errCodeMatch[1] : 'page load error';
    return {
      state: 'error',
      errorCode: code,
      narration: `I switched to **${cleanTitle}**, but the page failed to load (**${code}** — *This site can't be reached*). Here's the screenshot so you can see what's showing — reply **retry** once your connection is back and I'll re-capture it.`
    };
  }

  // 2. Security / Verification / Still Loading State
  if (/checking\s+if\s+the\s+site\s+connection\s+is\s+secure|just\s+a\s+moment|verify\s+you\s+are\s+human/i.test(raw)) {
    return {
      state: 'verification_or_loading',
      errorCode: '',
      narration: `I switched to **${cleanTitle}**, and the site is currently on a loading or security check screen. Here's what's visible right now — reply **retry** once it finishes loading.`
    };
  }
  if (scope === 'browser' && (!raw || /^(?:loading|untitled|new\s+tab)[.\s]*$/i.test(low))) {
    return {
      state: 'loading',
      errorCode: '',
      narration: `I switched to **${cleanTitle}** and captured the screenshot below. If the tab was asleep and still finishing its reload, reply **retry** in a couple of seconds for a fresh capture.`
    };
  }

  // 3. Loaded Page / Notepad / Open App — produce rich structured review when user asks for review/details, or concise summary for screenshots
  if (detailedReview && raw) {
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const wordCount = raw.split(/\s+/).filter(Boolean).length;
    const keyLines = lines.slice(0, 6).map(l => `- ${l.slice(0, 180)}`).join('\n');
    const excerpt = raw.slice(0, 1200).trim();
    const loc = savedPath || tabItem?.savedPath || url || '';
    const locLine = loc ? `\n- **Location / Source:** \`${loc}\`` : '';
    const statsLine = `\n- **Length:** ${lines.length} non-empty line(s), ~${wordCount} word(s)`;
    const reviewBody = lines.length > 1
      ? `\n\n**Key Lines / Highlights:**\n${keyLines}${raw.length > 1200 ? '\n\n*(Showing highlights from the first 1,200 characters — ask if you want the full raw text.)*' : ''}`
      : `\n\n**Content:**\n> ${excerpt}${raw.length > 1200 ? '…' : ''}`;
    return {
      state: 'loaded',
      errorCode: '',
      narration: `Here's what I found inside **${cleanTitle}**:${locLine}${statsLine}${reviewBody}`
    };
  }

  const snippet = raw
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
  const whatIsShowing = snippet
    ? `Here's what's currently visible on **${cleanTitle}**: *"${snippet}${raw.length > 220 ? '…' : ''}"*`
    : `I switched to **${cleanTitle}** and captured the current view below.`;

  return {
    state: 'loaded',
    errorCode: '',
    narration: whatIsShowing
  };
}

/**
 * Layer 1A: Clean Desktop Read/Perception Intent Resolver.
 */
function resolveCleanDesktopIntent(rawText = '', { history = [], chatId = 'default' } = {}) {
  const cleaned = normalizeCleanUserText(rawText);
  const s = cleaned.toLowerCase();
  if (!s || s.length > 260) return null;

  // Never hijack explicit mutation/creation/math/web-research prompts or conceptual/definition questions ("Can you explain what a browser tab is?", "Why does my browser slow down?")
  if (/\b(?:write|create|save|copy|delete|close|switch\s+to|focus|screenshot|\bss\b|calculate|vram|research\s+the\s+latest)\b/i.test(s)) {
    return null;
  }
  if (/\b(?:explain\s+what|what\s+is\s+a\s+(?:browser\s+)?tab|what\s+a\s+(?:browser\s+)?tab\s+is|why\s+does\s+(?:my|a)\s+browser|how\s+does\s+a\s+browser|what\s+if\s+i\s+said)\b/i.test(s)) {
    return null;
  }
  if (/^(?:which|what)\s+tabs?\s+are\s+open(?:ed)?(?:\s+(?:right\s+)?now|\s+currently)?[?!.\s]*$/i.test(s)) {
    return {
      intent: 'inspect_browser_tabs',
      scope: 'browser',
      filter: '',
      wantsCount: false,
      wantsWindowSummaryOnly: false
    };
  }

  // 1. Scoped Notepad Questions
  if (/\bnotepad\b/i.test(s) && (
    /\b(?:how\s+many|count|list|show|what|which|only\s+notepad|just\s+notepad|open(?:ed)?|inside|tabs?)\b/i.test(s) ||
    /^(?:i\s+said\s+)?(?:only|just)\s+notepad[?!.\s]*$/i.test(s)
  )) {
    return {
      intent: 'inspect_notepad_state',
      scope: 'notepad',
      filter: '',
      wantsCount: /\b(?:how\s+many|count)\b/i.test(s),
      wantsInsideContent: /\b(?:inside|content|written|text|what\s+is\s+in)\b/i.test(s)
    };
  }

  // 2. Filtered Browser Tab Count or Presence
  const filteredTabCountMatch = /\b(?:how\s+many|count|list|show|which|what)\s+([a-z0-9._-]+(?:\s+[a-z0-9._-]+)?)\s+tabs?\b/i.exec(s);
  if (filteredTabCountMatch) {
    const cand = filteredTabCountMatch[1].trim();
    if (!/^(?:browser|browsers|chrome|edge|brave|firefox|open|opened|active|pinned|notepad|notepads|explorer|window|windows|total|all|my|the|this|that|these|those|is\s+this|is\s+that|are\s+these|are\s+those|about|inside|in\s+this)$/i.test(cand)) {
      return {
        intent: 'inspect_browser_tabs',
        scope: 'browser',
        filter: cand,
        wantsCount: /\b(?:how\s+many|count)\b/i.test(s)
      };
    }
  }

  const presenceTabMatch = /\b(?:can\s+(?:you|u)\s+see|do\s+(?:you|u)\s+see|is\s+there|are\s+there)\s+(?:any\s+|a\s+|an\s+)?([a-z0-9._-]+(?:\s+[a-z0-9._-]+)?)\s+(?:tabs?|in\s+(?:the\s+|my\s+)?(?:browser|chrome|edge|tabs?)|on\s+(?:my\s+|the\s+)?(?:browser|chrome|edge))\b/i.exec(s);
  if (presenceTabMatch) {
    const cand = presenceTabMatch[1].replace(/\s+tabs?$/i, '').trim();
    if (cand && !/^(?:browser|chrome|notepad|explorer|window|pc|screen|desktop)$/i.test(cand)) {
      return {
        intent: 'inspect_browser_tabs',
        scope: 'browser',
        filter: cand,
        wantsCount: true
      };
    }
  }

  // 2b. "vercel? in which browser" / "which browser is vercel in" / "which browser has vercel"
  const whichBrowserMatch = /^(?:([a-z0-9._-]{2,40})\s*\??\s*in\s+which\s+(?:browser|window)|in\s+which\s+(?:browser|window)\s+(?:is|are|has)\s+([a-z0-9._-]{2,40})|which\s+(?:browser|window)\s+(?:has|is)\s+([a-z0-9._-]{2,40}))[?!.\s]*$/i.exec(s);
  if (whichBrowserMatch) {
    const siteCand = (whichBrowserMatch[1] || whichBrowserMatch[2] || whichBrowserMatch[3] || '').trim();
    if (siteCand && !/^(?:browser|chrome|edge|window|tab|tabs|it|this|that)$/i.test(siteCand)) {
      return {
        intent: 'inspect_browser_tabs',
        scope: 'browser',
        filter: siteCand,
        wantsCount: true
      };
    }
  }

  // 3. General Browser Windows / Tabs Count & List ("how many browsers?", "how many browser tabs are opened")
  if (/\b(?:browser|chrome|edge|brave|firefox)\b/i.test(s) && /\b(?:how\s+many|count|list|show|what|which|open(?:ed)?)\b/i.test(s)) {
    const mentionsTabs = /\btabs?\b/i.test(s);
    if (mentionsTabs || /^(?:how\s+many|count|list|show)\s+(?:open(?:ed)?\s+)?(?:browser|chrome|edge|brave|firefox)(?:\s+windows?)?(?:\s+(?:are\s+)?open(?:ed)?)?[?!.\s]*$/i.test(s)) {
      return {
        intent: 'inspect_browser_tabs',
        scope: 'browser',
        filter: '',
        wantsCount: /\b(?:how\s+many|count)\b/i.test(s),
        wantsWindowSummaryOnly: !mentionsTabs
      };
    }
  }

  // 4. Desktop / PC Overview (adverb-tolerant: "what currently u see", "what do u see right now", "what are u seeing")
  if (/\b(?:what(?:\s+(?:currently|right\s+now|now|actually|else|all))?\s+(?:do\s+|can\s+|are\s+)?(?:you|u)(?:\s+(?:currently|right\s+now|now|actually|still))?\s+(?:can\s+)?see(?:ing)?|tell\s+me\s+what\s+(?:you|u)(?:\s+(?:currently|right\s+now|now))?\s+(?:can\s+)?see|what(?:'s|\s+is)\s+(?:currently\s+)?(?:on|open\s+on)\s+my\s+(?:pc|computer|desktop|screen))\b/i.test(s)) {
    return {
      intent: 'inspect_desktop_overview',
      scope: 'desktop',
      filter: ''
    };
  }

  // 4b. Live Vision "its already on" follow-up after an assistant screen-access denial
  if (/^(?:it'?s|its|live\s+vision\s+is|vision\s+is)\s+(?:already\s+)?on[!.?\s]*$/i.test(s) && Array.isArray(history) && history.length > 0) {
    const prevAsst = [...history].reverse().find(m => m && m.role === 'assistant' && typeof m.text === 'string')?.text || '';
    if (/\b(?:don'?t\s+have\s+access\s+to\s+your\s+screen|only\s+see\s+the\s+conversation|can'?t\s+tell\s+you\s+what\s+apps|cannot\s+see\s+your\s+screen)\b/i.test(prevAsst)) {
      return {
        intent: 'inspect_desktop_overview',
        scope: 'desktop',
        filter: ''
      };
    }
  }

  // 5. Short Follow-Up ("?") resolved against TurnArtifactCache
  if (/^[?]+$/.test(s)) {
    const last = globalTurnArtifactCache.getLast(chatId);
    if (last && last.scope === 'browser' && last.filter) {
      return { intent: 'inspect_browser_tabs', scope: 'browser', filter: last.filter, wantsCount: true };
    }
    if (last && last.scope === 'notepad') {
      return { intent: 'inspect_notepad_state', scope: 'notepad', filter: '', wantsCount: true };
    }
  }

  return null;
}

/**
 * Layer 1B (Phase 1): Unified Personal-Desktop Switch / Focus / Screenshot Action Resolver.
 * Intercepts:
 *   - Symbolic ACI IDs ("switch to Tab B13", "switch to B13", "focus N3", "switch to N3 and take ss")
 *   - Complex Browser Tab or Notepad Tab titles with typos & punctuation:
 *     - "swtich to Final-Architecture-Notes.txt and take ss and send me"
 *     - "switch to Inbox (16,524) - user@example.com - Gmail – Pinned and give me ss"
 *     - "switch to work@example.com's Account take ss and send me"
 * Prevents Playwright's isolated `about:blank` assistant browser from EVER hijacking personal desktop switches!
 */
function resolveCleanDesktopAction(rawText = '', { history = [], chatId = 'default' } = {}) {
  const cleaned = normalizeCleanUserText(rawText);
  if (!cleaned || cleaned.length > 320) return null;

  // 00. Follow-up selection for a pending multi-tab / multi-window disambiguation ("1", "2", "first", "second", "window 2")
  const pendingDisamb = globalTurnArtifactCache.getPendingDisambiguation(chatId);
  if (pendingDisamb && Array.isArray(pendingDisamb.candidates) && pendingDisamb.candidates.length >= 2) {
    const low = cleaned.toLowerCase();
    let picked = null;
    const ordMap = { '1': 0, 'first': 0, '1st': 0, 'one': 0, '2': 1, 'second': 1, '2nd': 1, 'two': 1, '3': 2, 'third': 2, '3rd': 2, 'three': 2, '4': 3, 'fourth': 3, '4th': 3 };
    const cleanOrd = low.replace(/^(?:the\s+|option\s+|tab\s+|number\s+)?([a-z0-9]+)(?:\s+one)?[!.?\s]*$/i, '$1');
    if (Object.hasOwn(ordMap, cleanOrd) && pendingDisamb.candidates[ordMap[cleanOrd]]) {
      picked = pendingDisamb.candidates[ordMap[cleanOrd]];
    } else {
      const winM = /\bwindow\s*(\d+)\b/i.exec(low);
      if (winM) {
        const wIdx = Number(winM[1]);
        picked = pendingDisamb.candidates.find(c => c.windowNum === wIdx) || null;
      }
      if (!picked && low.length <= 60) {
        picked = pendingDisamb.candidates.find(c =>
          String(c.id || '').toLowerCase() === low ||
          String(c.title || '').toLowerCase().includes(low) ||
          String(c.windowCue || '').toLowerCase().includes(low)
        ) || null;
      }
    }
    if (picked) {
      globalTurnArtifactCache.setPendingDisambiguation(chatId, null);
      return {
        ...pendingDisamb.actionObj,
        symbolicId: picked.id || '',
        targetQuery: picked.title || pendingDisamb.actionObj.targetQuery,
        preferredWindowHandle: Number(picked.windowHandle || 0),
        preferredTabIndex: Number(picked.tabIndex || 0),
        disambiguated: true,
        rawText: cleaned
      };
    }
  }

  // 0a. Stateful Retry: replay the immediately preceding desktop action from TurnArtifactCache
  if (/^(?:please\s+)?(?:retry|try\s+again|do\s+it\s+again|retry\s+that|run\s+it\s+again)[!.?\s]*$/i.test(cleaned)) {
    const lastRec = globalTurnArtifactCache.getLast(chatId);
    if (lastRec && lastRec.actionObj) {
      return { ...lastRec.actionObj, isRetry: true, rawText: cleaned };
    }
  }

  // 0a1. Deterministic Affirmative Confirmation to an Assistant Screenshot Offer ("Would you like me to take a screenshot of the AdSense tab?" -> "yes")
  if (/^(?:yes+|yeah|yep|yup|sure|ok(?:ay)?|please|go\s+ahead|do\s+it|take\s+it)[!.?\s]*$/i.test(cleaned) && Array.isArray(history) && history.length > 0) {
    const prevAsst = [...history].reverse().find(m => m && m.role === 'assistant' && typeof m.text === 'string')?.text || '';
    if (/\b(?:would\s+you\s+like\s+me\s+to|want\s+me\s+to|shall\s+i|should\s+i)\b[\s\S]{0,80}\b(?:take|capture|grab)\s+(?:a\s+|the\s+)?(?:screenshot|ss)\b/i.test(prevAsst)) {
      const focus = globalTurnArtifactCache.getActiveFocus(chatId);
      const tabOfferM = /\b(?:screenshot|ss)\s+of\s+(?:the\s+|your\s+)?([^?.!\n]{2,60}?)\s+tab\b/i.exec(prevAsst);
      const targetTitle = focus?.title || (tabOfferM ? tabOfferM[1].trim() : '');
      const symId = focus?.id || '';
      if (symId || targetTitle) {
        return {
          intent: 'focus_or_switch_target',
          symbolicId: symId,
          targetQuery: targetTitle || symId,
          scope: symId.startsWith('N') ? 'notepad' : 'browser',
          captureScreenshot: true,
          resolvedFromHistory: true,
          rawText: cleaned
        };
      }
    }
  }

  // 0a2. Conversational Follow-Up Binding ("yes Focus on that specific Chrome tab so we can read its current content", "focus on it", "read that tab")
  const isDeicticTabFollowup = /^(?:(?:yes|yeah|yep|ok|okay|sure|please|go\s+ahead|do\s+it|now)\s*,?\s*)*(?:focus(?:\s+on)?|switch(?:\s+to)?|open|read|check|inspect|screenshot)\s+(?:on\s+)?(?:that\s+(?:specific\s+)?(?:chrome\s+|edge\s+|browser\s+|notepad\s+)?tab|this\s+tab|it\b)/i.test(cleaned);
  if (isDeicticTabFollowup && Array.isArray(history) && history.length > 0) {
    const prevAsst = [...history].reverse().find(m => m && m.role === 'assistant' && typeof m.text === 'string')?.text || '';
    const symHit = /\b(?:Tab\s*)?\[?([BNW]\d{1,3})\]?/i.exec(prevAsst);
    const titleHit = /Tab\s+Title:\s*([^\n(]+)/i.exec(prevAsst);
    const focus = globalTurnArtifactCache.getActiveFocus(chatId);
    if (focus?.id || focus?.title || symHit || titleHit) {
      const symId = focus?.id || (symHit ? symHit[1].toUpperCase() : '');
      const targetTitle = focus?.title || (titleHit ? titleHit[1].trim() : symId);
      const wantsRead = /\b(?:read|review|detail|details|summarize|summary|explain|analyze|tell\s+me|describe|overview|content|contents|inside|check|inspect|what(?:'s|\s+is)|about|see)\b/i.test(cleaned);
      const wantsSs = /\b(?:screenshot|ss)\b/i.test(cleaned);
      const scope = symId.startsWith('N') || /\bnotepad\b/i.test(cleaned) ? 'notepad' : 'browser';
      return {
        intent: wantsRead && !wantsSs ? 'inspect_specific_tab_content' : 'focus_or_switch_target',
        symbolicId: symId,
        targetQuery: targetTitle,
        scope,
        readContent: wantsRead,
        detailedReview: /\b(?:review|detail|details|summarize|summary|explain|analyze|tell\s+me|describe)\b/i.test(cleaned),
        captureScreenshot: wantsSs,
        resolvedFromHistory: true,
        rawText: cleaned
      };
    }
  }

  // 0a3. Active-Focus Pronoun / Corrective Follow-Up ("i told u to tell me about its detail", "tell me its details", "review it", "what's inside it")
  const isPronounDetailFollowup = /\b(?:tell\s+me\s+(?:about\s+)?(?:its|the)\s+details?|about\s+its\s+details?|review\s+it|explain\s+it|summarize\s+it|read\s+it|what(?:'s|\s+is)\s+(?:in|inside)\s+it|give\s+me\s+(?:its\s+)?details?)\b/i.test(cleaned);
  if (isPronounDetailFollowup) {
    const activeFocus = globalTurnArtifactCache.getActiveFocus(chatId);
    let symId = activeFocus?.id || '';
    let targetTitle = activeFocus?.title || '';
    let scope = activeFocus?.scope || 'auto';
    if (!symId && !targetTitle && Array.isArray(history) && history.length > 0) {
      const recentAsst = [...history].reverse().filter(m => m && m.role === 'assistant' && typeof m.text === 'string').slice(0, 3);
      for (const m of recentAsst) {
        const sHit = /\b(?:Tab\s*|Window\s*)?\[?([BNW]\d{1,3})\]?/i.exec(m.text);
        const fHit = /\b([A-Za-z0-9_.-]+\.(?:txt|md|json|csv|log))\b/i.exec(m.text);
        if (sHit || fHit) {
          symId = sHit ? sHit[1].toUpperCase() : '';
          targetTitle = fHit ? fHit[1] : symId;
          scope = (symId.startsWith('N') || (fHit && /\.txt$/i.test(fHit[1]))) ? 'notepad' : 'browser';
          break;
        }
      }
    }
    if (symId || targetTitle) {
      return {
        intent: 'inspect_specific_tab_content',
        symbolicId: symId,
        targetQuery: targetTitle || symId,
        scope,
        readContent: true,
        detailedReview: true,
        captureScreenshot: false,
        resolvedFromHistory: true,
        rawText: cleaned
      };
    }
  }

  // 0b. Single-Turn "What Is This Tab About?" Inspection ("what is this tab <title>", "check what's this tab about <title>", "tell me about tab <title>")
  const whatTabMatch = /^(?:(?:i\s+mean|please|can\s+(?:you|u)|check|tell\s+me|explain)\s+)*(?:what(?:'?s|\s+is)\s+(?:this|that)\s+tab(?:\s+about)?|what(?:'?s|\s+is)\s+(?:this|that)\s+about|about\s+(?:this|that)?\s*tab|what\s+is\s+inside\s+(?:this|that)?\s*tab)\s*(.+?)[?!.\s]*$/i.exec(cleaned);
  if (whatTabMatch && whatTabMatch[1] && whatTabMatch[1].trim().length >= 2) {
    const tabTitle = whatTabMatch[1]
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\s*[–—-]\s*Pinned\s*$/i, '')
      .trim();
    return {
      intent: 'inspect_specific_tab_content',
      symbolicId: /^\[?([BWNE]\d{1,3})\]?$/i.test(tabTitle) ? tabTitle.replace(/[\[\]]/g, '').toUpperCase() : '',
      targetQuery: tabTitle,
      scope: /\.txt$/i.test(tabTitle) ? 'notepad' : 'browser',
      readContent: true,
      captureScreenshot: false,
      rawText: cleaned
    };
  }

  // 0b2. Compound "open and analyze/review/inspect/check/read [the] <title> [tab]" ("open and anlyze the Google AdSense tab")
  const openAndAnalyzeMatch = /^(?:(?:please|can\s+(?:you|u)|now|ok|okay)\s+)*(?:open|switch\s+to|focus(?:\s+on)?)\s+(?:and|then)\s+(?:analyze|analyse|review|inspect|check|read|summarize|explain)\s+(?:this|that|the|my)?\s*(.+?)(?:\s+(?:chrome|edge|browser|notepad)?\s*tab)?[?!.\s]*$/i.exec(cleaned);
  if (openAndAnalyzeMatch && openAndAnalyzeMatch[1] && openAndAnalyzeMatch[1].trim().length >= 2) {
    const tabTitle = openAndAnalyzeMatch[1]
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\s*[–—-]\s*Pinned\s*$/i, '')
      .replace(/\s+(?:chrome|edge|browser|notepad)?\s*tab$/i, '')
      .trim();
    if (tabTitle && !/^(?:it|this|that|content|contents|page|for\s+me)$/i.test(tabTitle)) {
      return {
        intent: 'inspect_specific_tab_content',
        symbolicId: /^\[?([BWNE]\d{1,3})\]?$/i.test(tabTitle) ? tabTitle.replace(/[\[\]]/g, '').toUpperCase() : '',
        targetQuery: tabTitle,
        scope: /\.txt$/i.test(tabTitle) || /\bnotepad\b/i.test(cleaned) ? 'notepad' : 'browser',
        readContent: true,
        detailedReview: true,
        captureScreenshot: false,
        rawText: cleaned
      };
    }
  }

  // 0c. Imperative Single-Turn Tab Analysis / Inspection ("analyze this tab Performance on Search results",
  //     "review the tab Analytics | Home", "summarize tab B10", "check this tab Cloudflare")
  const analyzeTabMatch = /^(?:(?:please|can\s+(?:you|u)|now|ok|okay)\s+)*(?:analyze|analyse|review|inspect|check|read|summarize|explain|describe|tell\s+me\s+about|give\s+me\s+(?:an?\s+)?(?:analysis|update|summary|details?)\s+(?:of|on|for))\s+(?:this|that|the|my)?\s*(?:chrome\s+|edge\s+|browser\s+|notepad\s+)?tab\s+(.+?)[?!.\s]*$/i.exec(cleaned);
  if (analyzeTabMatch && analyzeTabMatch[1] && analyzeTabMatch[1].trim().length >= 2) {
    const tabTitle = analyzeTabMatch[1]
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\s*[–—-]\s*Pinned\s*$/i, '')
      .trim();
    if (tabTitle && !/^(?:it|this|that|content|contents|page|for\s+me)$/i.test(tabTitle)) {
      return {
        intent: 'inspect_specific_tab_content',
        symbolicId: /^\[?([BWNE]\d{1,3})\]?$/i.test(tabTitle) ? tabTitle.replace(/[\[\]]/g, '').toUpperCase() : '',
        targetQuery: tabTitle,
        scope: /\.txt$/i.test(tabTitle) || /\bnotepad\b/i.test(cleaned) ? 'notepad' : 'browser',
        readContent: true,
        detailedReview: true,
        captureScreenshot: false,
        rawText: cleaned
      };
    }
  }

  // 0d. Previous-Listing Title Grounding: if the previous assistant turn listed numbered tabs/windows
  //     and the user asks to analyze/review/read/open/check one of those exact listed titles (even without saying "tab")
  if (Array.isArray(history) && history.length > 0 && /\b(?:analyze|analyse|review|inspect|check|read|summarize|explain|describe|open|switch\s+to|focus|tell\s+me)\b/i.test(cleaned) && !/^(?:how\s+do\s+i|how\s+to|why\s+|what\s+if|can\s+you\s+explain\s+how)\b/i.test(cleaned)) {
    const prevAsst = [...history].reverse().find(m => m && m.role === 'assistant' && typeof m.text === 'string')?.text || '';
    const listedTitles = [];
    for (const line of prevAsst.split(/\r?\n/)) {
      const m = /^\s*(?:\d+\.|-)\s+(?:\[?[BNW]\d{1,3}\]?\s+)?(.+?)\s*$/.exec(line);
      if (!m) continue;
      const cleanTitle = m[1]
        .replace(/\s*[–—-]\s*Pinned\s*$/i, '')
        .replace(/\s*\(Saved:[^)]+\)\s*$/i, '')
        .replace(/\s*\(Unsaved[^)]*\)\s*$/i, '')
        .trim();
      if (cleanTitle.length >= 4 && !/^(?:Window\s+\d+|Tell\s+me|Ask\s+me|Live\s+Vision)/i.test(cleanTitle)) {
        listedTitles.push(cleanTitle);
      }
    }
    if (listedTitles.length > 0) {
      const lowClean = cleaned.toLowerCase();
      const matched = listedTitles.filter(t => lowClean.includes(t.toLowerCase()));
      if (matched.length === 1) {
        const chosen = matched[0];
        const wantsRead = /\b(?:analyze|analyse|review|inspect|check|read|summarize|explain|describe|tell\s+me|update|status|details?)\b/i.test(cleaned);
        return {
          intent: wantsRead ? 'inspect_specific_tab_content' : 'focus_or_switch_target',
          symbolicId: '',
          targetQuery: chosen,
          scope: /\.txt$/i.test(chosen) ? 'notepad' : 'browser',
          readContent: wantsRead,
          detailedReview: wantsRead,
          captureScreenshot: /\b(?:screenshot|ss)\b/i.test(cleaned),
          resolvedFromHistory: true,
          rawText: cleaned
        };
      }
    }
  }

  // Exclude pure questions, web searches, or file-creation/writing commands
  if (/^(?:how\s+do\s+i|why\s+|what\s+is|can\s+you\s+explain)\b/i.test(cleaned)) return null;
  if (/\b(?:write\s+a|create\s+a\s+new|search\s+for)\b/i.test(cleaned)) return null;

  // 0. Multi-Tab Sequential Switch (+ optional Screenshots of both/all)
  const multiMatch = /^(?:(?:please|can\s+(?:you|u)|now|ok|okay)\s+)*(?:switch\s+to|go\s+to|focus|visit)\s+(?:both\s+|these\s+(?:two|2|three|3)?\s+)?(?:tabs?\s+)?(.+?)\s+(?:(?:one\s+by\s+one\s+)?(?:and|then)\s+(?:take|capture|grab|give\s+me|send\s+me)\s+(?:a\s+|the\s+)?(?:screenshots?|ss)(?:\s+(?:links?\s+)?(?:of\s+(?:both|all|them|each))?)?(?:\s+(?:and\s+)?(?:send|show|give)\s+(?:them\s+|it\s+)?(?:to\s+)?me)?|one\s+by\s+one)[?!.\s]*$/i.exec(cleaned);
  if (multiMatch) {
    const rawList = multiMatch[1]
      .replace(/\b(?:tabs?|windows?)\b/gi, '')
      .replace(/\s+one\s+by\s+one\s*$/i, '')
      .trim();
    const parts = rawList.split(/\s*(?:(?<!\d),(?!\d)|\band\b|\bthen\b|\s+&\s+)\s*/i)
      .map(p => p.replace(/^["'`]+|["'`]+$/g, '').replace(/\s*[–—-]\s*Pinned\s*$/i, '').trim())
      .filter(p => p && !/^(?:both|all|them|each|the|my)$/i.test(p));
    if (parts.length >= 2) {
      const wantsSs = /\b(?:screenshots?|ss)\b/i.test(cleaned);
      const targets = parts.map(p => {
        const sym = /^\[?([BWNE]\d{1,3})\]?$/i.exec(p);
        if (sym) {
          const id = sym[1].toUpperCase();
          return { symbolicId: id, targetQuery: id, scope: id[0] === 'N' ? 'notepad' : id[0] === 'B' ? 'browser' : 'auto' };
        }
        const isNp = /\.txt$/i.test(p) || /\bnotepad\b/i.test(p);
        return { symbolicId: '', targetQuery: p, scope: isNp ? 'notepad' : 'auto' };
      });
      return {
        intent: 'multi_switch_sequence',
        targets,
        captureScreenshot: wantsSs,
        rawText: cleaned
      };
    }
  }

  // 1. Symbolic ACI ID match ("switch to Tab B13", "switch to B13", "open N3", "focus W2 and take ss")
  const symMatch = /^(?:(?:please|can\s+(?:you|u)|now|ok|okay)\s+)*(?:switch\s+to|go\s+to|focus|select|activate|open)\s+(?:the\s+|my\s+)?(?:tab\s+|window\s+|notepad\s+)?\[?([BWNE]\d{1,3})\]?(?:\s+(?:tab|window))?(?:\s*,?\s*(?:(?:and|then)\s+)?(?:take|capture|grab|give\s+me|send\s+me)\s+(?:a\s+|an\s+|the\s+)?(?:screenshot|ss)(?:\s+of\s+it)?(?:\s+(?:and\s+)?(?:send|show|give)\s+(?:it\s+)?(?:to\s+)?me)?)?[?!.\s]*$/i.exec(cleaned);
  if (symMatch) {
    const symId = symMatch[1].toUpperCase();
    const wantsSs = /\b(?:screenshot|ss)\b/i.test(cleaned);
    const prefix = symId[0];
    const scope = prefix === 'N' ? 'notepad' : prefix === 'B' ? 'browser' : prefix === 'E' ? 'explorer' : 'auto';
    return {
      intent: 'focus_or_switch_target',
      symbolicId: symId,
      targetQuery: symId,
      scope,
      captureScreenshot: wantsSs,
      rawText: cleaned
    };
  }

  // 1b. Compound Switch to Notepad Tab + Save to Drive A:–Z: ("switch to a_new_blank_notepad...txt. Modified and save it to drive E")
  const swAndSave = /^(?:(?:please|can\s+(?:you|u)|now|ok|okay)\s+)*(?:switch\s+to|go\s+to|focus|select|activate|open)\s+(?:the\s+|my\s+)?(.+?)\s+(?:and|then)\s+save\s+(?:it|that|this|the\s+file|the\s+tab)?\s*(?:to|on|in|into)\s+(?:drive\s+([a-z]):?\b|([a-z]):?\s*drive\b|([a-z]):)[?!.\s]*$/i.exec(cleaned);
  if (swAndSave) {
    const cleanTarget = swAndSave[1]
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\.?\s*(?:Modified|Unmodified)\s*$/i, '')
      .replace(/\s+tab$/i, '')
      .trim();
    const driveLetter = (swAndSave[2] || swAndSave[3] || swAndSave[4] || 'D').toUpperCase();
    return {
      intent: 'focus_or_switch_target',
      symbolicId: '',
      targetQuery: cleanTarget,
      scope: 'notepad',
      captureScreenshot: false,
      saveToDrive: driveLetter,
      rawText: cleaned
    };
  }

  // 1c. Compound Open/Switch + Read/Update/Check/Review ("open the Google Analytics and tell me update",
  //     "open Cloudflare and check status", "switch to Vercel and tell me details")
  const swAndUpdate = /^(?:(?:please|can\s+(?:you|u)|now|ok|okay)\s+)*(?:switch\s+to|go\s+to|focus(?:\s+on)?|select|activate|open)\s+(?:the\s+|my\s+)?(.+?)\s+(?:and|then)\s+(?:tell\s+me(?:\s+(?:the|about|its|any|latest))?\s+(?:update|updates|status|details?|summary|what(?:'s|\s+is)(?:\s+(?:new|happening|inside|there|going\s+on))?|about\s+it)|(?:check|review|read|summarize|explain|analyze|inspect|give\s+me)(?:\s+(?:the|its|it|any|latest))?(?:\s+(?:update|updates|status|details?|summary|content|contents|page))?)[?!.\s]*$/i.exec(cleaned);
  if (swAndUpdate && !/\b(?:save|export|copy)\s+(?:it|that|this|the\s+file|the\s+tab)?\s*(?:to|on|in|into)\b/i.test(cleaned)) {
    const rawTarget = swAndUpdate[1]
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\s*[–—-]\s*Pinned\s*$/i, '')
      .replace(/\s+(?:tab|window)$/i, '')
      .trim();
    const isExplicitDiskPath = /\b(?:desktop|downloads?|documents?|pictures?|videos?|[a-z]:[\\/]|\b[a-z]\s+drive|folder|directory|\.zip|\.pdf|\.docx|\.xlsx|\.png|\.jpg|\.mp4)\b/i.test(rawTarget);
    if (rawTarget && !isExplicitDiskPath && !/^(?:it|that|this|them|the\s+file|the\s+folder)$/i.test(rawTarget)) {
      const isNp = /\.txt$/i.test(rawTarget) || /\bnotepad\b/i.test(rawTarget);
      const isBr = !isNp && (
        /@gmail\.com|gmail|inbox|cloudflare|chatgpt|gemini|ahrefs|youtube|vercel|github|whatsapp|adsense|analytics|google\s+analytics|linkedin|tiktok|pinterest|openai|claude|browser|pinned/i.test(rawTarget) ||
        /\btab\b/i.test(swAndUpdate[1])
      );
      return {
        intent: 'focus_or_switch_target',
        symbolicId: '',
        targetQuery: rawTarget,
        scope: isNp ? 'notepad' : (isBr ? 'browser' : 'auto'),
        captureScreenshot: false,
        readContent: true,
        detailedReview: true,
        rawText: cleaned
      };
    }
  }

  // 2. Compound Switch + Screenshot ("swtich to Final-Architecture-Notes.txt and take ss and send me",
  //    "switch to Inbox (16,524) - user@example.com - Gmail – Pinned and give me ss")
  const swAndSs = /^(?:(?:please|can\s+(?:you|u)|now|ok|okay)\s+)*(?:switch\s+to|go\s+to|focus|select|activate|open)\s+(?:(?:of\s+)?(?:the\s+|my\s+)?)?(.+?)(?:\s*,\s*|\s+)(?:(?:and|then)\s+)?(?:take|capture|grab|give\s+me|send\s+me)\s+(?:a\s+|an\s+|the\s+)?(?:screenshot|ss)(?:\s+of\s+it)?(?:\s+(?:and\s+)?(?:send|show|give)\s+(?:it\s+)?(?:to\s+)?me)?[?!.\s]*$/i.exec(cleaned);
  if (swAndSs) {
    let rawTargetPhrase = swAndSs[1].trim();
    let browserProfileHint = '';
    const profMatch = /^(?:of\s+)?(?:my\s+)?([a-z0-9._-]+)\s+(?:chrome|edge|brave|firefox)\s+(?:browser\s+)?(.+)$/i.exec(rawTargetPhrase);
    if (profMatch) {
      browserProfileHint = profMatch[1].trim();
      rawTargetPhrase = profMatch[2].trim();
    }
    let target = rawTargetPhrase
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\s*[–—-]\s*Pinned\s*$/i, '')
      .replace(/\s+tab$/i, '')
      .replace(/\s+window$/i, '')
      .replace(/\s+(?:and|then)$/i, '')
      .trim();
    if (!target || /^(?:the\s+)?(?:first|second|third|last|\d+(?:st|nd|rd|th)?)$/i.test(target)) {
      return null;
    }
    const isNotepadTarget = /\.txt$/i.test(target) || /\bnotepad\b/i.test(target);
    const isBrowserTarget = !isNotepadTarget && (
      /@gmail\.com|gmail|inbox|cloudflare|chatgpt|gemini|ahrefs|youtube|vercel|github|whatsapp|adsense|analytics|linkedin|tiktok|pinterest|pinned/i.test(target) ||
      /\btab\b/i.test(swAndSs[1])
    );
    return {
      intent: 'focus_or_switch_target',
      symbolicId: '',
      targetQuery: target,
      browserProfileHint,
      scope: isNotepadTarget ? 'notepad' : (isBrowserTarget || browserProfileHint) ? 'browser' : 'auto',
      captureScreenshot: true,
      rawText: cleaned
    };
  }

  // 3. Direct Switch / Focus to a `.txt` Notepad tab or rich multi-word browser tab title (e.g. "switch to Final-Architecture-Notes.txt")
  const swDirect = /^(?:(?:please|can\s+(?:you|u)|now|ok|okay)\s+)*(?:switch\s+to|go\s+to|focus)\s+(?:the\s+|my\s+)?(.+?)[?!.\s]*$/i.exec(cleaned);
  if (swDirect) {
    const rawTarget = swDirect[1]
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\s*[–—-]\s*Pinned\s*$/i, '')
      .replace(/\s+tab$/i, '')
      .replace(/\s+window$/i, '')
      .trim();
    // Only claim when target is clearly a Notepad `.txt` file, an email/pinned Chrome tab title, or a known live ACI entity
    const isNotepadFile = /\.txt$/i.test(rawTarget);
    const isRichBrowserTitle = /@gmail\.com|inbox\s*\(|–\s*pinned|-\s*pinned|cloudflare|workers\s*&?\s*pages/i.test(swDirect[1]);
    if (isNotepadFile || isRichBrowserTitle) {
      return {
        intent: 'focus_or_switch_target',
        symbolicId: '',
        targetQuery: rawTarget,
        scope: isNotepadFile ? 'notepad' : 'browser',
        captureScreenshot: false,
        rawText: cleaned
      };
    }
  }

  return null;
}

/**
 * Layer 2A: Pure-JSON Tool Bus (Conversation B: Brain <-> OS Sensors).
 */
async function executeCleanJsonTool(intentObj, {
  chatId = 'default',
  customSnapshot = null,
  customLocalStateDir = '',
  customTabStateDir = ''
} = {}) {
  const snap = customSnapshot || await globalAciWorldStateIndex.refreshIndex({
    force: true,
    customTabStateDir
  });

  if (intentObj.intent === 'inspect_desktop_overview') {
    const windows = (snap.windows || []).map(w => ({
      id: w.id,
      title: w.title,
      process: w.process,
      category: w.category,
      state: w.state || 'Open'
    }));
    const data = {
      live_vision: Boolean(globalContinuousVisionDaemon?.running),
      window_count: windows.length,
      windows,
      browser_window_count: windows.filter(w => w.category === 'browser').length,
      browser_tab_count: (snap.browserTabs || []).length,
      notepad_window_count: windows.filter(w => w.category === 'notepad').length,
      notepad_tab_count: (snap.notepadTabs || []).length,
      explorer_folder_count: (snap.explorerFolders || []).length,
      explorer_folders: snap.explorerFolders || [],
      browser_tabs: snap.browserTabs || [],
      notepad_tabs: snap.notepadTabs || []
    };
    globalTurnArtifactCache.record(chatId, { toolName: 'inspect_desktop_overview', scope: 'desktop', data });
    return { ok: true, tool: 'inspect_desktop_overview', data };
  }

  if (intentObj.intent === 'inspect_browser_tabs') {
    const filter = String(intentObj.filter || '').trim();
    const filterLower = filter.toLowerCase();
    const filterBrand = filter ? inferBrandFromTitleOrUrl(filter, '') : '';

    const allTabs = (snap.browserTabs || []).map((t, idx) => ({
      index: idx + 1,
      id: t.id,
      title: t.title,
      brand: t.brand || inferBrandFromTitleOrUrl(t.title, t.url) || '',
      browser: t.browser || 'chrome',
      windowTitle: t.windowTitle || '',
      url: t.url || '',
      isPinned: /pinned/i.test(t.title || ''),
      isActive: Boolean(t.isActiveWindowTab)
    }));

    const matchedTabs = filter
      ? allTabs.filter(t =>
          t.title.toLowerCase().includes(filterLower) ||
          (t.brand && t.brand.toLowerCase().includes(filterLower)) ||
          (filterBrand && t.brand && t.brand.toLowerCase() === filterBrand.toLowerCase()) ||
          (t.url && t.url.toLowerCase().includes(filterLower))
        )
      : allTabs;

    const byWindow = new Map();
    for (const t of matchedTabs) {
      const wKey = t.windowTitle || `${t.browser} window`;
      if (!byWindow.has(wKey)) byWindow.set(wKey, []);
      byWindow.get(wKey).push(t);
    }

    const browserWindows = (snap.windows || []).filter(w => w.category === 'browser');
    const data = {
      filter,
      browser_window_count: browserWindows.length || byWindow.size,
      total_browser_tabs: allTabs.length,
      matched_count: matchedTabs.length,
      matched_tabs: matchedTabs,
      grouped_by_window: [...byWindow.entries()].map(([winTitle, tabs]) => ({
        window_title: winTitle,
        tab_count: tabs.length,
        tabs
      }))
    };
    globalTurnArtifactCache.record(chatId, { toolName: 'inspect_browser_tabs', scope: 'browser', filter, data });
    return { ok: true, tool: 'inspect_browser_tabs', data };
  }

  if (intentObj.intent === 'inspect_notepad_state') {
    const binaryState = readWindows11NotepadCompleteState({
      customLocalStateDir,
      customTabStateDir
    });
    const notepadWindows = (snap.windows || []).filter(w => w.category === 'notepad');
    const mergedTabs = binaryState.tabs.length > 0
      ? binaryState.tabs
      : (snap.notepadTabs || []).map((nt, idx) => ({
          tabIndex: idx + 1,
          title: nt.title,
          savedPath: nt.savedPath || '',
          isSaved: Boolean(nt.isSaved),
          contentPreview: nt.contentPreview || '',
          isActiveTab: idx === 0,
          source: nt.source || 'uia'
        }));

    const data = {
      notepad_window_count: Math.max(notepadWindows.length, binaryState.windowCount),
      notepad_tab_count: mergedTabs.length,
      windows: notepadWindows.map(w => ({ title: w.title, state: w.state || 'Open', handle: w.handle || 0 })),
      tabs: mergedTabs
    };
    globalTurnArtifactCache.record(chatId, { toolName: 'inspect_notepad_state', scope: 'notepad', data });
    return { ok: true, tool: 'inspect_notepad_state', data };
  }

  return { ok: false, tool: 'none', data: null };
}

/**
 * Layer 2B (Phase 1): Executes real personal-desktop Switch / Focus (+ optional verified PNG Screenshot)
 * using the 3-Method ACI Switcher (`executeAci3MethodFocusOrSwitch`) — NEVER touching Playwright `about:blank`.
 */
async function executeCleanDesktopAction(actionObj, {
  chatId = 'default',
  customSnapshot = null,
  captureImpl = null
} = {}) {
  if (actionObj.intent === 'multi_switch_sequence' && Array.isArray(actionObj.targets)) {
    const snapMulti = customSnapshot || await globalAciWorldStateIndex.refreshIndex({ force: true });
    const seqRes = await globalAciWorldStateIndex.executeMultiStepSwitchSequence({
      targets: actionObj.targets,
      captureScreenshots: Boolean(actionObj.captureScreenshot),
      readContent: Boolean(actionObj.readContent),
      snapshot: snapMulti,
      captureImpl
    });
    globalTurnArtifactCache.record(chatId, {
      toolName: 'multi_switch_sequence',
      scope: 'multi',
      filter: actionObj.targets.map(t => t.targetQuery).join(' -> '),
      data: seqRes,
      actionObj
    });
    return seqRes;
  }

  const snap = customSnapshot || await globalAciWorldStateIndex.refreshIndex({ force: false });

  let resolvedTitle = actionObj.targetQuery || '';
  let resolvedScope = actionObj.scope || 'auto';
  let resolvedTabIndex = 0;

  // 1. Resolve Symbolic ACI ID (B13, N3, W2, E1) directly against live indexed entities
  if (actionObj.symbolicId) {
    const sym = actionObj.symbolicId.toUpperCase();
    const bHit = (snap.browserTabs || []).find(t => String(t.id || '').toUpperCase() === sym);
    const nHit = (snap.notepadTabs || []).find(t => String(t.id || '').toUpperCase() === sym);
    const wHit = (snap.windows || []).find(w => String(w.id || '').toUpperCase() === sym);
    const eHit = (snap.explorerFolders || []).find(e => String(e.id || '').toUpperCase() === sym);

    const hit = bHit || nHit || wHit || eHit;
    if (!hit) {
      return {
        ok: false,
        action_performed: 'switch_app_tab',
        summary: `I checked your live desktop index, and **${sym}** is not currently open. Ask *"what u see"* to refresh the current list of open windows and tabs.`
      };
    }
    if (actionObj.resolvedFromHistory && actionObj.targetQuery && actionObj.targetQuery !== sym &&
        String(hit.title||'').toLowerCase() !== actionObj.targetQuery.toLowerCase()) {
      return {ok:false,summary:'The previously selected tab has changed. Please name the tab again.'};
    }
    resolvedTitle = hit.title || hit.folderName || sym;
    resolvedScope = nHit ? 'notepad' : bHit ? 'browser' : (wHit?.category || 'auto');
    resolvedTabIndex = Number(hit.tabIndex || 0);
  } else if (resolvedScope === 'auto') {
    // Auto-detect whether the target matches a live Notepad tab before falling back to browser/window
    const npHit = (snap.notepadTabs || []).find(t =>
      String(t.title || '').toLowerCase().includes(resolvedTitle.toLowerCase()) ||
      String(t.savedPath || '').toLowerCase().includes(resolvedTitle.toLowerCase())
    );
    if (npHit) {
      resolvedScope = 'notepad';
      resolvedTitle = npHit.title;
      resolvedTabIndex = Number(npHit.tabIndex || 0);
    }
  }

  // 1b. Smart Multi-Browser / Multi-Tab Disambiguation (profile hint -> active working context -> concise 1-line clarification)
  let resolvedWindowHandle = Number(actionObj.preferredWindowHandle || 0);
  let contextSelectionNote = '';
  if (!actionObj.symbolicId && !actionObj.disambiguated && (resolvedScope === 'browser' || resolvedScope === 'auto')) {
    const qLow = resolvedTitle.toLowerCase();
    const allTabs = Array.isArray(snap.browserTabs) ? snap.browserTabs : [];
    const winHandles = [...new Set(allTabs.map(t => Number(t.windowHandle || 0)))];
    const matchingTabs = allTabs.filter(t => {
      const tLow = String(t.title || '').toLowerCase();
      const uLow = String(t.url || '').toLowerCase();
      return tLow.includes(qLow) || uLow.includes(qLow);
    });

    if (matchingTabs.length >= 2) {
      const enriched = matchingTabs.map(t => {
        const wNum = Math.max(1, winHandles.indexOf(Number(t.windowHandle || 0)) + 1);
        const siblingTitles = allTabs
          .filter(x => Number(x.windowHandle || 0) === Number(t.windowHandle || 0))
          .map(x => `${x.title || ''} ${x.profile || ''}`)
          .join(' ');
        return {
          ...t,
          windowNum: wNum,
          windowCue: siblingTitles
        };
      });

      const hint = String(actionObj.browserProfileHint || '').toLowerCase().trim();
      let chosen = null;

      // Priority A: Explicit profile / window hint (e.g. "lionxe", "zuckersomi", "Window 1")
      if (hint) {
        const hintHits = enriched.filter(c =>
          c.windowCue.toLowerCase().includes(hint) ||
          String(c.profile || '').toLowerCase().includes(hint) ||
          `window ${c.windowNum}` === hint
        );
        if (hintHits.length === 1) {
          chosen = hintHits[0];
          contextSelectionNote = `Matched your **${actionObj.browserProfileHint}** browser window (Window ${chosen.windowNum}). `;
        } else if (hintHits.length > 1) {
          chosen = hintHits[0];
          contextSelectionNote = `Matched your **${actionObj.browserProfileHint}** browser window (Window ${chosen.windowNum}). `;
        }
      }

      // Priority B: Active working context from recent turns in this chat
      if (!chosen) {
        const recentHist = globalTurnArtifactCache.getHistory(chatId).slice().reverse();
        for (const h of recentHist) {
          const prevTitle = String(h?.data?.switched_tab || h?.filter || '').toLowerCase();
          const prevWin = Number(h?.data?.window_handle || 0);
          if (!prevTitle && !prevWin) continue;
          const ctxHit = enriched.find(c =>
            (prevWin > 0 && Number(c.windowHandle || 0) === prevWin && prevTitle && String(c.title || '').toLowerCase().includes(prevTitle)) ||
            (prevTitle && String(c.title || '').toLowerCase() === prevTitle)
          );
          if (ctxHit) {
            chosen = ctxHit;
            contextSelectionNote = `Using the **${chosen.title}** tab you were working on in Chrome Window ${chosen.windowNum}. `;
            break;
          }
        }
      }

      // Priority C: Truly ambiguous — ask a concise, human 1-line clarification & store candidates for instant "1"/"2" reply
      if (!chosen && !actionObj.isRetry) {
        globalTurnArtifactCache.setPendingDisambiguation(chatId, {
          actionObj,
          candidates: enriched.slice(0, 6)
        });
        const choicesList = enriched.slice(0, 6).map((c, idx) =>
          `${idx + 1}. **${c.title}** (Chrome Window ${c.windowNum}, \`${c.id || 'B' + (idx + 1)}\`)`
        ).join('\n');
        return {
          ok: true,
          needs_clarification: true,
          action_performed: 'disambiguate_tab',
          candidates: enriched.slice(0, 6),
          summary: `You have **${enriched.length} matching "${resolvedTitle}" tabs** open. Which one should I switch to${actionObj.captureScreenshot ? ' and screenshot' : ''}?\n\n${choicesList}\n\nReply with the number (for example, **1** or **2**) or the window name.`
        };
      }

      if (chosen) {
        resolvedTitle = chosen.title;
        resolvedScope = 'browser';
        resolvedTabIndex = Number(chosen.tabIndex || 0);
        resolvedWindowHandle = Number(chosen.windowHandle || 0);
      }
    }
  }

  // 2. Execute 3-Method Real-Desktop Focus / Tab Switch (Win32 Foreground -> Top-Bar UIA -> Ctrl+Shift+A)
  const sw = await globalAciWorldStateIndex.executeAci3MethodFocusOrSwitch({
    windowHandle: resolvedWindowHandle,
    targetQuery: resolvedTitle,
    scope: resolvedScope,
    tabIndex: resolvedTabIndex,
    snapshot: snap
  });

  if (sw && sw.ok && contextSelectionNote && typeof sw.summary === 'string') {
    sw.summary = contextSelectionNote + sw.summary;
  }

  if (!sw || !sw.ok) {
    return {
      ok: false,
      action_performed: 'switch_app_tab',
      summary: sw?.summary || `I could not locate "${resolvedTitle}" among your open desktop windows or tabs.`
    };
  }

  globalTurnArtifactCache.record(chatId, {
    toolName: 'focus_or_switch_target',
    scope: resolvedScope,
    filter: resolvedTitle,
    data: sw,
    actionObj
  });
  globalTurnArtifactCache.setActiveFocus(chatId, {
    id: actionObj.symbolicId || sw.tab_item?.id || '',
    title: sw.switched_tab || resolvedTitle,
    scope: resolvedScope,
    savedPath: sw.tab_item?.savedPath || ''
  });

  // 2b. Optional Save-to-Drive A:–Z: immediately after switching to the Notepad tab
  if (actionObj.saveToDrive && resolvedScope === 'notepad') {
    const fsMod = require('fs');
    const pathMod = require('path');
    const {writeVerified} = require('./page-note.cjs');
    const { buildClickableOpenLinksMarkdown } = require('./continuous-vision-engine.cjs');
    const driveLetter = String(actionObj.saveToDrive).toUpperCase();
    const tabItem = sw.tab_item || (snap.notepadTabs || []).find(t =>
      String(t.title || '').toLowerCase().includes(resolvedTitle.toLowerCase())
    );
    let source;
    const modified = /(?:^|\W)modified\b/i.test(String(tabItem?.title||''));
    if (tabItem?.savedPath && !modified && (!tabItem.fullText || /unmodified/i.test(tabItem.title))) {
      try {source=fsMod.readFileSync(tabItem.savedPath);}
      catch {return {ok:false,summary:'I could not read the original saved Notepad file.'};}
    } else if (tabItem?.fullText) source=Buffer.from(tabItem.fullText,'utf8');
    else return {ok:false,summary:'I could not verify the full Notepad buffer. The copy was not saved.'};
    const winRoot = `${driveLetter}:\\`;
    let destDir = '';
    if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST && fsMod.existsSync(winRoot)) {
      destDir = winRoot;
    } else if (process.env.PC_AGENT_HEADLESS_TEST) {
      destDir = pathMod.join(process.cwd(), 'runtime-data', 'saved-files', `Drive_${driveLetter}`);
    } else {
      return {
        ok: false,
        action_performed: 'save_to_disk',
        summary: `${sw.summary}\n\nHowever, Drive \`${driveLetter}:\` is not available on this PC.`
      };
    }
    fsMod.mkdirSync(destDir, { recursive: true });
    const baseFile = pathMod.win32.basename(resolvedTitle || 'notepad_tab.txt').replace(/[<>:"/\\|?*]+/g, '_');
    const fileName = /\.txt$/i.test(baseFile) ? baseFile : `${baseFile}.txt`;
    const destPath = pathMod.join(destDir, fileName);
    let artifact;
    try {artifact={...writeVerified(destPath,source),kind:'notepad_txt',title:fileName};}
    catch(error){return {ok:false,summary:error.code==='EEXIST'?'A file with that name already exists. Choose another destination.':'I could not verify the copy: '+error.message};}
    const links = buildClickableOpenLinksMarkdown(destPath);
    return {
      ok: true,
      action_performed: 'save_to_disk',
      switched_tab: sw.switched_tab || resolvedTitle,
      saved_file: destPath,
      artifact,
      summary: [
        sw.summary,
        '',
        `I also saved **${fileName}** to \`${destPath}\` (${artifact.bytes} bytes, SHA-256: \`${artifact.sha256.slice(0, 12)}...\`).`,
        '',
        links
      ].join('\n')
    };
  }

  // 3. Optional verified PNG Screenshot immediately after focusing the target
  if (actionObj.captureScreenshot) {
    const capRunner = typeof captureImpl === 'function'
      ? captureImpl
      : require('./screen-capture-engine.cjs').executeScreenCaptureOrRecording;
    const capRes = await capRunner({
      mode: 'screenshot',
      target: 'window',
      window_handle: sw.window_handle || 0,
      window_title: sw.window_title || sw.switched_tab || resolvedTitle,
      tab_title: resolvedScope === 'browser' ? (sw.switched_tab || resolvedTitle) : ''
    });

    if (capRes && capRes.artifact?.verified) {
      let pageContent = '';
      try {
        const readRes = await globalAciWorldStateIndex.readActiveTabOrWindowContent({
          targetQuery: sw.switched_tab || resolvedTitle,
          scope: resolvedScope,
          snapshot: snap
        });
        if (readRes?.content) pageContent = readRes.content;
      } catch {}
      const pageReport = classifyAndNarratePageState({
        title: sw.switched_tab || resolvedTitle,
        scope: resolvedScope,
        content: pageContent,
        tabItem: sw.tab_item || null
      });
      const { buildClickableOpenLinksMarkdown } = require('./continuous-vision-engine.cjs');
      const cleanLinks = capRes.artifact?.path ? buildClickableOpenLinksMarkdown(capRes.artifact.path) : '';
      const inlineImgMatch = /!\[[^\]]*\]\(data:image\/[^)]+\)/.exec(String(capRes.summary || ''));
      const compactSummary = [
        contextSelectionNote ? contextSelectionNote.trim() : '',
        pageReport.narration,
        inlineImgMatch ? inlineImgMatch[0] : '',
        cleanLinks ? `Captured high-res PNG screenshot:\n${cleanLinks}` : ''
      ].filter(Boolean).join('\n\n');
      return {
        ok: true,
        action_performed: 'capture_screenshot',
        page_state: pageReport.state,
        page_error_code: pageReport.errorCode || '',
        switched_tab: sw.switched_tab || resolvedTitle,
        switch_method: sw.method,
        saved_file: capRes.saved_file,
        artifact: capRes.artifact,
        summary: compactSummary
      };
    }
    return {
      ok: false,
      action_performed: 'capture_screenshot',
      switched_tab: sw.switched_tab || resolvedTitle,
      summary: `${sw.summary}\n\nHowever, the screenshot capture could not be verified: ${capRes?.summary || 'capture unavailable'}.`
    };
  }

  if (actionObj.intent === 'inspect_specific_tab_content' || actionObj.readContent) {
    let readRes = { ok: false, content: '', url: '', title: sw.switched_tab || resolvedTitle };
    try {
      readRes = await globalAciWorldStateIndex.readActiveTabOrWindowContent({
        targetQuery: sw.switched_tab || resolvedTitle,
        scope: resolvedScope,
        snapshot: snap
      });
    } catch {}
    if (!readRes?.ok || !readRes.content?.trim() || readRes.source==='snapshot_metadata') {
      return {ok:false,summary:'I located the target, but could not verify its readable content.'};
    }
    const pageReport = classifyAndNarratePageState({
      title: sw.switched_tab || resolvedTitle,
      scope: resolvedScope,
      content: readRes?.content || '',
      tabItem: sw.tab_item || null,
      detailedReview: Boolean(actionObj.detailedReview || actionObj.intent === 'inspect_specific_tab_content'),
      savedPath: readRes?.savedPath || sw.tab_item?.savedPath || '',
      url: readRes?.url || ''
    });
    if (['error','loading','verification_or_loading'].includes(pageReport.state)) return {ok:false,page_state:pageReport.state,summary:'I reached the tab, but its content is not ready to read.'};
    const urlLine = readRes?.url ? `\n- **Website / URL:** \`${readRes.url}\`` : '';
    return {
      ok: true,
      action_performed: 'inspect_specific_tab_content',
      switched_tab: sw.switched_tab || resolvedTitle,
      url: readRes?.url || '',
      content: readRes?.content || '',
      page_state: pageReport.state,
      summary: `${pageReport.narration}${urlLine}`
    };
  }

  return sw;
}

/**
 * Layer 3: Clean Response Synthesizer (User-Facing Formatter).
 */
function synthesizeCleanHumanResponse(intentObj, toolResult) {
  if (!toolResult || !toolResult.ok || !toolResult.data) {
    return 'I checked your desktop state, but I could not retrieve fresh details right now. Please try again in a moment.';
  }
  const d = toolResult.data;

  // 1. Desktop Overview
  if (toolResult.tool === 'inspect_desktop_overview') {
    const visionText = d.live_vision
      ? '**Live Vision is ON** (24/7 visual + mechanical OS sensing active)'
      : '**Live Vision is OFF** (mechanical OS sensing is active)';

    const browserWins = d.windows.filter(w => w.category === 'browser');
    const notepadWins = d.windows.filter(w => w.category === 'notepad');
    const explorerWins = d.windows.filter(w => w.category === 'explorer');
    const otherWins = d.windows.filter(w => !['browser', 'notepad', 'explorer'].includes(w.category));

    const lines = [
      `Here is what is currently open on your PC (${d.window_count} window${d.window_count === 1 ? '' : 's'}):`,
      '',
      `- ${visionText}`,
      `- **Browsers (${browserWins.length} window${browserWins.length === 1 ? '' : 's'}, ${d.browser_tab_count} tab${d.browser_tab_count === 1 ? '' : 's'}):** ${browserWins.length ? browserWins.map(w => w.title).join('; ') : 'None'}`,
      `- **Notepad (${notepadWins.length} window${notepadWins.length === 1 ? '' : 's'}, ${d.notepad_tab_count} tab${d.notepad_tab_count === 1 ? '' : 's'}):** ${notepadWins.length ? notepadWins.map(w => w.title).join('; ') : 'None'}`,
      `- **File Explorer (${explorerWins.length} folder${explorerWins.length === 1 ? '' : 's'}):** ${explorerWins.length ? explorerWins.map(w => w.folderPath || w.title).join('; ') : 'None'}`,
      `- **Other Apps (${otherWins.length}):** ${otherWins.length ? otherWins.slice(0, 8).map(w => w.title).join(', ') : 'None'}`,
      '',
      'Ask me about any specific app (for example, *"only Notepad"* or *"how many ChatGPT tabs are open"*), or tell me which window or tab to switch to or screenshot.'
    ];
    return lines.join('\n');
  }

  // 2. Browser Tabs (Filtered OR Full Count)
  if (toolResult.tool === 'inspect_browser_tabs') {
    if (d.filter) {
      if (d.matched_count === 0) {
        return `You currently have **0 ${d.filter} tabs** open (out of ${d.total_browser_tabs} total browser tabs across ${d.browser_window_count} browser window${d.browser_window_count === 1 ? '' : 's'}).`;
      }
      const matchLines = d.matched_tabs.map((t, i) =>
        `${i + 1}. **${t.title}** *(${t.browser}${t.isPinned ? ', pinned' : ''})*`
      );
      return [
        `You currently have **${d.matched_count} ${d.filter} tab${d.matched_count === 1 ? '' : 's'}** open:`,
        '',
        ...matchLines,
        '',
        `Would you like me to switch to ${d.matched_count === 1 ? 'it' : 'one of them'} or take a screenshot?`
      ].join('\n');
    }

    if (intentObj.wantsWindowSummaryOnly) {
      const wLines = [`You currently have **${d.browser_window_count} browser window${d.browser_window_count === 1 ? '' : 's'}** open (**${d.total_browser_tabs} total tab${d.total_browser_tabs === 1 ? '' : 's'}**):`];
      d.grouped_by_window.forEach((grp, idx) => {
        const cleanWin = String(grp.window_title || `Window ${idx + 1}`).replace(/\s*-\s*Memory\s+usage\s*-\s*[\d.]+\s*[KMG]?B\s*$/i, '').trim();
        wLines.push(`${idx + 1}. **Window ${idx + 1}** (${grp.tab_count} tab${grp.tab_count === 1 ? '' : 's'}) — *${cleanWin}*`);
      });
      wLines.push('', 'Ask *"list browser tabs"* to see all tabs, or name a site (like *"vercel? in which browser"*) to locate it.');
      return wLines.join('\n');
    }

    const sections = [
      `You currently have **${d.total_browser_tabs} browser tab${d.total_browser_tabs === 1 ? '' : 's'}** open across **${d.browser_window_count} browser window${d.browser_window_count === 1 ? '' : 's'}**:`
    ];
    d.grouped_by_window.forEach((grp, idx) => {
      sections.push('');
      sections.push(`**Window ${idx + 1} (${grp.tab_count} tab${grp.tab_count === 1 ? '' : 's'})**`);
      grp.tabs.slice(0, 20).forEach((t, tIdx) => {
        sections.push(`${tIdx + 1}. ${String(t.title || '').replace(/\s*-\s*Memory\s+usage\s*-\s*[\d.]+\s*[KMG]?B\s*$/i, '').trim()}`);
      });
      if (grp.tabs.length > 20) {
        sections.push(`- *...and ${grp.tabs.length - 20} more tab(s)*`);
      }
    });
    sections.push('');
    sections.push('Tell me if you want to filter for a specific site (like ChatGPT or Ahrefs), switch to a tab, or capture a screenshot.');
    return sections.join('\n');
  }

  // 3. Scoped Notepad State
  if (toolResult.tool === 'inspect_notepad_state') {
    if (d.notepad_tab_count === 0 && d.notepad_window_count === 0) {
      return 'You currently have **0 Notepad windows** and **0 Notepad tabs** open on your PC.';
    }
    const tabLines = d.tabs.map((t, idx) => {
      const statusTag = t.isActiveTab ? ' *(active tab)*' : '';
      const pathNote = t.isSaved && t.savedPath ? ` — \`${t.savedPath}\`` : ' — *unsaved buffer*';
      const preview = t.contentPreview
        ? `\n   - Inside preview: \`"${t.contentPreview.replace(/\s+/g, ' ').slice(0, 120)}"\``
        : '';
      return `${idx + 1}. **${t.title}**${statusTag}${pathNote}${preview}`;
    });
    return [
      `You currently have **${d.notepad_window_count} Notepad window${d.notepad_window_count === 1 ? '' : 's'}** and **${d.notepad_tab_count} Notepad tab${d.notepad_tab_count === 1 ? '' : 's'}** open:`,
      '',
      ...(tabLines.length ? tabLines : ['- Notepad is open, but no tab content was exposed.']),
      '',
      'You can ask me to switch to any of these Notepad tabs by number, title, or what is written inside it.'
    ].join('\n');
  }

  return 'Done.';
}

module.exports = {
  normalizeCleanUserText,
  TurnArtifactCache,
  globalTurnArtifactCache,
  resolveCleanDesktopIntent,
  resolveCleanDesktopAction,
  executeCleanJsonTool,
  executeCleanDesktopAction,
  classifyAndNarratePageState,
  synthesizeCleanHumanResponse
};
