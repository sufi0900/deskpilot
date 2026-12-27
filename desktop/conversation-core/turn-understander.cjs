// Phase 2 (v0.83.0 Deep Overhaul + v4.0.0 Phase 1 RX 580 Constant num_ctx: 4096 Lock & GBNF Router):
// Combines fast deterministic semantic distillation + TurnMemoryGraph deictic binding
// with a bounded LLM JSON pre-pass (understandTurnWithLLM) locked to num_ctx: 4096 and keep_alive: '30m'
// so Ollama never reloads the 9B model in RX 580 8GB VRAM.

const { buildTurnMemoryGraph } = require('./turn-memory-graph.cjs');
const { extractLinksFromHistory } = require('./task-controller.cjs');
const { buildSearchQuery, decomposeSearchQuery, polishNaturalSearchQuery, shouldSearchWeb } = require('./web-search.cjs');
const { isBareMediaCapabilityQuestion } = require('./durable-work.cjs');
const {
  isGreetingTurn,
  isReciprocalCheckIn,
  isUserAskingForRecommendation,
  isNextStepInquiry,
  isUnrequestedActionComplaint,
  isDuplicateTabComplaint,
  isCloseTabCommand,
  isCloseDuplicateTabsCommand,
  isOpenNewTabCommand,
  isBareBrowserCapabilityQuestion,
  isTruncatedOrFullCapabilityInquiry
} = require('./intent-kb.cjs');
const { finalAnswer } = require('./final-answer.cjs');

const UNDERSTAND_TURN_SCHEMA = {
  type: 'object',
  properties: {
    intent_class: {
      type: 'string',
      enum: [
        'social_or_backchannel',
        'capability_or_boundary',
        'deictic_browser_action',
        'comparative_web_research',
        'live_web_research',
        'action_complaint_or_correction',
        'general_knowledge_or_followup'
      ]
    },
    clean_search_query: { type: 'string' },
    sub_queries: { type: 'array', items: { type: 'string' } },
    bound_deictic_query: { type: 'string' },
    bound_deictic_urls: { type: 'array', items: { type: 'string' } },
    target_artifact_format: {
      type: 'string',
      enum: ['none', 'pdf', 'docx', 'xlsx', 'pptx', 'txt', 'md']
    },
    confidence: { type: 'number' }
  },
  required: ['intent_class', 'clean_search_query', 'sub_queries', 'confidence'],
  additionalProperties: false
};

// v4.0.0 Phase 1 (Report #04): GBNF JSON-Schema Constrained Router for Ambiguous Conversation vs. Single-Task vs. Multi-Task DAG Turns
const ROUTER_JSON_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    execution_mode: {
      type: 'string',
      enum: ['direct_conversation', 'web_research', 'single_desktop_skill', 'multi_step_dag']
    },
    requires_pc_or_browser_action: { type: 'boolean' },
    primary_skill_or_tool: { type: 'string' },
    target_drive_or_path: { type: 'string' },
    confidence: { type: 'number' }
  },
  required: ['execution_mode', 'requires_pc_or_browser_action', 'primary_skill_or_tool', 'confidence'],
  additionalProperties: false
});

function detectTargetArtifactFormat(text = '') {
  const s = String(text || '').toLowerCase();
  if (/\bpdf\b/.test(s)) return 'pdf';
  if (/\b(?:docx|word\s+doc(?:ument)?|microsoft\s+doc(?:ument)?|ms\s+doc(?:ument)?)\b/.test(s)) return 'docx';
  if (/\b(?:xlsx|excel|spreadsheet|workbook)\b/.test(s)) return 'xlsx';
  if (/\b(?:pptx|powerpoint|presentation|slide\s+deck)\b/.test(s)) return 'pptx';
  if (/\b(?:markdown|\.md)\b/.test(s)) return 'md';
  if (/\b(?:\.txt|text\s+file|notepad)\b/.test(s)) return 'txt';
  return 'none';
}

function resolveBoundDeicticQuery(text = '', graph = null, history = [], capturedBrowser = null) {
  const s = String(text || '').trim();
  const hasDeicticQueryRef = /\b(?:same\s+(?:query|search|topic|thing|question)|that\s+(?:same\s+)?(?:query|search|topic)|this\s+(?:query|search|topic)|previous\s+(?:query|search|topic)|last\s+(?:query|search|topic))\b/i.test(s);
  if (!hasDeicticQueryRef) return '';
  if (graph?.queryStack?.length) {
    return polishNaturalSearchQuery(graph.queryStack[0].clean_query || graph.queryStack[0].raw_query || '');
  }
  if (capturedBrowser?.last_search?.query) {
    return polishNaturalSearchQuery(capturedBrowser.last_search.query);
  }
  const msgWithSearch = [...(Array.isArray(history) ? history : [])].reverse().find(m => m?.search?.query);
  if (msgWithSearch?.search?.query) {
    return polishNaturalSearchQuery(msgWithSearch.search.query);
  }
  return '';
}

function resolveBoundDeicticUrls(text = '', history = [], capturedBrowser = null) {
  const s = String(text || '').trim();
  const hasMultiRef = /\b(?:each\s+of\s+them|all\s+of\s+them|both\s+of\s+them|those\s+(?:links|websites|sites|sources|results|pages)|these\s+(?:links|websites|sites|sources|results|pages)|all\s+(?:those|these|the)\s+(?:links|websites|sites|sources))\b/i.test(s);
  if (!hasMultiRef) return [];
  const histLinks = extractLinksFromHistory(history);
  if (histLinks.length) {
    return histLinks.map(l => l.url).filter(Boolean).slice(0, 5);
  }
  const pageLinks = Array.isArray(capturedBrowser?.pages?.[0]?.links)
    ? capturedBrowser.pages[0].links.map(l => l.url).filter(Boolean).slice(0, 5)
    : [];
  return pageLinks;
}

function understandTurnDeterministically(text = '', history = [], capturedBrowser = null) {
  const raw = String(text || '').trim();
  const graph = buildTurnMemoryGraph([...(Array.isArray(history) ? history : []), { role: 'user', text: raw }], capturedBrowser);
  const boundQuery = resolveBoundDeicticQuery(raw, graph, history, capturedBrowser);
  const boundUrls = resolveBoundDeicticUrls(raw, history, capturedBrowser);
  const artifactFormat = detectTargetArtifactFormat(raw);

  // Classify intent_class
  let intentClass = 'general_knowledge_or_followup';
  let confidence = 0.88;

  if (isUnrequestedActionComplaint(raw) || isDuplicateTabComplaint(raw)) {
    intentClass = 'action_complaint_or_correction';
    confidence = 0.96;
  } else if (
    isBareMediaCapabilityQuestion(raw) ||
    isBareBrowserCapabilityQuestion(raw) ||
    isTruncatedOrFullCapabilityInquiry(raw)
  ) {
    intentClass = 'capability_or_boundary';
    confidence = 0.95;
  } else if (
    isGreetingTurn(raw) ||
    isReciprocalCheckIn(raw) ||
    isUserAskingForRecommendation(raw) ||
    isNextStepInquiry(raw) ||
    /^(?:hi+|hello+|hey+|ok(?:ay)?|oh+|ah+|hmm+\d*|reall+y|wow+|good|g00d|thanks|thank\s+you|no+|not\s+really)[.!?\s]*$/i.test(raw)
  ) {
    intentClass = 'social_or_backchannel';
    confidence = 0.95;
  } else if (
    boundQuery ||
    boundUrls.length >= 2 ||
    isCloseTabCommand(raw) ||
    isCloseDuplicateTabsCommand(raw) ||
    isOpenNewTabCommand(raw) ||
    /\b(?:on\s+(?:the\s+)?(?:open(?:ed)?|current|active)\s+tab|google\s+search\s+(?:bar|box)|open\s+each\s+of\s+them)\b/i.test(raw)
  ) {
    intentClass = 'deictic_browser_action';
    confidence = 0.94;
  } else {
    const searchDec = shouldSearchWeb(raw, history, 'auto');
    if (searchDec.shouldSearch) {
      const subCheck = decomposeSearchQuery(buildSearchQuery(raw, history));
      intentClass = subCheck.length >= 2 || /\b(?:vs\.?|versus|compare|comparison|strongest|most\s+powerful|communit(?:y|ies))\b/i.test(raw)
        ? 'comparative_web_research'
        : 'live_web_research';
      confidence = 0.92;
    }
  }

  const cleanSearchQuery = boundQuery || (
    (intentClass === 'comparative_web_research' || intentClass === 'live_web_research')
      ? buildSearchQuery(raw, history)
      : polishNaturalSearchQuery(raw)
  );
  const subQueries = (intentClass === 'comparative_web_research' || intentClass === 'live_web_research')
    ? decomposeSearchQuery(cleanSearchQuery)
    : (cleanSearchQuery ? [cleanSearchQuery] : []);

  let rewrittenGoal = null;
  if (intentClass === 'deictic_browser_action') {
    if (boundQuery && /\b(?:search|serach|type|paste|enter|put|try)\b/i.test(raw)) {
      rewrittenGoal = `search on browser for ${boundQuery}`;
    } else if (boundUrls.length >= 2 && artifactFormat !== 'none') {
      rewrittenGoal = `open ${boundUrls.join(' and ')} and save in a ${artifactFormat.toUpperCase()} document`;
    } else if (boundUrls.length >= 2) {
      rewrittenGoal = `open ${boundUrls.join(' and ')}`;
    }
  }

  return {
    raw_text: raw,
    intent_class: intentClass,
    clean_search_query: cleanSearchQuery,
    sub_queries: subQueries,
    bound_deictic_query: boundQuery,
    bound_deictic_urls: boundUrls,
    target_artifact_format: artifactFormat,
    rewritten_goal: rewrittenGoal,
    confidence,
    source: 'deterministic_semantic_frame'
  };
}

async function understandTurnWithLLM({
  text = '',
  history = [],
  capturedBrowser = null,
  fetchImpl = null,
  model = 'qwen3.5:9b-q4_K_M',
  provider = 'ollama',
  numCtx = 4096,
  signal = null
} = {}) {
  const baseFrame = understandTurnDeterministically(text, history, capturedBrowser);
  if (typeof fetchImpl !== 'function' || provider !== 'ollama') {
    return baseFrame;
  }
  const safeNumCtx = Math.min(Number(numCtx) || 4096, 4096);
  const recentTurns = (Array.isArray(history) ? history : []).slice(-4).map(m => ({
    role: m.role,
    text: String(m.text || m.content || '').slice(0, 180)
  }));
  const systemPrompt =
    'You are the Turn-Understanding & Query-Rewrite module for PC Voice Agent. ' +
    'Given recent turns, active deictic state, and the user message, return ONLY valid JSON matching the schema. ' +
    'Fix typos ("comminties"->"communities", "opend"->"opened", "serach"->"search"), strip conversational filler from clean_search_query, ' +
    'and generate 2-3 focused sub_queries when comparing multiple models or tools.';
  const userPayload = JSON.stringify({
    recent_turns: recentTurns,
    bound_deictic_query: baseFrame.bound_deictic_query,
    bound_deictic_urls: baseFrame.bound_deictic_urls,
    user_message: text
  });
  try {
    const timeoutSig = signal ? AbortSignal.any([signal, AbortSignal.timeout(4500)]) : AbortSignal.timeout(4500);
    const res = await fetchImpl('http://127.0.0.1:11434/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: timeoutSig,
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        keep_alive: '30m',
        format: UNDERSTAND_TURN_SCHEMA,
        options: { temperature: 0, num_ctx: safeNumCtx, num_predict: 200 },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPayload }
        ]
      })
    });
    if (!res || !res.ok || typeof res.json !== 'function') return baseFrame;
    const data = await res.json();
    const rawContent = String(data?.message?.content || '').trim();
    const extracted = finalAnswer(rawContent, { implicitClose: true });
    const jsonText = extracted.text || rawContent;
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') return baseFrame;

    const validClasses = new Set(UNDERSTAND_TURN_SCHEMA.properties.intent_class.enum);
    const mergedClass = validClasses.has(parsed.intent_class) ? parsed.intent_class : baseFrame.intent_class;
    const mergedCleanQuery = baseFrame.bound_deictic_query || (
      typeof parsed.clean_search_query === 'string' && parsed.clean_search_query.trim().length >= 3
        ? polishNaturalSearchQuery(parsed.clean_search_query.trim())
        : baseFrame.clean_search_query
    );
    const mergedSubQueries = Array.isArray(parsed.sub_queries) && parsed.sub_queries.filter(q => typeof q === 'string' && q.trim().length >= 3).length
      ? parsed.sub_queries.map(q => polishNaturalSearchQuery(q)).slice(0, 3)
      : baseFrame.sub_queries;

    return {
      ...baseFrame,
      intent_class: mergedClass,
      clean_search_query: mergedCleanQuery,
      sub_queries: mergedSubQueries,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : baseFrame.confidence,
      source: 'llm_structured_prepass'
    };
  } catch {
    return baseFrame;
  }
}

async function routeTurnWithGrammarSchema({
  text = '',
  history = [],
  fetchImpl = null,
  model = 'qwen3.5:9b-q4_K_M',
  numCtx = 4096,
  signal = null
} = {}) {
  const raw = String(text || '').trim();
  const diskMatch = /\b([A-Za-z]:\\[^\s<>",;?!]*)/.exec(raw);
  const defaultRoute = {
    execution_mode: 'direct_conversation',
    requires_pc_or_browser_action: false,
    primary_skill_or_tool: 'none',
    target_drive_or_path: diskMatch ? diskMatch[1] : '',
    confidence: 0.9
  };
  if (!raw || typeof fetchImpl !== 'function') return defaultRoute;
  const safeNumCtx = Math.min(Number(numCtx) || 4096, 4096);
  try {
    const timeoutSig = signal ? AbortSignal.any([signal, AbortSignal.timeout(4000)]) : AbortSignal.timeout(4000);
    const res = await fetchImpl('http://127.0.0.1:11434/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: timeoutSig,
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        keep_alive: '30m',
        format: ROUTER_JSON_SCHEMA,
        options: { temperature: 0, num_ctx: safeNumCtx, num_predict: 128 },
        messages: [
          {
            role: 'system',
            content: 'Classify the user turn into direct_conversation, web_research, single_desktop_skill, or multi_step_dag. Return ONLY JSON matching the schema.'
          },
          {
            role: 'user',
            content: JSON.stringify({
              recent_turns: (Array.isArray(history) ? history : []).slice(-2).map(m => ({ role: m.role, text: String(m.text || m.content || '').slice(0, 140) })),
              user_message: raw
            })
          }
        ]
      })
    });
    if (!res || !res.ok || typeof res.json !== 'function') return defaultRoute;
    const data = await res.json();
    const extracted = finalAnswer(String(data?.message?.content || '').trim(), { implicitClose: true });
    const parsed = JSON.parse(extracted.text || String(data?.message?.content || '{}'));
    if (!parsed || typeof parsed !== 'object') return defaultRoute;
    const validModes = new Set(ROUTER_JSON_SCHEMA.properties.execution_mode.enum);
    return {
      execution_mode: validModes.has(parsed.execution_mode) ? parsed.execution_mode : defaultRoute.execution_mode,
      requires_pc_or_browser_action: Boolean(parsed.requires_pc_or_browser_action),
      primary_skill_or_tool: String(parsed.primary_skill_or_tool || 'none').slice(0, 80),
      target_drive_or_path: String(parsed.target_drive_or_path || defaultRoute.target_drive_or_path || '').slice(0, 240),
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : defaultRoute.confidence
    };
  } catch {
    return defaultRoute;
  }
}

module.exports = {
  UNDERSTAND_TURN_SCHEMA,
  ROUTER_JSON_SCHEMA,
  detectTargetArtifactFormat,
  understandTurnDeterministically,
  understandTurnWithLLM,
  routeTurnWithGrammarSchema
};
