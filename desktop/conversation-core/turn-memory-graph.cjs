'use strict';

/**
 * Phase 15A: Unified Turn Memory Graph & Cross-Channel State Ledger
 * (`desktop/conversation-core/turn-memory-graph.cjs`)
 *
 * Bridges the gap between:
 *  1. Chat Web Search & Conversational Turns (`chat-store.cjs` / `web-search.cjs`)
 *  2. Live Browser Controller Tabs & DOM Inputs (`task-controller.cjs` / `capturedBrowser`)
 *  3. Local PC & Microsoft Office Disk Artifacts (`.docx`, `.xlsx`, `.pdf`, `.pptx`, `.zip`)
 *
 * Maintains a per-turn indexed graph (`turn_1 .. turn_N`), unified active stacks
 * (`queryStack`, `surfaceStack`, `entityStack`, `artifactStack`), and pre-computed
 * `anticipatedNextIntents` so follow-up commands with deictic references
 * (e.g. "try to type that query google search bar", "now try the same query on the google search bar",
 * "put those models into a word doc") can be resolved deterministically.
 */

const { normalizeForKb, stripBenefactiveAndPoliteSuffix, isBareMetaOrPronounQuery } = require('./intent-kb.cjs');
const { polishSearchTerms, polishNaturalSearchQuery } = require('./web-search.cjs');

/**
 * Extracts a clean user search query from a conversational research request
 * such as "search for any new ai model expecting to release for gemini"
 * while preserving the user's natural topic wording (`raw_query`) AND
 * the search-engine-optimized query (`clean_query`).
 */
function extractUserSearchTopicFromTurn(text = '') {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 320) return null;
  const norm = normalizeForKb(raw);
  if (!norm) return null;

  // Ignore commands that explicitly target a browser search bar with a deictic pronoun or bare browser command ("type that query on google search bar", "try to search on the browser", "search on the opend browser tab")
  if (/\b(?:that|same|this|previous|last|above|earlier)\s+(?:query|search|topic|question|thing|one)\b/i.test(norm)) {
    return null;
  }
  if (/^(?:try\s+to\s+type|type|enter|paste|put)\b.*\b(?:search\s+(?:bar|box|field|input)|google\s+search)\b/i.test(norm)) {
    return null;
  }
  if (/^(?:(?:ok|okay|now|please|try\s+to|can(?:not|'t)?\s+(?:you|u)(?:\s+have\s+(?:the\s+)?ability\s+to)?)\s+)*(?:open\s+(?:the\s+|a\s+)?browser\s+and\s+)?(?:search|research|find|look\s+up)(?:\s+(?:the\s+query|it|that))?(?:\s+(?:on|in|using)\s+(?:the\s+|a\s+)?(?:manual\s+|manaul\s+|open(?:ed)?\s+|opend\s+)?(?:google\s+)?browser(?:\s+tab)?)?(?:\s+by\s+(?:yourself|urself))?[?!.\s]*$/i.test(norm)) {
    return null;
  }

  const cleanSearchCandidate = (str) => stripBenefactiveAndPoliteSuffix(String(str || '').trim())
    .replace(/^(?:(?:on|in|using|via)\s+(?:the\s+|a\s+|an\s+|new\s+|manual\s+|manaul\s+|open(?:ed)?\s+|opend\s+)?(?:browser(?:\s+tab)?|google|bing|duckduckgo)(?:\s+(?:for|about|on))?\s+)/i, '')
    .replace(/^(?:(?:for|about|on|regarding|into)\s+)/i, '')
    .replace(/^(?:any\s+)?future\s+(?=upcoming\b)/i, '')
    .replace(/\b(?:expection|expections|expectaton|expectatons)\b/gi, 'expectations')
    .replace(/\s+(?:on|in|using)\s+(?:the\s+|a\s+|an\s+|manual\s+|manaul\s+|open(?:ed)?\s+|opend\s+)?(?:web|internet|online|browser(?:\s+tab)?|google|bing|duckduckgo)$/i, '')
    .trim();

  // Pattern A: Explicit "search for / help me research for / fresh research for / look up / find <topic>"
  const mExplicit = /^(?:(?:hey|hi|ok|okay|now|then|please|plz|(?:can|could|would)\s+(?:you|u)(?:\s+help\s+(?:me|us)(?:\s+to)?)?|help\s+(?:me|us)(?:\s+to)?|try\s+to)\s+)*(?:(?:open\s+(?:a\s+|new\s+|the\s+)?(?:browser(?:\s+tab)?|tab|google|bing|duckduckgo)\s+and\s+)?(?:(?:on|in|using)\s+(?:the\s+)?(?:browser(?:\s+tab)?|google|bing|duckduckgo)\s+)?(?:(?:do\s+(?:some|a)\s+)?(?:fresh\s+|new\s+|quick\s+|detailed\s+|web\s+|live\s+|online\s+|browser\s+)*(?:re)?search|look\s+up|find(?:\s+out)?|check(?:\s+online)?)\s+(?:(?:on|in)\s+(?:the\s+)?(?:browser(?:\s+tab)?|google|bing|duckduckgo)\s+)?(?:(?:for|about|on|regarding|into)\s+)?)(.+?)[?!.\s]*$/i.exec(raw.trim());
  if (mExplicit && mExplicit[1]) {
    const candidate = cleanSearchCandidate(mExplicit[1]);
    if (candidate && candidate.split(/\s+/).length >= 2 && !isBareMetaOrPronounQuery(candidate) && !/^(?:a\s+tab|new\s+tab|browser|google|it|that|this|same\s+query|the\s+same\s+query|the\s+query(?:\s+by\s+(?:yourself|urself))?)$/i.test(candidate)) {
      return {
        raw_query: candidate,
        clean_query: polishNaturalSearchQuery(candidate) || polishSearchTerms(candidate) || candidate
      };
    }
  }

  // Pattern B: Direct question or topic inquiry ("what is the best open source llm...", "which ai model is...", "tell me about...")
  const mDirect = /^(?:(?:hey|hi|ok|okay|now|please|can\s+(?:you|u))\s+)*(?:what\s+(?:are|is)|which\s+(?:are|is|[a-z0-9_-]+\s+(?:are|is))|how\s+(?:do|does|can|to)|tell\s+(?:me|us)\s+(?:about|what|which))\s+(?:the\s+)?([\s\S]{6,180}?)[?!.\s]*$/i.exec(raw.trim());
  if (mDirect && mDirect[1]) {
    const candidate = cleanSearchCandidate(mDirect[1]);
    const isMetaQuestion = /^(?:you\s+(?:do|can\s+do|help)|your\s+capabilities|next|on\s+your\s+mind|going\s+on|happening|links?|both(?:\s+of\s+them)?)$/i.test(candidate) || /\b(?:my\s+name|my\s+project|our\s+chat|beginning\s+of\s+(?:our|the)\s+chat|what\s+did\s+we\s+discuss|who\s+am\s+i)\b/i.test(raw);
    if (!isMetaQuestion && candidate && candidate.split(/\s+/).length >= 3 && !isBareMetaOrPronounQuery(candidate)) {
      return {
        raw_query: candidate,
        clean_query: polishNaturalSearchQuery(candidate) || polishSearchTerms(candidate) || candidate
      };
    }
  }

  return null;
}

/**
 * Extracts named entities (AI models, versioned products, capitalized proper noun phrases)
 * from assistant research replies and web search sources.
 */
function extractEntitiesFromTurn(text = '', sources = []) {
  const entities = [];
  const seen = new Set();
  const addEntity = (name, category = 'entity', url = '') => {
    const clean = String(name || '').replace(/[*_`[\]()]/g, '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 3 || clean.length > 65) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    if (/^(?:here\s+are|let\s+me|web\s+researched|sources|blog\s+post|reuters\s+article|fortune\s+article|new\s+york\s+times|the\s+new|exclusive|read\s+more)$/i.test(clean)) return;
    seen.add(key);
    entities.push({ name: clean, category, ...(url ? { source_url: url } : {}) });
  };

  const combined = [
    String(text || ''),
    ...(Array.isArray(sources) ? sources.map(s => `${s?.title || ''} ${s?.snippet || ''}`) : [])
  ].join('\n');

  // 1. Versioned AI models & families (including Qwen3, Qwen2.5 7B, Llama 3.1 8B, Llama 3.3 70B, DeepSeek R1, Gemini 4 Carbon, Gemini 4 Argon, GPT-5, Claude 4)
  const modelRx = /\b((?:Gemini|GPT|Claude|Llama|Qwen|DeepSeek|Grok|Mistral|Phi|Mixtral)(?:[-\s]*\d+(?:\.\d+)?)?(?:[-\s:]+\d+(?:\.\d+)?B)?(?:[-\s]+(?:Carbon|Argon|Flash|Pro|Ultra|Nano|Mini|Max|Sonnet|Opus|Haiku|Sol|Instruct|Coder|Reasoning|R1|V3))?)\b/gi;
  let m;
  while ((m = modelRx.exec(combined)) !== null) {
    if (m[1] && /\d|Carbon|Argon|Flash|Pro|Ultra|Nano|Sonnet|Opus|Haiku|R1|V3/i.test(m[1])) {
      addEntity(m[1], 'ai_model');
    }
  }

  // 2. Bold lead-in items from assistant bullet lists (e.g., "- **Gemini 4 Carbon**: ..." or "- Gemini 4 Carbon Google has...")
  const bulletBoldRx = /(?:^|\n)\s*(?:[-*•]|\d+\.)\s+\*\*([^*:\n]{3,55})\*\*/g;
  while ((m = bulletBoldRx.exec(String(text || ''))) !== null) {
    addEntity(m[1], 'highlighted_item');
  }

  return entities.slice(0, 15);
}

/**
 * Classifies a browser URL/title into an interactive UI Surface descriptor
 * so the agent knows what inputs (e.g. "search box", "prompt box") exist on that tab.
 */
function classifyBrowserSurface(tabOrPage = {}, turnId = 0) {
  const url = String(tabOrPage.url || '').trim();
  if (!url || url === 'about:blank') return null;
  let host = '';
  let pathname = '/';
  try {
    const parsed = new URL(url);
    host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    pathname = parsed.pathname || '/';
  } catch {
    host = url.toLowerCase();
  }
  const title = String(tabOrPage.title || host || 'Browser Tab').trim();
  const isSearchEngineHost = /^(?:google\.[a-z.]+|bing\.com|duckduckgo\.com|html\.duckduckgo\.com|search\.yahoo\.com)$/i.test(host);
  const isSearchResults = isSearchEngineHost && (pathname.includes('/search') || /[?&]q=/.test(url));
  const isSearchHome = isSearchEngineHost && !isSearchResults;
  const isAiComposer = /(?:chatgpt\.com|claude\.ai|gemini\.google\.com|perplexity\.ai|copilot\.microsoft\.com)/i.test(host);

  const surfaceType = isSearchHome
    ? 'search_engine_home'
    : isSearchResults
      ? 'search_results_page'
      : isAiComposer
        ? 'ai_chat_composer'
        : 'content_page';

  const availableInputs = (isSearchHome || isSearchResults)
    ? ['search box', 'google search bar', 'search bar', 'search input']
    : isAiComposer
      ? ['prompt box', 'message box', 'chat input']
      : ['search box'];

  return {
    tab_id: String(tabOrPage.id || tabOrPage.index || '1'),
    url,
    host,
    title,
    surface_type: surfaceType,
    primary_input: availableInputs[0],
    available_inputs: availableInputs,
    selected: Boolean(tabOrPage.selected),
    last_seen_turn_id: turnId
  };
}

/**
 * Classifies the speech act of a single turn in the conversation history.
 */
function classifyTurnSpeechAct(msg = {}, extractedQuery = null) {
  const role = msg?.role || 'user';
  const text = String(msg?.text || msg?.content || '').trim();
  const norm = normalizeForKb(text);

  if (role === 'user') {
    if (/^(?:he+y+|hi+|hello+|halo+|hai+|salam|aoa)(?:\s+(?:there|bro|friend|halo+|hi+))?$/i.test(norm)) return 'greeting';
    if (/^(?:(?:what|wat)\s+(?:can\s+(?:you|u)|(?:you|u)\s+can)\s+(?:do|help)|can\s+(?:you|u)\s+do|what\s+(?:you|u)\s+do|what\s+are\s+your\s+(?:capabilities|skills))$/i.test(norm)) return 'capability_inquiry';
    if (extractedQuery) return 'web_research_query';
    if (/\b(?:that|same|this|previous)\s+(?:query|search|topic)\b/i.test(norm) || /\b(?:google\s+search\s+(?:bar|box)|search\s+(?:bar|box))\b/i.test(norm)) return 'deictic_browser_input_request';
    if (/\b(?:open|new)\s+(?:a\s+|an\s+|empty\s+|blank\s+)?(?:browser\s+)?tab\b/i.test(norm)) return 'browser_tab_open';
    if (/^(?:ok(?:ay)?|hm+\s*ok(?:ay)?|oh+\s*i\s*see|i\s*see|got\s+it|understood|wow+|wah+|nice|cool|great|hm+|uh+|ah+|\?+|what'?s?)$/i.test(norm)) return 'backchannel_or_reaction';
    return 'user_instruction_or_question';
  }

  if (msg?.execution_receipt?.executed) return 'executed_task_receipt';
  if (msg?.search?.used || (Array.isArray(msg?.sources) && msg.sources.length > 0)) return 'web_research_synthesis';
  return 'assistant_reply';
}

/**
 * Builds the complete, unified Turn Memory Graph across the conversation history
 * and live browser/disk controller state.
 */
function buildTurnMemoryGraph(history = [], capturedBrowser = null, extraStoreState = {}) {
  const messages = Array.isArray(history) ? history : [];
  const totalTurns = messages.length;
  const nodes = [];
  const queryStack = [];
  const surfaceMap = new Map();
  const entityMap = new Map();
  const artifactMap = new Map();

  const registerQuery = (qObj, turnId) => {
    if (!qObj || !qObj.raw_query) return;
    const rawQ = String(qObj.raw_query).trim();
    const cleanQ = String(qObj.clean_query || polishSearchTerms(rawQ) || rawQ).trim();
    if (!rawQ || isBareMetaOrPronounQuery(rawQ) || isBareMetaOrPronounQuery(cleanQ) || /^(?:that\s+query|the\s+same\s+query|same\s+query|it|this|(?:try\s+to\s+)?search\s+(?:on|in)\s+(?:the\s+)?(?:open(?:ed)?\s+|opend\s+)?browser(?:\s+tab)?)$/i.test(rawQ)) return;
    const key = cleanQ.toLowerCase();
    const existingIdx = queryStack.findIndex(item => item.clean_query.toLowerCase() === key);
    const entry = {
      id: `q_turn_${turnId}`,
      turn_id: turnId,
      turns_ago: Math.max(0, totalTurns - turnId),
      raw_query: rawQ,
      clean_query: cleanQ,
      channel: qObj.channel || 'chat_web_search',
      entities: Array.isArray(qObj.entities) ? qObj.entities : [],
      sources: Array.isArray(qObj.sources) ? qObj.sources.slice(0, 8) : [],
      summary_excerpt: String(qObj.summary_excerpt || '').slice(0, 400)
    };
    if (existingIdx !== -1) {
      const prev = queryStack[existingIdx];
      entry.raw_query = prev.raw_query.length >= rawQ.length ? prev.raw_query : rawQ;
      if (!entry.sources.length && prev.sources.length) entry.sources = prev.sources;
      if (!entry.entities.length && prev.entities.length) entry.entities = prev.entities;
      if (!entry.summary_excerpt && prev.summary_excerpt) entry.summary_excerpt = prev.summary_excerpt;
      queryStack.splice(existingIdx, 1);
    }
    queryStack.unshift(entry);
  };

  const registerSurface = (surf, turnId) => {
    if (!surf || !surf.url) return;
    const descriptor = surf.surface_type ? surf : classifyBrowserSurface(surf, turnId);
    if (!descriptor) return;
    descriptor.turns_ago = Math.max(0, totalTurns - (descriptor.last_seen_turn_id || turnId));
    surfaceMap.set(descriptor.host || descriptor.url, descriptor);
  };

  for (let idx = 0; idx < messages.length; idx++) {
    const m = messages[idx];
    if (!m || typeof m !== 'object') continue;
    const turnId = idx + 1;
    const text = String(m.text || m.content || '').trim();
    const norm = normalizeForKb(text);
    const userExtractedQ = m.role === 'user' ? extractUserSearchTopicFromTurn(text) : null;
    const speechAct = classifyTurnSpeechAct(m, userExtractedQ);

    const turnQueries = [];
    if (userExtractedQ) {
      turnQueries.push({ ...userExtractedQ, channel: 'user_prompt' });
      registerQuery({ ...userExtractedQ, channel: 'user_prompt' }, turnId);
    }
    const turnEntities = m.role === 'assistant' ? extractEntitiesFromTurn(text, m.sources) : [];
    if (m.role === 'assistant') {
      for (const ent of turnEntities) {
        entityMap.set(ent.name.toLowerCase(), { ...ent, turn_id: turnId, turns_ago: Math.max(0, totalTurns - turnId) });
      }
    }
    let browserReceiptQuery = '';
    if (m.role === 'assistant') {
      const mBrowserQuoted = /I\s+searched\s+(?:in\s+the\s+browser\s+)?for\s+"([^"]{3,160})"/i.exec(text);
      if (mBrowserQuoted && mBrowserQuoted[1]) browserReceiptQuery = mBrowserQuoted[1].trim();
      const rUrl = m.execution_receipt?.page_ref?.url || m.execution_receipt?.url || '';
      if (!browserReceiptQuery && rUrl && /[?&]q=([^&]+)/i.test(rUrl)) {
        try { browserReceiptQuery = decodeURIComponent(new URL(rUrl).searchParams.get('q') || '').trim(); } catch {}
      }
    }
    if (m.role === 'assistant' && (m.search?.query || browserReceiptQuery || (Array.isArray(m.sources) && m.sources.length))) {
      const qStr = String(m.search?.query || browserReceiptQuery || queryStack[0]?.raw_query || '').trim();
      if (qStr) {
        const qEntry = {
          raw_query: queryStack[0]?.turn_id === turnId - 1 ? queryStack[0].raw_query : qStr,
          clean_query: polishSearchTerms(qStr) || qStr,
          channel: 'chat_web_search',
          entities: turnEntities,
          sources: m.sources || [],
          summary_excerpt: text.slice(0, 360)
        };
        turnQueries.push(qEntry);
        registerQuery(qEntry, turnId);
      }
    }

    // Track browser tabs opened or observed in assistant execution receipts or text
    const turnSurfaces = [];
    if (m.role === 'assistant') {
      if (/I opened a new browser tab\s*\((?:(?:\*\*\[)?Google(?:\]\([^)]+\)\*\*)?)\)/i.test(text) || /opened\s+\*\*\[Google\]\(https?:\/\/(?:www\.)?google\.com\/?\)\*\*/i.test(text)) {
        const gSurf = classifyBrowserSurface({ id: '1', url: 'https://www.google.com', title: 'Google', selected: true }, turnId);
        if (gSurf) {
          turnSurfaces.push(gSurf);
          registerSurface(gSurf, turnId);
        }
      }
      const receiptUrl = m.execution_receipt?.page_ref?.url || m.execution_receipt?.url;
      if (receiptUrl) {
        const rSurf = classifyBrowserSurface({
          id: m.execution_receipt?.page_ref?.tab_id || '1',
          url: receiptUrl,
          title: m.execution_receipt?.page_ref?.title || 'Browser Tab',
          selected: true
        }, turnId);
        if (rSurf) {
          turnSurfaces.push(rSurf);
          registerSurface(rSurf, turnId);
        }
      }
    }

    nodes.push({
      turn_id: turnId,
      turns_ago: Math.max(0, totalTurns - turnId),
      role: m.role || 'user',
      raw_text: text.slice(0, 600),
      normalized_text: norm.slice(0, 300),
      speech_act: speechAct,
      extracted_queries: turnQueries,
      browser_surfaces: turnSurfaces
    });
  }

  // Merge live capturedBrowser state (live_tabs, tab_memory, pages, last_task, last_search, artifacts)
  if (capturedBrowser && typeof capturedBrowser === 'object') {
    const browserTabs = [
      ...(Array.isArray(capturedBrowser.live_tabs) ? capturedBrowser.live_tabs : []),
      ...(Array.isArray(capturedBrowser.tab_memory) ? capturedBrowser.tab_memory : []),
      ...(Array.isArray(capturedBrowser.pages) ? capturedBrowser.pages : [])
    ];
    for (const t of browserTabs) {
      registerSurface(t, totalTurns || 1);
    }
    if (capturedBrowser.last_task?.page_ref?.url) {
      registerSurface({
        id: capturedBrowser.last_task.page_ref.tab_id || '1',
        url: capturedBrowser.last_task.page_ref.url,
        title: capturedBrowser.last_task.page_ref.title || 'Active Tab',
        selected: true
      }, totalTurns || 1);
    }
    if (Array.isArray(capturedBrowser.last_task?.opened_hosts)) {
      for (const h of capturedBrowser.last_task.opened_hosts) {
        if (h && !surfaceMap.has(String(h).replace(/^www\./, ''))) {
          registerSurface({ id: '1', url: `https://${h}`, title: h.includes('google') ? 'Google' : h, selected: true }, totalTurns || 1);
        }
      }
    }
    const browserSearchQ = capturedBrowser.last_search?.query || capturedBrowser.last_task?.search_query;
    if (browserSearchQ && !queryStack.some(q => q.clean_query.toLowerCase() === String(browserSearchQ).toLowerCase())) {
      registerQuery({
        raw_query: browserSearchQ,
        clean_query: polishSearchTerms(browserSearchQ) || browserSearchQ,
        channel: 'browser_search'
      }, totalTurns || 1);
    }
    if (Array.isArray(capturedBrowser.artifacts)) {
      for (const art of capturedBrowser.artifacts) {
        if (art?.path || art?.filename) {
          const key = String(art.path || art.filename);
          artifactMap.set(key, {
            filename: art.filename || key.split(/[\\/]/).pop(),
            path: art.path || key,
            bytes: art.bytes || 0
          });
        }
      }
    }
  }

  // Also merge priorEvidence from store if queryStack is empty
  if (Array.isArray(extraStoreState?.evidence)) {
    for (const ev of extraStoreState.evidence) {
      if (ev?.query) {
        registerQuery({
          raw_query: ev.query,
          clean_query: polishSearchTerms(ev.query) || ev.query,
          channel: 'evidence_ledger',
          sources: ev.sources || [],
          summary_excerpt: ev.summary || ''
        }, Math.max(1, totalTurns - 1));
      }
    }
  }

  const surfaceStack = [...surfaceMap.values()].sort((a, b) => (a.turns_ago || 0) - (b.turns_ago || 0));
  const entityStack = [...entityMap.values()].sort((a, b) => (a.turns_ago || 0) - (b.turns_ago || 0));
  const artifactStack = [...artifactMap.values()];

  // Pre-compute Anticipated Next Intents from active cross-channel resources
  const anticipatedNextIntents = [];
  const primaryQuery = queryStack[0] || null;
  const searchBarSurface = surfaceStack.find(s => s.surface_type === 'search_engine_home' || s.surface_type === 'search_results_page') || surfaceStack[0] || null;

  if (primaryQuery) {
    const targetSurface = searchBarSurface || {
      tab_id: '1',
      url: 'https://www.google.com',
      host: 'google.com',
      title: 'Google',
      surface_type: 'search_engine_home',
      primary_input: 'search box',
      available_inputs: ['search box', 'google search bar']
    };
    const hasOpenSearchTab = Boolean(searchBarSurface);
    anticipatedNextIntents.push({
      id: 'H_TYPE_QUERY_IN_BROWSER_BAR',
      kind: 'deictic_browser_search',
      description: `Type the active query "${primaryQuery.raw_query}" into the ${targetSurface.title || 'Google'} search bar and press Enter`,
      bound_query: primaryQuery.raw_query,
      bound_clean_query: primaryQuery.clean_query,
      bound_surface: targetSurface,
      has_open_search_tab: hasOpenSearchTab,
      prior_probability: hasOpenSearchTab ? 0.94 : 0.82,
      compiled_plan: hasOpenSearchTab
        ? {
            kind: 'sequence',
            resolvedFromMemoryGraph: true,
            boundQuery: primaryQuery.raw_query,
            boundSurface: targetSurface.title || 'Google',
            steps: [
              { action: 'fill', target: 'search box', text: primaryQuery.raw_query },
              { action: 'key', key: 'Enter' }
            ],
            read: true
          }
        : {
            kind: 'read',
            resolvedFromMemoryGraph: true,
            boundQuery: primaryQuery.raw_query,
            url: 'https://www.google.com/search?q=' + encodeURIComponent(primaryQuery.clean_query) + '&hl=en'
          }
    });

    anticipatedNextIntents.push({
      id: 'H_EXPORT_RESEARCH_TO_OFFICE',
      kind: 'deictic_office_export',
      description: `Create a structured Word (.docx), PDF (.pdf), or Excel (.xlsx) document covering "${primaryQuery.raw_query}"`,
      bound_query: primaryQuery.raw_query,
      bound_entities: primaryQuery.entities,
      prior_probability: 0.85
    });

    if (Array.isArray(primaryQuery.sources) && primaryQuery.sources.length > 0) {
      anticipatedNextIntents.push({
        id: 'H_OPEN_CITED_SOURCE',
        kind: 'deictic_source_open',
        description: `Open one of the ${primaryQuery.sources.length} cited web sources for "${primaryQuery.raw_query}" in the browser`,
        bound_sources: primaryQuery.sources,
        prior_probability: 0.78
      });
    }
  }

  let noLinksConstraint = false;
  for (const m of messages.slice(-6)) {
    if (m?.role !== 'user') continue;
    const ut = String(m.text || m.content || '');
    if (/\b(?:don'?t|do\s+not|no|without|stop\s+giving|skip(?:\s+the)?)\s+(?:give\s+(?:me\s+)?|show\s+(?:me\s+)?|include\s+|send\s+(?:me\s+)?)?(?:any\s+|the\s+)?(?:links?|urls?)\b/i.test(ut)) {
      noLinksConstraint = true;
    } else if (/\b(?:provide|give|share|show|send|include)\s+(?:me\s+)?(?:the\s+|all\s+|those\s+)?(?:links?|urls?)\b/i.test(ut)) {
      noLinksConstraint = false;
    }
  }
  return {
    total_turns: totalTurns,
    last_turn: nodes.at(-1) || null,
    nodes: nodes.slice(-20),
    queryStack,
    surfaceStack,
    entityStack,
    artifactStack,
    activeConstraints: { no_links: noLinksConstraint },
    anticipatedNextIntents
  };
}

/**
 * Formats a compact, token-efficient summary of the Turn Memory Graph
 * for injection into the LLM's system/deliberation prompt.
 */
function formatTurnMemoryGraphBrief(graph) {
  if (!graph) return '';
  const parts = [];
  if (graph.queryStack?.length) {
    const q = graph.queryStack[0];
    parts.push(`Active query: "${q.raw_query}"`);
  }
  if (graph.surfaceStack?.length) {
    const s = graph.surfaceStack[0];
    parts.push(`Tab: ${s.title} (${s.url})`);
  }
  if (graph.artifactStack?.length) {
    parts.push(`Files: ${graph.artifactStack.map(a => a.filename).join(', ')}`);
  }
  if (!parts.length) return '';
  return `\n[Live Turn Memory Graph] ${parts.join(' | ')}`;
}

module.exports = {
  extractUserSearchTopicFromTurn,
  extractEntitiesFromTurn,
  classifyBrowserSurface,
  classifyTurnSpeechAct,
  buildTurnMemoryGraph,
  formatTurnMemoryGraphBrief
};
