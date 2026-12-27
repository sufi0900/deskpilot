const { polishNaturalSearchQuery } = require('./web-search.cjs');
'use strict';

/**
 * Phase 15B: 100-Point Multi-Hypothesis Scoring Engine & Deictic Action Compiler
 * (`desktop/conversation-core/hypothesis-scorer.cjs`)
 *
 * Replaces blind regex guessing and static revisit strings with a deterministic
 * 5-signal mathematical scoring model over the Unified Turn Memory Graph:
 *
 *   Score(H) = S_type (0..30) + S_recency (0..25) + S_affordance (0..20)
 *            + S_expectation (0..15) + S_lexical (0..10)   [Total: 0..100]
 *
 * Decision Thresholds:
 *   - Score >= 70: Auto-Execute immediately with bound parameters from TurnMemoryGraph.
 *   - 45 <= Score < 70: Grounded Best-Guess Confirmation naming the exact candidate.
 *   - Score < 45: Pass through to standard routing.
 */

const { normalizeForKb, isBareMetaOrPronounQuery } = require('./intent-kb.cjs');
const { buildTurnMemoryGraph } = require('./turn-memory-graph.cjs');

/**
 * Extracts deictic pointers, target surfaces, and action verbs from casual user input
 * (even when prepositions like "in"/"on" are omitted, e.g. "try to type that query google search bar",
 * "now search the same query on manaul google browser", "try to search on the browser",
 * "search on the opend browser tab", "can't you have ability to open the browser and search the query by urself").
 */
function extractDeicticSignals(text = '') {
  const raw = String(text || '').trim();
  const norm = normalizeForKb(raw);

  // 1. Deictic / Anaphoric Referent Pointers
  const refersToQuery = /\b(?:(?:that|this|the\s+same|same|previous|last|earlier|above|our|my|recent|the)\s+(?:query|search(?:\s+query|\s+topic|\s+term)?|topic|question|prompt|thing|one)|(?:type|search|enter|put|try)\s+(?:it|that|this|the\s+same|the\s+query)\b)/i.test(norm) ||
    /\b(?:same\s+query|that\s+query|this\s+query|previous\s+query|the\s+query)\b/i.test(raw);

  const refersToEntitiesOrFindings = /\b(?:(?:those|these|that|the\s+same|same|above|recent)\s+(?:models?|results?|findings?|items?|tools?|updates?|details?|info(?:rmation)?|summary)|them)\b/i.test(norm);

  // 2. Target UI Surface Pointers
  const targetsBrowserSearchBar = /\b(?:(?:new\s+|fresh\s+|manual\s+|manaul\s+|open\s+|opened\s+|opend\s+)?(?:google|bing|duckduckgo)\s+(?:search|browser)(?:\s+(?:bar|box|field|input|tab|page))?|search\s+(?:bar|box|field|input)|(?:in|on|into|inside|to|using)\s+(?:the\s+|that\s+|my\s+|a\s+|an\s+|new\s+|fresh\s+|another\s+|open\s+|opened\s+|opend\s+|manual\s+|manaul\s+)*(?:(?:google|bing|duckduckgo)\s+)?(?:google|bing|duckduckgo|browser|tab)(?:\s+(?:search\s+)?(?:bar|box|field|input|tab|page|browser))?|open\s+(?:the\s+|a\s+)?browser\s+and\s+search)\b/i.test(norm) ||
    /\b(?:google|bing|duckduckgo)\s+(?:bar|box|input|browser)\b/i.test(norm);

  const explicitSearchEngine = /\bbing\b/i.test(norm)
    ? 'bing'
    : /\bduckduckgo\b/i.test(norm)
      ? 'duckduckgo'
      : 'google';

  const targetsOfficeDoc = /\b(?:word(?:\s+doc(?:ument)?)?|ms\s+doc(?:ument)?|microsoft\s+doc(?:ument)?|\.docx|excel(?:\s+sheet|\s+spreadsheet)?|\.xlsx|pdf(?:\s+doc(?:ument)?|\s+file)?|\.pdf|powerpoint|presentation|\.pptx)\b/i.test(norm);

  // 3. Action Verbs (including "try", "try to type", "try to search", "put", "enter", "search")
  const hasInputOrSearchVerb = /\b(?:try(?:\s+to)?(?:\s+(?:type|search|enter|put|run|write|input|use))?|type|enter|put|paste|write|input|search|run|fill)\b/i.test(norm);
  const hasExportOrCreateVerb = /\b(?:create|make|save|write|put|export|organize|compile|build|turn\s+into)\b/i.test(norm);

  // 4. Check if the user supplied a brand-new literal topic rather than a deictic or bare browser-search reference
  const strippedAction = norm
    .replace(/^(?:(?:now|ok|okay|please|plz|hey|so|then|just|(?:can|could|cannot|can\s+not|do\s+not)\s+(?:you|u)(?:\s+have\s+(?:the\s+)?ability\s+to)?)\s+)+/i, '')
    .replace(/^(?:open\s+(?:the\s+|a\s+)?browser(?:\s+tab)?\s+and\s+)?(?:try(?:\s+to)?\s+)?(?:type|enter|put|paste|write|input|search|run|try)(?:\s+for)?\s*/i, '')
    .replace(/\s*(?:in|on|into|inside|to|using)?\s*(?:the\s+|that\s+|a\s+|an\s+|open\s+|opened\s+|opend\s+|manual\s+|manaul\s+)*(?:(?:google|bing|duckduckgo)\s+)?(?:search\s+)?(?:bar|box|field|input|tab|browser(?:\s+tab)?|google\s+(?:search(?:\s+bar|\s+box)?|browser))(?:\s+by\s+(?:yourself|urself)|\s+for\s+me)*\s*$/i, '')
    .replace(/\bby\s+(?:yourself|urself)\b/gi, '')
    .trim();

  const isNegatedCommand = /\b(?:don'?t|do\s+not|never|stop|cancel|without)\b/i.test(raw) && !/^\s*(?:can'?t|cannot|don'?t)\s+(?:you|u)\b/i.test(raw);
  const refersToTypedFieldDraft = /\b(?:typed|pasted|entered|existing)\s+(?:input|text|words|draft|msg|message|field)\b/i.test(norm);

  const isPureDeicticPhrase = !isNegatedCommand && !refersToTypedFieldDraft && (
    !strippedAction ||
    isBareMetaOrPronounQuery(strippedAction) ||
    /^(?:that|this|it|the\s+same|(?:that|this|the\s+same|same|previous|last|earlier|our|my|the)\s+(?:query|search(?:\s+query)?|topic|question|thing|one))$/i.test(strippedAction)
  );

  return {
    raw,
    norm,
    refersToQuery: !isNegatedCommand && !refersToTypedFieldDraft && (refersToQuery || (targetsBrowserSearchBar && hasInputOrSearchVerb && isPureDeicticPhrase)),
    refersToEntitiesOrFindings,
    targetsBrowserSearchBar,
    explicitSearchEngine,
    targetsOfficeDoc,
    hasInputOrSearchVerb,
    hasExportOrCreateVerb,
    strippedAction,
    isPureDeicticPhrase
  };
}

/**
 * Evaluates candidate hypotheses against the TurnMemoryGraph using the 100-point formula:
 *   Score = S_type (0..30) + S_recency (0..25) + S_affordance (0..20) + S_expectation (0..15) + S_lexical (0..10)
 */
function scoreAndResolveDeicticIntent(text = '', history = [], memoryContext = {}) {
  const signals = extractDeicticSignals(text);
  const graph = memoryContext?.turnMemoryGraph || buildTurnMemoryGraph(history, memoryContext?.packet || null);
  const hypotheses = [];

  const primaryQuery = graph?.queryStack?.[0] || null;
  const searchSurface = graph?.surfaceStack?.find(s =>
    s.surface_type === 'search_engine_home' ||
    s.surface_type === 'search_results_page' ||
    /google|bing|duckduckgo/i.test(s.host || '')
  ) || graph?.surfaceStack?.[0] || null;

  // Hypothesis 1: Deictic Browser Search Bar Input ("try to type that query google search bar", "now search the same query on manaul google browser", "try to search on the browser", "search on the opend browser tab")
  if (signals.targetsBrowserSearchBar && (signals.refersToQuery || (signals.hasInputOrSearchVerb && signals.isPureDeicticPhrase))) {
    const sType = (primaryQuery ? 18 : 0) + (signals.refersToQuery ? 12 : 6);
    const turnsAgo = primaryQuery ? Math.max(0, Number(primaryQuery.turns_ago) || 0) : 10;
    const sRecency = primaryQuery ? Math.round(25 * Math.pow(0.88, turnsAgo)) : 0;
    const sAffordance = (signals.hasInputOrSearchVerb && signals.targetsBrowserSearchBar) ? 20 : 12;
    const hasExpected = Boolean(graph?.anticipatedNextIntents?.some(h => h.id === 'H_TYPE_QUERY_IN_BROWSER_BAR'));
    const sExpectation = hasExpected ? 15 : (primaryQuery && searchSurface ? 12 : 8);

    let lexicalHits = 0;
    for (const tok of ['google', 'search', 'bar', 'box', 'query', 'same', 'type', 'try', 'browser', 'tab', 'open', 'opened']) {
      if (signals.norm.includes(tok)) lexicalHits += 2;
    }
    const sLexical = Math.min(10, lexicalHits);
    const totalScore = sType + sRecency + sAffordance + sExpectation + sLexical;

    if (primaryQuery) {
      const engineBase = signals.explicitSearchEngine === 'bing'
        ? 'https://www.bing.com/search?q='
        : signals.explicitSearchEngine === 'duckduckgo'
          ? 'https://html.duckduckgo.com/html/?q='
          : 'https://www.google.com/search?q=';
      const polishedQuery = polishNaturalSearchQuery(primaryQuery.raw_query || primaryQuery.clean_query) || primaryQuery.clean_query || primaryQuery.raw_query;
      const fallbackSearchUrl = engineBase + encodeURIComponent(polishedQuery) + (engineBase.includes('google.com') ? '&hl=en' : '');
      const wantsNewSearchBar = /\b(?:new|fresh|another|manual|manaul)\s+(?:google|bing|duckduckgo|browser|search)\b/i.test(signals.norm);
      const hasOpenSearchEngineTab = Boolean(!wantsNewSearchBar && searchSurface && /google|bing|duckduckgo/i.test(searchSurface.host || ''));

      const compiledPlan = hasOpenSearchEngineTab
        ? {
            kind: 'sequence',
            resolvedFromMemoryGraph: true,
            hypothesisId: 'H_DEICTIC_BROWSER_SEARCH_BAR',
            hypothesisScore: totalScore,
            boundQuery: primaryQuery.raw_query,
            boundCleanQuery: polishedQuery,
            boundSurface: searchSurface.title || 'Google',
            fallbackSearchUrl,
            steps: [
              {
                action: 'fill',
                target: 'search box',
                text: polishedQuery,
                rawUserQuery: primaryQuery.raw_query,
                fallbackSearchUrl
              },
              {
                action: 'key',
                key: 'Enter'
              }
            ],
            read: true
          }
        : {
            kind: 'read',
            resolvedFromMemoryGraph: true,
            hypothesisId: 'H_DEICTIC_BROWSER_SEARCH_BAR',
            hypothesisScore: totalScore,
            boundQuery: primaryQuery.raw_query,
            boundCleanQuery: polishedQuery,
            url: fallbackSearchUrl
          };

      hypotheses.push({
        id: 'H_DEICTIC_BROWSER_SEARCH_BAR',
        score: totalScore,
        breakdown: { sType, sRecency, sAffordance, sExpectation, sLexical },
        boundQuery: primaryQuery.raw_query,
        boundCleanQuery: primaryQuery.clean_query,
        boundSurface: searchSurface?.title || 'Google',
        compiledPlan,
        confirmationPrompt: `Would you like me to type **"${primaryQuery.raw_query}"** into your open ${searchSurface?.title || 'Google'} search bar and run the search right now?`
      });
    }
  }

  hypotheses.sort((a, b) => b.score - a.score);
  const top = hypotheses[0] || null;
  if (!top) {
    return {
      matched: false,
      confidenceTier: 'none',
      topHypothesis: null,
      allHypotheses: [],
      compiledPlan: null,
      confirmationPrompt: null
    };
  }

  const confidenceTier = top.score >= 70
    ? 'auto_execute'
    : top.score >= 45
      ? 'confirm_best_guess'
      : 'none';

  return {
    matched: confidenceTier !== 'none',
    confidenceTier,
    topHypothesis: top,
    allHypotheses: hypotheses,
    compiledPlan: confidenceTier === 'auto_execute' ? top.compiledPlan : null,
    confirmationPrompt: top.confirmationPrompt
  };
}

/**
 * Replaces the legacy static string ("Which page or step from the last task do you want me to revisit?")
 * with a dynamic, rotating, context-grounded clarification naming the actual active query and tab.
 */
function buildDynamicContextualClarification(text = '', history = [], packet = null) {
  const graph = buildTurnMemoryGraph(history, packet);
  const latestQuery = graph?.queryStack?.[0]?.raw_query || '';
  const latestSurface = graph?.surfaceStack?.[0]?.title || packet?.last_task?.page_ref?.title || '';
  const seed = (Array.isArray(history) ? history.length : 0) + String(text || '').length;

  if (latestQuery && latestSurface) {
    const variants = [
      `Would you like me to search for **"${latestQuery}"** in your open **${latestSurface}** tab, or is there a different step you want me to run?`,
      `I have your **${latestSurface}** tab open and our recent topic **"${latestQuery}"** ready—should I type that query into **${latestSurface}** right now, or do something else?`,
      `Just to make sure I run the exact step you want: should I enter **"${latestQuery}"** into the open **${latestSurface}** tab, or check another page?`
    ];
    return variants[seed % variants.length];
  }

  if (latestQuery) {
    const variants = [
      `Are you referring to our recent search on **"${latestQuery}"**? Tell me if you'd like me to run it in a browser tab or save the findings to a document!`,
      `Should I open a browser tab and search for **"${latestQuery}"**, or did you have a different query in mind?`
    ];
    return variants[seed % variants.length];
  }

  if (latestSurface) {
    const variants = [
      `We still have **${latestSurface}** open in the browser—what would you like me to type, click, or read on that tab?`,
      `Should I interact with the open **${latestSurface}** tab, or open a new website for you?`
    ];
    return variants[seed % variants.length];
  }

  const fallbacks = [
    "Tell me which search query or website you'd like me to try in the browser, and I'll run it right away!",
    "Which search topic or browser tab should I use for this step? Give me the keyword or site name and I'll jump right on it."
  ];
  return fallbacks[seed % fallbacks.length];
}

module.exports = {
  extractDeicticSignals,
  scoreAndResolveDeicticIntent,
  buildDynamicContextualClarification
};
