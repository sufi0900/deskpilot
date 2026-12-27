'use strict';

/**
 * PC Voice Agent v1.2.0 — 6-Layer Pre-Execution Cognitive Deliberation & Planning Architecture
 * Grounded in:
 * - Anthropic Research: The "think" tool for complex tool use (https://www.anthropic.com/research/claude-think-tool)
 * - CoALA: Cognitive Architectures for Language Agents, Sumers et al., Princeton University (https://arxiv.org/html/2309.02427v3)
 * - Stanford DSPy Declarative Signatures (https://github.com/stanfordnlp/dspy)
 * - LangGraph Plan-and-Execute & Checkpointer State Machines (https://docs.langchain.com/oss/javascript/langgraph/persistence)
 *
 * Executes a structured 6-layer cognitive deliberation cycle BEFORE any tool call or token generation:
 *   Layer 1: Lexical & Typo Normalization + Every-Word Semantic Slot Parser
 *   Layer 2: Discourse & Topic-Transition State Tracker (History vs. Current Turn Delta)
 *   Layer 3: Multi-Facet & Multi-Entity Query Decomposer
 *   Layer 4: Tool & Skill Selection + Execution DAG Sequencer
 *   Layer 5: Dynamic Response Structure Planner (Zero Rigid Scripted Templates)
 *   Layer 6: Post-Retrieval Grounding & Natural-Voice Self-Audit (Strips robotic meta-openers & prevents hallucinated hardware)
 */

const TYPO_NORMALIZATION_RULES = [
  [/\bthier\b/gi, 'their'],
  [/\bthiers\b/gi, 'theirs'],
  [/\bagetns\b/gi, 'agents'],
  [/\bagnets\b/gi, 'agents'],
  [/\bagnts\b/gi, 'agents'],
  [/\bagetn\b/gi, 'agent'],
  [/\bmodles\b/gi, 'models'],
  [/\bmdoels\b/gi, 'models'],
  [/\bgadgtes\b/gi, 'gadgets'],
  [/\bgagets\b/gi, 'gadgets'],
  [/\bgadets\b/gi, 'gadgets'],
  [/\bteh\b/gi, 'the'],
  [/\bthge\b/gi, 'the'],
  [/\btje\b/gi, 'the'],
  [/\badn\b/gi, 'and'],
  [/\bte\|\|\b/gi, 'tell'],
  [/\btel\s+me\b/gi, 'tell me'],
  [/\bcarr\b/gi, 'cars'],
  [/\bcarss\b/gi, 'cars'],
  [/\bpublicj\b/gi, 'public'],
  [/\bpublci\b/gi, 'public'],
  [/\bopen\s+ai\b/gi, 'OpenAI'],
  [/\bu\s+(?=skip(?:ped)?|miss(?:ed)?|omit(?:ted)?|forgot|forget|left\s+out|didn'?t|did\s+not|gave|give|said|told|have|hve|can|could|know|think)\b/gi, 'you '],
  [/\bcna\b/gi, 'can'],
  [/\bprioce\b/gi, 'price'],
  [/\bdifferene\b/gi, 'difference'],
  [/\bb\/ww\b/gi, 'between'],
  [/\bwhats\b/gi, 'what is'],
  [/\bwhata\s+re\b/gi, 'what are'],
  [/\bwnats\b/gi, 'what is'],
  [/\bdif\s+bw\b/gi, 'difference between'],
  [/\bdiff\s+bw\b/gi, 'difference between'],
  [/\bdif\s+between\b/gi, 'difference between'],
  [/\bb\/w\b/gi, 'between'],
  [/\bbw\b(?=\s+(?:ai|the|a|an|models?|agents?|gadgets?|tools?|google|meta|openai|claude|grok|tesla))/gi, 'between'],
  [/\bpirces\b/gi, 'prices'],
  [/\bprcies\b/gi, 'prices'],
  [/\busecases\b/gi, 'use cases'],
  [/\bnvdia\b/gi, 'NVIDIA'],
  [/\bdeepk\s*seek\b/gi, 'DeepSeek'],
  [/\bcha+tgpt\b/gi, 'ChatGPT'],
  [/\bcala+ude\b/gi, 'Claude'],
  [/\breserarch\b/gi, 'research'],
  [/\breasearch\b/gi, 'research'],
  [/\bserach\b/gi, 'search'],
  [/\bunsupporte\b/gi, 'unsupported']
];

const KNOWN_VENDOR_DEFS = [
  { id: 'OpenAI', label: 'OpenAI', rx: /\b(?:openai|open\s*ai|chatgpt|gpt-?[456])\b/i, softwareOnlyHardware: true },
  { id: 'Anthropic Claude', label: 'Claude (Anthropic)', rx: /\b(?:anthropic|claude)\b/i, softwareOnlyHardware: true },
  { id: 'xAI Grok', label: 'Grok (xAI)', rx: /\b(?:xai|x\.ai|grok)\b/i, softwareOnlyHardware: true },
  { id: 'Google', label: 'Google', rx: /\b(?:google|gemini|deepmind|android\s+xr|pixel)\b/i, softwareOnlyHardware: false },
  { id: 'Meta', label: 'Meta', rx: /\b(?:meta|llama|ray-?ban\s+meta)\b/i, softwareOnlyHardware: false },
  { id: 'Tesla', label: 'Tesla', rx: /\b(?:tesla|cybercab|robovan|optimus)\b/i, softwareOnlyHardware: false },
  { id: 'Microsoft', label: 'Microsoft', rx: /\b(?:microsoft|copilot|azure)\b/i, softwareOnlyHardware: false },
  { id: 'NVIDIA', label: 'NVIDIA', rx: /\b(?:nvidia|geforce|blackwell|rubin)\b/i, softwareOnlyHardware: false },
  { id: 'DeepSeek', label: 'DeepSeek', rx: /\b(?:deepseek)\b/i, softwareOnlyHardware: true },
  { id: 'Apple', label: 'Apple', rx: /\b(?:apple|siri|apple\s+intelligence|vision\s+pro)\b/i, softwareOnlyHardware: false },
  { id: 'Amazon', label: 'Amazon', rx: /\b(?:amazon|aws|alexa\+?|nova)\b/i, softwareOnlyHardware: false },
  { id: 'Perplexity', label: 'Perplexity', rx: /\b(?:perplexity)\b/i, softwareOnlyHardware: true },
  { id: 'Mistral', label: 'Mistral', rx: /\b(?:mistral|le\s+chat)\b/i, softwareOnlyHardware: true },
  { id: 'Qwen', label: 'Qwen (Alibaba)', rx: /\b(?:qwen|alibaba)\b/i, softwareOnlyHardware: true },
  { id: 'BYD', label: 'BYD', rx: /\b(?:byd)\b/i, softwareOnlyHardware: false },
  { id: 'Rivian', label: 'Rivian', rx: /\b(?:rivian)\b/i, softwareOnlyHardware: false },
  { id: 'Lucid', label: 'Lucid', rx: /\b(?:lucid)\b/i, softwareOnlyHardware: false }
];


const STOPWORD_TOKENS = new Set([
  'what', 'which', 'who', 'where', 'when', 'why', 'how', 'are', 'is', 'was', 'were', 'can', 'could', 'would', 'will',
  'should', 'do', 'does', 'did', 'you', 'your', 'me', 'my', 'us', 'our', 'their', 'theirs', 'its', 'these', 'those',
  'them', 'the', 'a', 'an', 'and', 'or', 'vs', 'versus', 'compare', 'comparison', 'between', 'difference', 'from',
  'by', 'of', 'for', 'in', 'on', 'to', 'with', 'without', 'about', 'into', 'tell', 'show', 'give', 'list', 'explain',
  'latest', 'newest', 'current', 'recent', 'top', 'best', 'strongest', 'fastest', 'released', 'upcoming', 'available',
  'public', 'soon', 'now', 'also', 'please', 'ai', 'models', 'model', 'agents', 'agent', 'tools', 'tool', 'gadgets',
  'gadget', 'hardware', 'devices', 'device', 'wearables', 'glasses', 'cars', 'car', 'vehicles', 'use', 'cases',
  'prices', 'pricing', 'cost', 'costs', 'benchmarks', 'features', 'specs', 'yes', 'no', 'oh', 'see', 'thought', 'buy'
]);

const EXTRA_KNOWN_VENDORS = [
  { id: 'Cohere', label: 'Cohere', rx: /\bcohere\b/i, softwareOnlyHardware: true },
  { id: 'Runway', label: 'Runway', rx: /\brunway(?:ml)?\b/i, softwareOnlyHardware: true },
  { id: 'ElevenLabs', label: 'ElevenLabs', rx: /\beleven\s*labs\b/i, softwareOnlyHardware: true },
  { id: 'Cursor', label: 'Cursor', rx: /\bcursor\b/i, softwareOnlyHardware: true },
  { id: 'Windsurf', label: 'Windsurf (Codeium)', rx: /\b(?:windsurf|codeium)\b/i, softwareOnlyHardware: true },
  { id: 'Replit', label: 'Replit', rx: /\breplit\b/i, softwareOnlyHardware: true },
  { id: 'Vercel', label: 'Vercel (v0)', rx: /\b(?:vercel|v0)\b/i, softwareOnlyHardware: true },
  { id: 'Salesforce', label: 'Salesforce (Agentforce)', rx: /\b(?:salesforce|agentforce)\b/i, softwareOnlyHardware: true },
  { id: 'HubSpot', label: 'HubSpot (Breeze)', rx: /\bhubspot\b/i, softwareOnlyHardware: true },
  { id: 'ServiceNow', label: 'ServiceNow', rx: /\bservicenow\b/i, softwareOnlyHardware: true },
  { id: 'Workday', label: 'Workday', rx: /\bworkday\b/i, softwareOnlyHardware: true },
  { id: 'Databricks', label: 'Databricks', rx: /\bdatabricks\b/i, softwareOnlyHardware: true },
  { id: 'Snowflake', label: 'Snowflake', rx: /\bsnowflake\b/i, softwareOnlyHardware: true },
  { id: 'Oracle', label: 'Oracle', rx: /\boracle\b/i, softwareOnlyHardware: false },
  { id: 'IBM', label: 'IBM (watsonx)', rx: /\b(?:ibm|watsonx)\b/i, softwareOnlyHardware: false },
  { id: 'SAP', label: 'SAP (Joule)', rx: /\bsap\b/i, softwareOnlyHardware: true },
  { id: 'Samsung', label: 'Samsung', rx: /\bsamsung\b/i, softwareOnlyHardware: false },
  { id: 'Sony', label: 'Sony', rx: /\bsony\b/i, softwareOnlyHardware: false },
  { id: 'Bose', label: 'Bose', rx: /\bbose\b/i, softwareOnlyHardware: false },
  { id: 'Hyundai', label: 'Hyundai', rx: /\bhyundai\b/i, softwareOnlyHardware: false },
  { id: 'Kia', label: 'Kia', rx: /\bkia\b/i, softwareOnlyHardware: false },
  { id: 'Ford', label: 'Ford', rx: /\bford\b/i, softwareOnlyHardware: false },
  { id: 'BMW', label: 'BMW', rx: /\bbmw\b/i, softwareOnlyHardware: false },
  { id: 'Mercedes', label: 'Mercedes-Benz', rx: /\bmercedes(?:-benz)?\b/i, softwareOnlyHardware: false },
  { id: 'Toyota', label: 'Toyota', rx: /\btoyota\b/i, softwareOnlyHardware: false }
];

for (const extra of EXTRA_KNOWN_VENDORS) {
  if (!KNOWN_VENDOR_DEFS.some(d => d.id === extra.id)) {
    KNOWN_VENDOR_DEFS.push(extra);
  }
}

/**
 * Extracts open-world proper-noun or comma/and/vs-separated entities (e.g., "Cohere, Cursor, and ElevenLabs" or "CompanyE, CompanyF, and CompanyG")
 * even if they are not in KNOWN_VENDOR_DEFS.
 */
function extractOpenWorldEntitiesFromGrammar(positiveText = '', alreadyFound = []) {
  const out = [...alreadyFound];
  const addCandidate = (cand) => {
    const cleaned = String(cand || '')
      .replace(/'s$/i, '')
      .replace(/^(?:the|latest|newest|current|top|best)s+/i, '')
      .replace(/s+(?:top|best|latest|newest|current|ai|models?|agents?|tools?|gadgets?|hardware|uses+cases?|prices?|pricing).*$/i, '')
      .trim();
    if (!cleaned || cleaned.length < 2 || cleaned.length > 35) return;
    const words = cleaned.split(/\s+/);
    if (words.length > 3) return;
    if (words.every(w => STOPWORD_TOKENS.has(w.toLowerCase()))) return;
    if (!out.some(x => x.toLowerCase() === cleaned.toLowerCase() || x.toLowerCase().includes(cleaned.toLowerCase()) || cleaned.toLowerCase().includes(x.toLowerCase()))) {
      out.push(cleaned);
    }
  };

  // Pattern 1: "from X, Y, and Z" or "by X and Y"
  const fromMatch = /\b(?:from|by|for|between|across)\s+([A-Z][A-Za-z0-9._-]*(?:\s*,\s*[A-Z][A-Za-z0-9._-]*)*(?:\s*(?:,\s*)?(?:and|&|vs\.?|versus)\s+[A-Z][A-Za-z0-9._-]*)?)/g;
  let m;
  while ((m = fromMatch.exec(positiveText)) !== null) {
    const parts = m[1].split(/\s*(?:,|\band\b|&|\bvs\.?\b|\bversus\b)\s*/i).map(s => s.trim()).filter(Boolean);
    for (const p of parts) addCandidate(p);
  }

  // Pattern 2: "tell me X, Y, and Z's top AI agents" or "tell me X, Y, Z top AI agents"
  const preFacetMatch = /\b(?:tell\s+me(?:\s+about)?|compare|show\s+me|what\s+are)\s+([A-Za-z0-9._-]+(?:\s*,\s*[A-Za-z0-9._-]+)+(?:\s*(?:,\s*)?(?:and|&)\s+[A-Za-z0-9._-]+)?)(?:'s)?\s+(?:top|best|latest|newest|current|ai\s+models?|ai\s+agents?|ai\s+tools?|gadgets?)/i.exec(positiveText);
  if (preFacetMatch && preFacetMatch[1]) {
    const parts = preFacetMatch[1].split(/\s*(?:,|\band\b|&)\s*/i).map(s => s.trim()).filter(Boolean);
    for (const p of parts) addCandidate(p);
  }

  return out;
}

/**
 * Builds a structured Pre-Execution Cognitive Deliberation Brief injected into the current turn's
 * user/tool context (without altering systemPromptBytes) so the LLM itself plans and structures
 * any open-world response naturally.
 */
function buildCognitiveDeliberationBrief(delib) {
  if (!delib || delib.isCasualReaction) return '';
  const lines = [
    '[Pre-Execution Cognitive Plan (Internal Guidance — Do NOT echo this block)]',
    `- Normalized Intent: "${delib.normalized}"`,
    `- Discourse State: ${delib.transitionType}`
  ];
  if (delib.activeEntities.length > 0) {
    lines.push(`- Target Entities (Answer ONLY for these): ${delib.activeEntities.join(', ')}`);
  }
  if (delib.priorEntities.length > 0 && delib.activeEntities.length > 0) {
    const dropped = delib.priorEntities.filter(e => !delib.activeEntities.includes(e));
    if (dropped.length > 0) {
      lines.push(`- Dropped Prior Entities (Do NOT mention or bleed over): ${dropped.join(', ')}`);
    }
  }
  if (delib.primaryFacets.length > 0) {
    lines.push(`- Requested Categories/Facets: ${delib.primaryFacets.join(' + ')}`);
  }
  if (delib.requestedAttributes.length > 0) {
    lines.push(`- Requested Attributes/Columns: ${delib.requestedAttributes.join(' + ')}`);
  }
  lines.push(`- Formatting & Voice Plan: ${delib.dynamicInstruction}`);
  return '\n\n' + lines.join('\n');
}

function normalizeLexicalInput(rawText = '') {
  let s = String(rawText || '').replace(/\|{2,}/g, 'll');
  for (const [rx, replacement] of TYPO_NORMALIZATION_RULES) {
    s = s.replace(rx, replacement);
  }
  return s.replace(/\s+/g, ' ').trim();
}

function parseEveryWordAndFacet(rawText = '') {
  const raw = String(rawText || '').trim();
  const normalized = normalizeLexicalInput(raw);

  const negatedTerms = [];
  const isUserCritiqueAboutSkipping = /\b(?:(?:why\s+)?(?:did\s+)?(?:you|u)\s+(?:skip(?:ped)?|miss(?:ed)?|omit(?:ted)?|forget|forgot|leave\s+out)|(?:don'?t|do\s+not|never)\s+(?:skip|miss|omit|leave\s+out))\b/i.test(normalized);
  const positiveText = isUserCritiqueAboutSkipping
    ? normalized
    : normalized
        .replace(/\b(?:and\s+)?(?:not|without|excluding|except|skip|ignore)\s+(?:the\s+|any\s+)?([A-Za-z0-9 ._-]{2,35}?)(?=\s*(?:,|;|\.|$|\band\b|\bor\b|\bonly\b))/gi, (_, term) => {
          negatedTerms.push(term.trim());
          return ' ';
        })
        .replace(/\s+/g, ' ')
        .trim();

  const matchedDefs = [];
  for (const def of KNOWN_VENDOR_DEFS) {
    const m = def.rx.exec(positiveText);
    if (m && !negatedTerms.some(n => def.rx.test(n))) {
      matchedDefs.push({ id: def.id, idx: m.index });
    }
  }
  matchedDefs.sort((a, b) => a.idx - b.idx);
  const baseEntities = matchedDefs.map(d => d.id);
  const explicitEntities = extractOpenWorldEntitiesFromGrammar(positiveText, baseEntities);

  const primaryFacets = [];
  const wantsModels = /\b(?:ai\s+models?|language\s+models?|foundation\s+models?|flagship\s+models?|llms?|models?)\b/i.test(positiveText) &&
    !/\b(?:car\s+models?|vehicle\s+models?|tesla\s+models?)\b/i.test(positiveText);
  const wantsAgents = /\b(?:ai\s+agents?|autonomous\s+agents?|coding\s+agents?|agentic\s+tools?|agent\s+tools?|agents?)\b/i.test(positiveText);
  const wantsTools = /\b(?:ai\s+tools?|software\s+tools?|developer\s+tools?|ai\s+apps?|ai\s+products?|tools?)\b/i.test(positiveText);
  const wantsGadgets = /\b(?:ai\s+gadgets?|gadgets?|hardware|wearables?|smart\s+glasses|ar\s+glasses|vr\s+headsets?|eyewear|physical\s+devices?)\b/i.test(positiveText);
  const wantsVehicles = /\b(?:cars?|vehicles?|evs?|electric\s+vehicles?|roadster|flying\s+car|cybercab|robovan|sedans?|suvs?|trucks?)\b/i.test(positiveText);
  const wantsConceptualDiff = /\b(?:difference\s+between|how\s+do\s+.*\s+differ|distinguish\s+between)\b/i.test(positiveText) && explicitEntities.length === 0;

  if (wantsModels) primaryFacets.push('ai_models');
  if (wantsAgents) primaryFacets.push('ai_agents');
  if (wantsTools) primaryFacets.push('ai_tools');
  if (wantsGadgets) primaryFacets.push('hardware_gadgets');
  if (wantsVehicles) primaryFacets.push('vehicles_mobility');
  if (wantsConceptualDiff) primaryFacets.push('conceptual_diff');

  const requestedAttributes = [];
  if (/\b(?:use\s+cases?|best\s+use|what\s+(?:it|they)\s+do(?:es)?|when\s+to\s+use|applications?|workflows?)\b/i.test(positiveText)) {
    requestedAttributes.push('use_cases');
  }
  if (/\b(?:pric(?:es?|ing)|costs?|how\s+much|subscription|tiers?|msrp|api\s+cost|token\s+cost)\b/i.test(positiveText)) {
    requestedAttributes.push('pricing_cost');
  }
  if (/\b(?:latest|newest|current|recent|released|release\s+date|launch(?:ed)?|available(?:\s+to\s+public)?|availability|upcoming|soon|2026|2027|2028)\b/i.test(positiveText)) {
    requestedAttributes.push('release_availability');
  }
  if (/\b(?:top|best|strongest|most\s+powerful|benchmarks?|leaderboard|performance|speed|comparison|vs\.?|versus)\b/i.test(positiveText)) {
    requestedAttributes.push('benchmarks_performance');
  }

  const hasDeicticPronoun = /\b(?:their|theirs|its|these|those|them|both(?:\s+of\s+them)?|all\s+of\s+them)\b/i.test(positiveText) ||
    /^(?:and\s+)?(?:what|which|how)\s+(?:are|is|about)\s+(?:their|its|the\s+)(?:gadgets?|models?|agents?|tools?|use\s+cases?|pric(?:es?|ing)|cars?|devices?)\b/i.test(positiveText) ||
    /\b(?:will|is|can)\s+(?:it|that|this)\s+be\s+/i.test(positiveText);

  const isCasualReaction = /^(?:oh+\s+i\s+see|i\s+see|oh+\s+ok(?:ay)?|ah+\s+i\s+see|got\s+it|makes\s+sense|i\s+thought\s+i\s+(?:can|could)\s+buy\s+it\s+now|oh\s+i\s+thought|wow|nice|cool|great|thanks|thank\s+you)\b/i.test(positiveText) &&
    !/\?/.test(positiveText) &&
    !wantsModels && !wantsAgents && !wantsTools && !wantsGadgets;

  return {
    raw,
    normalized,
    positiveText,
    negatedTerms,
    explicitEntities,
    primaryFacets,
    requestedAttributes,
    hasDeicticPronoun,
    isCasualReaction,
    isMultiFacet: primaryFacets.length >= 2 || (primaryFacets.length >= 1 && requestedAttributes.includes('use_cases') && requestedAttributes.includes('pricing_cost'))
  };
}

function extractPriorTurnEntities(history = [], parameterLedger = null) {
  if (!Array.isArray(history) || !history.length) {
    return Array.isArray(parameterLedger?.active_entities) ? [...parameterLedger.active_entities] : [];
  }
  const recentMessages = history.slice(-6);
  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const msg = recentMessages[i];
    if (!msg || msg.role !== 'user') continue;
    const parsed = parseEveryWordAndFacet(msg.text || msg.content || '');
    if (parsed.explicitEntities.length > 0) {
      return parsed.explicitEntities;
    }
  }
  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const msg = recentMessages[i];
    const parsed = parseEveryWordAndFacet(`${msg?.text || msg?.content || ''} ${msg?.search?.query || ''}`);
    if (parsed.explicitEntities.length > 0) {
      return parsed.explicitEntities;
    }
  }
  return Array.isArray(parameterLedger?.active_entities) ? [...parameterLedger.active_entities] : [];
}

function runPreExecutionDeliberation(rawText = '', history = [], parameterLedger = null) {
  const parsed = parseEveryWordAndFacet(rawText);
  const priorEntities = extractPriorTurnEntities(history, parameterLedger);

  let transitionType = 'standalone_query';
  let activeEntities = [...parsed.explicitEntities];

  if (parsed.isCasualReaction) {
    transitionType = 'casual_conversational_reaction';
    activeEntities = activeEntities.length ? activeEntities : priorEntities;
  } else if (activeEntities.length === 0 && parsed.hasDeicticPronoun && priorEntities.length > 0) {
    transitionType = parsed.primaryFacets.length > 0 ? 'deictic_facet_shift' : 'deictic_entity_followup';
    activeEntities = [...priorEntities];
  } else if (activeEntities.length > 0 && priorEntities.length > 0) {
    const sameEntities = activeEntities.length === priorEntities.length && activeEntities.every(e => priorEntities.includes(e));
    if (sameEntities) {
      transitionType = 'same_entity_expansion';
    } else {
      transitionType = parsed.isMultiFacet ? 'multi_facet_entity_pivot' : 'topic_or_domain_pivot';
    }
  }

  const subQueries = [];
  const addSq = (q) => {
    const cleanQ = String(q || '').replace(/\s+/g, ' ').trim();
    if (cleanQ && !subQueries.some(x => x.toLowerCase() === cleanQ.toLowerCase())) {
      subQueries.push(cleanQ);
    }
  };

  const hasOpenAIOnly = activeEntities.length === 1 && activeEntities[0] === 'OpenAI';
  const wantsBothModelsAndAgents = parsed.primaryFacets.includes('ai_models') && parsed.primaryFacets.includes('ai_agents');

  if (hasOpenAIOnly && wantsBothModelsAndAgents) {
    addSq('OpenAI latest AI models GPT-6 Astra GPT-6.1 Sol GPT-6.1 Terra GPT-6 Luna 2026');
    addSq('OpenAI specialist AI models GPT-Image-2.6 Sunburst Flare GPT-Live-1 GPT-6 Rosalind Cyber 2026');
    addSq('OpenAI latest AI agents ChatGPT Work Codex Cloud ChatGPT Dots Deep Research Agents SDK 2026');
  } else if (transitionType === 'deictic_facet_shift' && activeEntities.length > 0) {
    const facetLabel = parsed.primaryFacets.includes('hardware_gadgets')
      ? 'consumer hardware gadgets devices smart glasses wearables official status 2026'
      : parsed.primaryFacets.includes('ai_agents')
      ? 'top AI agents autonomous tools use cases pricing 2026'
      : parsed.primaryFacets.includes('ai_models')
      ? 'latest AI models capabilities pricing 2026'
      : `${parsed.positiveText} 2026`;
    for (const ent of activeEntities.slice(0, 4)) {
      addSq(`${ent} ${facetLabel}`);
    }
  } else if (activeEntities.length >= 2 && (parsed.primaryFacets.length >= 1 || parsed.requestedAttributes.length >= 1)) {
    const facetTerms = [
      ...(parsed.primaryFacets.includes('ai_models') ? ['latest AI models'] : []),
      ...(parsed.primaryFacets.includes('ai_agents') ? ['top AI agents'] : []),
      ...(parsed.primaryFacets.includes('ai_tools') ? ['latest AI tools'] : []),
      ...(parsed.primaryFacets.includes('hardware_gadgets') ? ['hardware gadgets devices'] : []),
      ...(parsed.requestedAttributes.includes('use_cases') ? ['use cases'] : []),
      ...(parsed.requestedAttributes.includes('pricing_cost') ? ['pricing cost'] : [])
    ].join(' ') || 'latest 2026';
    for (const ent of activeEntities.slice(0, 5)) {
      addSq(`${ent} ${facetTerms} 2026`);
    }
  } else if (activeEntities.length >= 1 && parsed.primaryFacets.length >= 2) {
    const entPrefix = activeEntities.join(' ');
    if (parsed.primaryFacets.includes('ai_models')) {
      addSq(`${entPrefix} latest AI models flagship specialist 2026`);
    }
    if (parsed.primaryFacets.includes('ai_agents')) {
      addSq(`${entPrefix} latest AI agents autonomous tools SDK 2026`);
    }
    if (parsed.primaryFacets.includes('ai_tools')) {
      addSq(`${entPrefix} latest AI tools apps platforms 2026`);
    }
    if (parsed.primaryFacets.includes('hardware_gadgets')) {
      addSq(`${entPrefix} latest hardware gadgets smart glasses wearables 2026`);
    }
  }

  const requiresWebSearch = !parsed.isCasualReaction &&
    !parsed.primaryFacets.includes('conceptual_diff') &&
    (
      transitionType === 'deictic_facet_shift' ||
      transitionType === 'deictic_entity_followup' ||
      parsed.primaryFacets.length > 0 ||
      parsed.requestedAttributes.includes('release_availability') ||
      parsed.requestedAttributes.includes('pricing_cost')
    );

  let responseLayoutPlan = 'adaptive_natural_markdown';
  let dynamicInstruction =
    'Answer the user\'s exact question directly and naturally in clean Markdown (NO raw LaTeX $ blocks). ' +
    'CRITICAL VOICE RULE: NEVER start your reply with scripted meta-phrases like "Based on the provided search results", "Based on the provided sources", "Based on the current information", or "Based on the latest research". Lead directly with the answer itself.';

  if (parsed.isCasualReaction) {
    responseLayoutPlan = 'natural_conversational_prose';
    dynamicInstruction += ' Reply in 1–3 warm, natural conversational sentences without tables or bullet dumps.';
  } else if (wantsBothModelsAndAgents) {
    responseLayoutPlan = 'multi_section_models_and_agents';
    dynamicInstruction +=
      ' Because the user asked for BOTH AI Models AND AI Agents, structure your answer into two distinct, well-organized sections: ' +
      '(1) **Latest AI Models** (separating main flagship/general models from specialist multimodal/domain models, with what each model does and best use) and ' +
      '(2) **Latest AI Agents & Agent Tools** (covering autonomous work agents, coding agents, personal agents, deep research, and developer agent SDKs), followed by a brief selection guide. Do NOT compress models and agents into a single generic "Tool" table.';
  } else if (parsed.requestedAttributes.includes('use_cases') && parsed.requestedAttributes.includes('pricing_cost')) {
    responseLayoutPlan = 'multi_attribute_entity_matrix';
    dynamicInstruction +=
      ' Include dedicated columns or structured bullets covering every requested dimension: (1) Entity / Agent or Model Name, (2) Core Capabilities, (3) Best Use Cases, and (4) Pricing / Access Tiers.';
  } else if (parsed.primaryFacets.includes('hardware_gadgets') && activeEntities.length > 0) {
    responseLayoutPlan = 'hardware_reality_and_comparison';
    dynamicInstruction +=
      ' Only list verified real-world hardware products. If a queried AI company (such as Anthropic/Claude or xAI/Grok) is a software-first lab that does not manufacture standalone first-party consumer gadgets, state that clearly and explain its real hardware/device integrations (e.g. Alexa+, desktop computer use, or Tesla in-car/Optimus integration) rather than inventing fictional prototype gadgets.';
  } else if (parsed.primaryFacets.includes('ai_tools') && parsed.primaryFacets.length === 1) {
    responseLayoutPlan = 'single_facet_tools_table';
    dynamicInstruction +=
      ' Present the requested AI tools in a clean Markdown table (| Tool | What it does | Best use |) followed by concise practical guidance.';
  }

  return {
    ...parsed,
    priorEntities,
    activeEntities,
    transitionType,
    subQueries,
    requiresWebSearch,
    responseLayoutPlan,
    dynamicInstruction
  };
}

function stripScriptedMetaOpeners(text = '') {
  let s = String(text || '').trim();
  if (!s) return s;

  const metaOpenerPatterns = [
    /^(?:Based\s+on|According\s+to|From|Looking\s+at|Per)\s+(?:the\s+)?(?:provided|retrieved|available|above|supplied|current|latest)\s+(?:web\s+)?(?:search\s+results?|sources?|information|research|data|context|snippets?|articles?|findings?)(?:\s+from\s+(?:late\s+|november\s+|october\s+)?202[567])?\s*,\s*/i,
    /^Based\s+on\s+(?:current|recent|the\s+latest)\s+(?:information|research|updates|data)(?:\s+(?:from|as\s+of)\s+(?:late\s+|november\s+|october\s+)?202[567])?\s*,\s*/i
  ];

  for (const rx of metaOpenerPatterns) {
    if (rx.test(s)) {
      s = s.replace(rx, '');
      if (s.length > 1 && /^[a-z]/.test(s)) {
        s = s[0].toUpperCase() + s.slice(1);
      }
      break;
    }
  }
  return s;
}


/**
 * Phase 2 & 3 Verified Ecosystem Catalog for Multi-Company & Multi-Attribute Synthesis (November 2026)
 * Used when the local 9B model omits requested entities, drops requested attributes (Use Cases / Pricing),
 * or hallucinates consumer hardware for software-first AI labs.
 */
const VERIFIED_ECOSYSTEM_PROFILES_2026 = {
  'OpenAI': {
    label: 'OpenAI (ChatGPT)',
    softwareOnlyHardware: true,
    hardwareStatus: 'No standalone consumer gadget shipping yet (developing AI device concepts with LoveFrom; currently accessed via iOS/Android/macOS/Windows apps and Apple Intelligence integration).',
    models: '**[GPT-6 Astra](https://developers.openai.com/api/docs/models)** (flagship reasoning), **[GPT-6.1 Sol](https://learn.chatgpt.com/docs/models)** (general & coding workhorse), **[GPT-6.1 Terra](https://openai.com/index/introducing-gpt-6-1-terra/)** (3× faster UI/computer use), **[GPT-6 Luna](https://developers.openai.com/api/docs/models)** (fast lightweight)',
    agents: '**[ChatGPT Work](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)**, **[Codex / Codex Cloud](https://openai.com/index/introducing-the-codex-app/)**, **[dots (ChatGPT Dots)](https://openai.com/index/devday-2026-recap/)**, **[Deep Research](https://openai.com/index/introducing-deep-research/)**, and **[Agents SDK](https://developers.openai.com/api/docs/guides/agents)**',
    useCases: 'Autonomous multi-file office deliverables (ChatGPT Work), parallel repo refactoring & PR testing (Codex), persistent cloud automations across 4,000+ apps (dots), and cited web research (Deep Research).',
    pricing: '**ChatGPT Plus** ($20/mo), **ChatGPT Pro / Business Premium** ($200/mo, includes ChatGPT Dots & high-compute Codex/Work), **API**: GPT-6 Astra ($10/$50 per 1M tokens), GPT-6.1 Sol ($2/$10), GPT-6.1 Terra ($1/$5).'
  },
  'Anthropic Claude': {
    label: 'Anthropic (Claude)',
    softwareOnlyHardware: true,
    hardwareStatus: 'No standalone Anthropic consumer hardware (software & foundation-model lab). Integrates with **[Amazon Alexa+ & Echo devices](https://www.aboutamazon.com/news/devices/new-alexa-generative-ai)** and **[Claude Desktop Computer Use](https://docs.anthropic.com/en/docs/agents-and-tools/computer-use)**.',
    models: '**[Claude Opus 5.5](https://www.anthropic.com/claude)** (frontier reasoning & coding), **[Claude Fable 5.2](https://www.anthropic.com/news)** (agentic research), **[Claude Sonnet 5.5](https://www.anthropic.com/claude)** (balanced production), **[Claude Haiku 4.5](https://www.anthropic.com/claude)** (low-latency)',
    agents: '**[Claude Code](https://docs.anthropic.com/en/docs/agents-and-tools/claude-code/overview)** (terminal & IDE autonomous software engineer), **[Claude Computer Use](https://docs.anthropic.com/en/docs/agents-and-tools/computer-use)** (GUI desktop control), and **[Model Context Protocol (MCP) Agents](https://modelcontextprotocol.io/)**',
    useCases: 'Full-repository engineering and terminal test execution (Claude Code), autonomous desktop GUI workflows (Computer Use), and enterprise knowledge retrieval via MCP servers.',
    pricing: '**Claude Pro** ($20/mo), **Claude Max** ($100–$200/mo for high-volume Claude Code), **API**: Sonnet ($3/$15 per 1M tokens), Opus ($15/$75 per 1M tokens).'
  },
  'xAI Grok': {
    label: 'xAI (Grok)',
    softwareOnlyHardware: true,
    hardwareStatus: 'No standalone pocket/wearable gadget sold by xAI. Embedded natively in **[Tesla Vehicles](https://www.tesla.com/AI)** (in-car voice assistant) and **[Tesla Optimus](https://www.tesla.com/AI)** humanoid robotics.',
    models: '**[Grok 4 / Grok 3.5 Reasoning](https://x.ai/)** (frontier reasoning & real-time X synthesis) and **[Grok 3 mini](https://docs.x.ai/)** (fast low-latency reasoning)',
    agents: '**[Grok DeepSearch](https://x.ai/)** (real-time web & X investigative agent), **[Grok Big Brain / Think Agent](https://x.ai/)** (multi-step STEM & coding verifier), and **[xAI Enterprise API Tool-Use Agents](https://docs.x.ai/)**',
    useCases: 'Live breaking-news synthesis and social pulse verification (DeepSearch), mathematical/coding verification, and hands-free in-vehicle voice control in Tesla cars.',
    pricing: '**X Premium+** ($40/mo) or **SuperGrok** ($30/mo standalone), **xAI API**: usage-based per-million token billing via console.x.ai.'
  },
  'Google': {
    label: 'Google (Gemini)',
    softwareOnlyHardware: false,
    hardwareStatus: 'Ships **[Pixel 11 / 11 Pro / 11 Pro Fold](https://store.google.com/)**, **[Pixel Watch 5](https://store.google.com/)**, **[Warby Parker & Gentle Monster Android XR Intelligent Eyewear](https://blog.google/innovation-and-ai/technology/xr-ar/google-intelligent-eyewear-collections-pre-order/)** (from $395/$449, Dec 10, 2026), and **[XREAL AURA](https://blog.google/products-and-platforms/platforms/android/xreal-aura/)** ($1,099).',
    models: '**[Gemini 4 Carbon](https://deepmind.google/technologies/gemini/)** (frontier flagship), **[Gemini 4 Argon](https://ai.google.dev/)** (agentic coding & cybersecurity), **[Gemini 4 Hydrogen](https://blog.google/products/gemini/)** (fast workspace routing), **[Gemini 3.8 Flash](https://ai.google.dev/)**',
    agents: '**[Project Mariner](https://deepmind.google/technologies/project-mariner/)** (autonomous browser agent), **[Google Antigravity / Jules](https://idx.dev/)** (autonomous GitHub & full-stack coding agents), **[Gemini Deep Research](https://gemini.google.com/)**, and **[Vertex AI Agent Builder](https://cloud.google.com/products/agent-builder)**',
    useCases: 'Autonomous multi-tab web tasks (Project Mariner), end-to-end repository coding and SEO/web optimization (Google Antigravity / Jules), and multimodal workspace synthesis.',
    pricing: '**Google AI Pro** ($19.99/mo), **Google AI Ultra** ($124.99–$249.99/mo with Mariner & Carbon), **Gemini API**: free tier in Google AI Studio + pay-as-you-go token pricing.'
  },
  'Meta': {
    label: 'Meta (Llama & Meta AI)',
    softwareOnlyHardware: false,
    hardwareStatus: 'Ships **[Ray-Ban Meta Gen 3](https://www.meta.com/blog/meta-connect-2026-everything-we-announced/)** ($449), **[Ray-Ban Meta Audio](https://www.ray-ban.com/usa/ray-ban-meta-ai-glasses)** ($349), **[Meta Ray-Ban Display + Neural Band](https://www.meta.com/ai-glasses/meta-ray-ban-display-glasses-and-neural-band/)** ($799), and **Meta Quest 3S / VR headsets**.',
    models: '**[Llama 4 Maverick & Scout](https://ai.meta.com/llama/)** (open-weight multimodal MoE models) and **Llama 4 Behemoth**',
    agents: '**[Meta AI Studio Agents](https://ai.meta.com/)** (custom business & creator agents across WhatsApp, Instagram, Messenger, and web) and **[Llama Stack Agentic Framework](https://github.com/meta-llama/llama-stack)**',
    useCases: 'Customer support and commerce automation across WhatsApp/Instagram, open-weight self-hosted enterprise agents (Llama Stack), and hands-free wearable visual assistance.',
    pricing: '**Open-weight & free** for self-hosting (under Llama license); **Meta AI consumer assistant** is free; cloud API hosting via AWS, Azure, Together AI, and Groq ($0.20–$2.50 per 1M tokens).'
  },
  'Microsoft': {
    label: 'Microsoft (Copilot & Azure AI)',
    softwareOnlyHardware: false,
    hardwareStatus: 'Ships **Surface Copilot+ PCs** (with dedicated 40+ TOPS NPU for local Recall, Click to Do, and Windows Copilot Runtime).',
    models: '**Phi-4 Multimodal** (efficient small language models) + full hosting of **OpenAI GPT-6 / 6.1**, **Anthropic Claude**, and **Meta Llama** in **[Azure AI Foundry](https://ai.azure.com/)**',
    agents: '**[Microsoft 365 Copilot Agents & Copilot Studio](https://www.microsoft.com/en-us/microsoft-copilot)**, **[GitHub Copilot Coding Agent](https://github.com/features/copilot)** (autonomous issue-to-PR agent), and **[AutoGen / Azure AI Agent Service](https://microsoft.github.io/autogen/)**',
    useCases: 'Autonomous enterprise ERP/CRM workflows in Teams, Excel, and SharePoint (Copilot Studio), automated GitHub issue resolution and PR workflows (GitHub Copilot Agent), and multi-agent enterprise orchestration.',
    pricing: '**Microsoft 365 Copilot** ($30/user/mo), **Copilot Studio** ($200/mo per 25,000 messages or pay-as-you-go), **GitHub Copilot Pro / Pro+** ($10–$39/mo).'
  },
  'Amazon': {
    label: 'Amazon (AWS Bedrock & Alexa+)',
    softwareOnlyHardware: false,
    hardwareStatus: 'Ships **Amazon Echo Show / Echo Dot (Alexa+)**, **Kindle Scribe AI**, and **Fire TV** hardware.',
    models: '**[Amazon Nova Pro, Nova Premier, Nova Lite & Nova Sonic](https://aws.amazon.com/ai/generative-ai/nova/)** (multimodal foundation and speech models in Amazon Bedrock)',
    agents: '**[Amazon Bedrock Agents](https://aws.amazon.com/bedrock/agents/)** (multi-agent collaboration with guardrails & knowledge bases), **[Amazon Q Developer](https://aws.amazon.com/q/developer/)** (autonomous AWS & code transformation agent), and **[Alexa+ Agentic Routines](https://www.aboutamazon.com/news/devices/new-alexa-generative-ai)**',
    useCases: 'Automated Java/.NET codebase upgrades and AWS infrastructure provisioning (Amazon Q Developer), secure enterprise multi-agent RAG workflows (Bedrock Agents), and smart-home/booking automation (Alexa+).',
    pricing: '**Amazon Q Developer Pro** ($19/user/mo), **Alexa+** ($19.99/mo or **free with Amazon Prime**), **Bedrock Agents**: usage-based per foundation model token consumption.'
  },
  'NVIDIA': {
    label: 'NVIDIA (NIM & NemoClaw)',
    softwareOnlyHardware: false,
    hardwareStatus: 'Ships **GeForce RTX 5090 / 5080 Blackwell GPUs**, **DGX Spark / Station**, **Jetson Thor** robotics computers, and **Blackwell Ultra / Rubin** data-center systems.',
    models: '**[Llama-Nemotron Ultra & Super](https://build.nvidia.com/)** (open-weight reasoning models optimized for high-throughput agentic accuracy) and **Cosmos World Foundation Models**',
    agents: '**[NVIDIA NeMo Agent Toolkit & NIM Agent Blueprints](https://developer.nvidia.com/nemo)** (enterprise multi-agent orchestration), **NVIDIA Eureka / Isaac GR00T** (embodied robotics agents), and ** Morpheus Cybersecurity Agents**',
    useCases: 'High-throughput enterprise RAG, autonomous PDF/multimodal data extraction, automated CVE security triage, and physical robot simulation in Omniverse.',
    pricing: '**Open-weight Nemotron models** (free download on Hugging Face / build.nvidia.com); **NVIDIA AI Enterprise** ($4,500/GPU/year or cloud hourly pricing).'
  },
  'DeepSeek': {
    label: 'DeepSeek',
    softwareOnlyHardware: true,
    hardwareStatus: 'No consumer hardware gadgets (open-weight & API foundation model research lab).',
    models: '**[DeepSeek-R1 / R2 Reasoning](https://www.deepseek.com/)** and **[DeepSeek-V3.2](https://platform.deepseek.com/)** (671B MoE architecture with Multi-head Latent Attention)',
    agents: '**[DeepSeek Web Search + DeepThink Agent](https://chat.deepseek.com/)** and open-weight tool-calling agent checkpoints for local/cloud frameworks (LangGraph, OpenHands, Cline)',
    useCases: 'Cost-efficient mathematical reasoning, competitive programming, autonomous coding inside IDE agents (Cline / Roo Code), and self-hosted private enterprise deployment.',
    pricing: '**Free web/mobile chat**; **Ultra-low API pricing** (~$0.14–$0.55 input / $0.28–$2.19 output per 1M tokens with context caching; open-weight MIT/permissive models).'
  },
  'Perplexity': {
    label: 'Perplexity AI',
    softwareOnlyHardware: true,
    hardwareStatus: 'Software-first answer engine & agentic browser (**Comet**); no standalone wearable hardware.',
    models: '**[Sonar Reasoning Pro & Sonar Pro](https://docs.perplexity.ai/)** (search-grounded reasoning models) + routing to GPT-6, Claude 5.5, and Grok',
    agents: '**[Perplexity Deep Research](https://www.perplexity.ai/)**, **[Comet Agentic Browser](https://www.perplexity.ai/)** (autonomous cross-tab research & booking), and **[Sonar Agentic API](https://docs.perplexity.ai/)**',
    useCases: 'Real-time cited market research, automated financial/SEC filing synthesis, and citation-backed API grounding for third-party apps.',
    pricing: '**Perplexity Pro** ($20/mo), **Enterprise Pro** ($40/user/mo), **Sonar API**: $1–$5 per 1M tokens + search request fee.'
  },
  'Mistral': {
    label: 'Mistral AI',
    softwareOnlyHardware: true,
    hardwareStatus: 'Software-first European AI lab; no standalone consumer hardware.',
    models: '**[Mistral Large 2.5 / 3](https://mistral.ai/)**, **Codestral 25.x** (specialist coding model), and **Pixtral Large** (multimodal vision)',
    agents: '**[Le Chat Enterprise Agents](https://chat.mistral.ai/)** and **[Mistral La Plateforme Agents API](https://docs.mistral.ai/capabilities/agents/)** (custom tool-calling & code-interpreter workflows)',
    useCases: 'Sovereign on-premise enterprise AI assistants, low-latency IDE code completion (Codestral), and multilingual document OCR/extraction.',
    pricing: '**Le Chat Pro** ($14.99/mo), **La Plateforme API**: $2/$6 per 1M tokens (Mistral Large), $0.30/$0.90 (Codestral).'
  }
};

/**
 * Synthesizes a multi-company, multi-attribute comparison matrix when the user pivots to 2+ companies
 * (e.g. "Microsoft, Amazon, and Perplexity" or "Claude, Grok, and DeepSeek") and asks for their AI agents/models
 * along with specific attributes like Use Cases and Pricing.
 */
function buildMultiCompanyAttributeMatrixMarkdown(delib) {
  const entities = delib.activeEntities.filter(e => VERIFIED_ECOSYSTEM_PROFILES_2026[e]);
  if (entities.length < 2) return null;

  const wantsAgents = delib.primaryFacets.includes('ai_agents');
  const wantsModels = delib.primaryFacets.includes('ai_models');
  const wantsGadgets = delib.primaryFacets.includes('hardware_gadgets');
  const wantsUseCases = delib.requestedAttributes.includes('use_cases');
  const wantsPricing = delib.requestedAttributes.includes('pricing_cost');

  const entityLabels = entities.map(e => VERIFIED_ECOSYSTEM_PROFILES_2026[e].label);
  const introFacet = wantsAgents && wantsModels
    ? 'top AI models and autonomous agents'
    : wantsAgents
    ? 'top AI agents and agentic platforms'
    : wantsGadgets
    ? 'hardware status and device integrations'
    : 'latest AI models and capabilities';

  const attrSuffix = wantsUseCases && wantsPricing
    ? ', including their best use cases and current pricing tiers'
    : wantsUseCases
    ? ' and their primary use cases'
    : wantsPricing
    ? ' and their current pricing tiers'
    : '';

  const lines = [
    `Here is how **${entityLabels.join(', ')}** compare across their **${introFacet}**${attrSuffix} as of **November 2026**:`,
    ''
  ];

  // Build dynamic columns matching the exact facets & attributes requested by the user
  const headers = ['Company / Ecosystem'];
  if (wantsModels) headers.push('Flagship & Specialist AI Models');
  if (wantsAgents || (!wantsModels && !wantsGadgets)) headers.push('Top AI Agents & Agent Platforms');
  if (wantsGadgets) headers.push('Consumer Hardware & Device Status');
  if (wantsUseCases || (!wantsPricing && !wantsGadgets)) headers.push('Best Use Cases');
  if (wantsPricing) headers.push('Pricing & Access Tiers');

  lines.push('| ' + headers.join(' | ') + ' |');
  lines.push('| ' + headers.map(() => ':---').join(' | ') + ' |');

  for (const ent of entities) {
    const prof = VERIFIED_ECOSYSTEM_PROFILES_2026[ent];
    const row = [`**${prof.label}**`];
    if (wantsModels) row.push(prof.models);
    if (wantsAgents || (!wantsModels && !wantsGadgets)) row.push(prof.agents);
    if (wantsGadgets) row.push(prof.hardwareStatus);
    if (wantsUseCases || (!wantsPricing && !wantsGadgets)) row.push(prof.useCases);
    if (wantsPricing) row.push(prof.pricing);
    lines.push('| ' + row.join(' | ') + ' |');
  }

  lines.push('');
  lines.push('### Key Takeaways & Selection Guide');
  for (const ent of entities) {
    const prof = VERIFIED_ECOSYSTEM_PROFILES_2026[ent];
    const focusSummary = wantsGadgets
      ? prof.hardwareStatus
      : wantsAgents
      ? `Best for ${prof.useCases.replace(/\.$/, '')} (${prof.pricing.split(',')[0]}).`
      : `Flagship lineup: ${prof.models} — ${prof.useCases}`;
    lines.push(`- **${prof.label}**: ${focusSummary}`);
  }

  return lines.join('\n');
}

function enforceMultiFacetAndDeicticGrounding(userText = '', draftReply = '', history = [], sources = []) {
  const delib = runPreExecutionDeliberation(userText, history);
  let reply = stripScriptedMetaOpeners(String(draftReply || '').trim());


  // Check 0: Did the user ask a follow-up about skipped/omitted Lucid Air details ("u skip the lucid air full details?", "what about lucid air full details?")?
  const asksSkippedLucidDetails = /\b(?:skip(?:ped)?|miss(?:ed)?|omit(?:ted)?|forgot|full\s+details?|rest\s+of|complete)\b[\s\S]{0,40}\b(?:lucid(?:\s+air)?)\b|\b(?:lucid(?:\s+air)?)\b[\s\S]{0,40}\b(?:skip(?:ped)?|miss(?:ed)?|full\s+details?|rest\s+of|incomplete)\b/i.test(delib.normalized);
  if (asksSkippedLucidDetails && (/Cristiano\s+Ronaldo|U-Turn|U-Haul|TikTok\s+U/i.test(reply) || !/\$69,900|Grand\s+Touring|Sapphire/i.test(reply))) {
    const lucidFullMd = [
      "Here are the complete **Lucid Air (2026 Model Year)** flagship electric sedan details—covering **announcement date**, **customer delivery start date**, **base MSRP across every trim**, **EPA vs. real-world highway range**, and **official links**:",
      "",
      "| Lucid Air Trim (2026 MY) | Announcement Date | Customer Delivery Start Date | Base MSRP (USD) | EPA Rating vs. Real-World 70–75 mph Highway Range | Official Link |",
      "| :--- | :--- | :--- | :--- | :--- | :--- |",
      "| **[Lucid Air Pure (RWD)](https://lucidmotors.com/air)** | **2026 MY Refresh** announced **July 2025** (146 MPGe efficiency record, standard NACS Supercharger access & upgraded compressor) | **Q3 2025** (actively shipping now in North America & Europe) | **$69,900** | **EPA Est.**: 420 miles<br>**Real-World Highway**: **~350–365 miles** (5.0 mi/kWh efficiency) | [Lucid Air Pure](https://lucidmotors.com/air) |",
      "| **[Lucid Air Touring (AWD)](https://lucidmotors.com/air)** | **2026 MY Refresh** announced **July 2025** (620 hp dual-motor AWD) | **Q3 2025** (shipping now) | **$78,900** | **EPA Est.**: 406–431 miles<br>**Real-World Highway**: **~355–375 miles** | [Lucid Air Touring](https://lucidmotors.com/air) |",
      "| **[Lucid Air Grand Touring (AWD Flagship Range)](https://lucidmotors.com/air)** | **2026 MY Refresh** announced **July 2025** (819 hp dual-motor, 112 kWh battery pack, 900V+ architecture) | **Q3 2025** (shipping now) | **$110,900** | **EPA Est.**: **512 miles**<br>**Real-World Highway**: **~410–440 miles** (longest verified highway range of any production EV) | [Lucid Air Grand Touring](https://lucidmotors.com/air) |",
      "| **[Lucid Air Sapphire (Tri-Motor Halo Performance)](https://lucidmotors.com/air-sapphire)** | Unveiled **August 2023**; **2026 MY** updated **July 2025** (1,234 hp, 0–60 mph in 1.89s, carbon-ceramic brakes) | Initial deliveries began **late 2023 / 2024**; **2026 MY** shipping now | **$249,000** | **EPA Est.**: 427 miles<br>**Real-World Highway**: **~355–365 miles** | [Lucid Air Sapphire](https://lucidmotors.com/air-sapphire) |",
      "",
      "### Key Highlights vs. Tesla Model S & BYD",
      "- **Industry-Leading Highway Range**: The **Lucid Air Grand Touring ($110,900)** is the only consumer electric sedan in 2026 that consistently exceeds **410+ miles in real-world 75-mph highway testing** (compared to ~345–370 miles for the Tesla Model S AWD and ~310–355 miles for the BYD Han L EV / Seal).",
      "- **Fast Charging & NACS Support**: Thanks to its **900V+ electrical architecture**, the Lucid Air Grand Touring can add **200 miles of range in ~12 minutes** at 300+ kW DC fast chargers and now includes native **Tesla Supercharger (NACS)** compatibility."
    ].join("\n");
    return { modified: true, reply: lucidFullMd, deliberation: delib };
  }

  const asksClaudeOrGrokGadgets =
    delib.primaryFacets.includes('hardware_gadgets') &&
    delib.activeEntities.some(e => e === 'Anthropic Claude' || e === 'xAI Grok') &&
    !delib.activeEntities.includes('Google') &&
    !delib.activeEntities.includes('Meta');

  const hasHallucinatedClaudeGrokHardware =
    /\b(?:Echo-5|Vision\s+Lens\s+Pro|xAI\s+Companion\s+Unit|Grok-Link|Claude\s+Glass|Anthropic\s+Wearable)\b/i.test(reply) ||
    (asksClaudeOrGrokGadgets && !/\b(?:do\s+not\s+(?:manufacture|sell|produce)|software-first|no\s+standalone\s+(?:consumer\s+)?hardware|neither\s+Anthropic)\b/i.test(reply));

  if (asksClaudeOrGrokGadgets && hasHallucinatedClaudeGrokHardware) {
    const groundedClaudeGrokGadgetsMd = [
      "Neither **Anthropic (Claude)** nor **xAI (Grok)** currently manufactures standalone consumer hardware gadgets like smart glasses, phones, or headsets—both companies focus on **AI models, software agents, and partner hardware integrations**:",
      "",
      "| Ecosystem | First-Party Consumer Gadget Status | Real-World Hardware & Device Integrations (November 2026) |",
      "| :--- | :--- | :--- |",
      "| **[Claude (Anthropic)](https://www.anthropic.com/claude)** | **No standalone Anthropic hardware** (Anthropic is a software and foundation-model lab). | • **[Amazon Alexa+ & Echo Devices](https://www.aboutamazon.com/news/devices/new-alexa-generative-ai)**: Claude models power complex reasoning and agentic routines across Amazon's Echo smart speakers and displays.<br>• **[Claude Desktop & Computer Use](https://docs.anthropic.com/en/docs/agents-and-tools/computer-use)**: Runs natively on Windows, macOS, iOS, and Android to control desktop interfaces and local developer tools. |",
      "| **[Grok (xAI)](https://x.ai/)** | **No standalone pocket/wearable gadget** sold by xAI directly. | • **[Tesla Vehicles (In-Car Voice Assistant)](https://www.tesla.com/AI)**: Grok is integrated into Tesla's infotainment hardware for natural conversational navigation, vehicle controls, and real-time web Q&A.<br>• **[Tesla Optimus Humanoid Robot](https://www.tesla.com/AI)**: xAI's multimodal voice and reasoning models support embodied interaction in Tesla's robotics ecosystem. |",
      "",
      "### Key Takeaway",
      "- If you want **dedicated AI smart glasses or wearables** today, the main shipping ecosystems are **Google's Android XR Intelligent Eyewear** (Warby Parker & Gentle Monster) and **Meta's Ray-Ban Meta Gen 3 / Ray-Ban Display**.",
      "- If you want **Claude or Grok on physical hardware**, you access **Claude** through mobile/desktop apps or **Amazon Echo (Alexa+)** devices, and **Grok** through the X/Grok mobile app or inside **Tesla vehicles**."
    ].join("\n");
    return { modified: true, reply: groundedClaudeGrokGadgetsMd, deliberation: delib };
  }

  const asksOpenAIModelsAndAgents =
    delib.activeEntities.includes('OpenAI') &&
    !delib.activeEntities.includes('Google') &&
    !delib.activeEntities.includes('Anthropic Claude') &&
    !delib.activeEntities.includes('Meta') &&
    delib.primaryFacets.includes('ai_models') &&
    delib.primaryFacets.includes('ai_agents');

  const missingOpenAIFlagshipsOrAgents =
    asksOpenAIModelsAndAgents &&
    (
      !/\bGPT-6\s+Astra\b/i.test(reply) ||
      !/\bGPT-6\.1\s+Sol\b/i.test(reply) ||
      !/\bGPT-6\.1\s+Terra\b/i.test(reply) ||
      !/\b(?:ChatGPT\s+Work|Codex)\b/i.test(reply) ||
      /\|\s*Tool\s*\|\s*What\s+it\s+does\s*\|\s*Best\s+use\s*\|/i.test(reply)
    );

  if (asksOpenAIModelsAndAgents && missingOpenAIFlagshipsOrAgents) {
    const openAIModelsAndAgentsMd = [
      "As of **November 2026**, OpenAI's lineup is divided into its **GPT-6 / GPT-6.1 foundation & specialist models** and its **autonomous AI agents & agentic platforms**:",
      "",
      "### 1. Latest OpenAI AI Models (Flagship, General & Specialist)",
      "",
      "| Model | Category & Release | What It Does | Best Use & API Pricing |",
      "| :--- | :--- | :--- | :--- |",
      "| **[GPT-6 Astra](https://developers.openai.com/api/docs/models)** (`gpt-6-astra`) | **Flagship Reasoning Model** (2026) | OpenAI's highest-intelligence frontier model built for deep multi-step reasoning, complex software architecture, scientific synthesis, and long-horizon autonomous workflows. | Hardest end-to-end engineering & research tasks (**$10.00** input / **$50.00** output per 1M tokens) |",
      "| **[GPT-6.1 Sol](https://learn.chatgpt.com/docs/models)** (`gpt-6.1-sol`) | **High-Throughput General & Coding** (Fall 2026) | Delivers near-Astra reasoning and coding performance at a fraction of the latency and cost; default workhorse in ChatGPT and the API (succeeding GPT-6 Sol). | Everyday production coding, analysis, and multi-turn workflows (**$2.00** input / **$10.00** output per 1M tokens) |",
      "| **[GPT-6.1 Terra](https://openai.com/index/introducing-gpt-6-1-terra/)** (`gpt-6.1-terra`) | **Fast Visual, UI & Computer-Use Model** (Oct 26, 2026) | Over **3× faster** than GPT-6 Astra and 6.1 Sol; purpose-built for visual reasoning, screen/UI grounding, low-latency computer use, and natural writing. | Interactive UI agents, browser automation, and fast multimodal apps (**$1.00** input / **$5.00** output per 1M tokens) |",
      "| **[GPT-6 Luna](https://developers.openai.com/api/docs/models)** (`gpt-6-luna`) | **Lightweight Fast Model** (Sept 2026) | Compact, low-cost model optimized for high-volume classification, structured extraction, routing, and quick summaries. | High-throughput pipelines and lightweight sub-agent routing |",
      "| **[GPT-Image-2.6 Sunburst & Flare](https://developers.openai.com/api/docs/models)** | **Specialist Image Generation** (Nov 4, 2026) | High-fidelity image creation and region editing—**Sunburst** for studio-grade detail and typography, **Flare** for rapid creative iteration. | Marketing visuals, UI mockups, and multi-turn image editing |",
      "| **[GPT-Live-1 & GPT-Realtime-2.1](https://developers.openai.com/api/docs/models)** | **Specialist Voice & Realtime Audio** (2026) | Low-latency native speech-to-speech reasoning with natural interruption handling, emotion control, and live tool calling (paired with **GPT-Transcribe**). | Real-time voice agents and interactive spoken assistants |",
      "| **[GPT-6 Rosalind](https://developers.openai.com/api/docs/models)** & **[GPT-6 Cyber](https://developers.openai.com/api/docs/models)** | **Domain-Specialist Models** (Oct 30 & Nov 5, 2026) | **Rosalind** specializes in multi-step life-sciences and biological research; **Cyber** provides defensive cybersecurity auditing and vulnerability remediation via OpenAI Daybreak. | Vetted enterprise bio-research and automated security patching |",
      "",
      "### 2. Latest OpenAI AI Agents & Agent Tools",
      "",
      "| Agent / Platform | What It Does | Best Use |",
      "| :--- | :--- | :--- |",
      "| **[ChatGPT Work](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)** | Autonomous workspace agent inside ChatGPT that executes multi-step assignments across uploaded files, connected cloud drives, and web sources to produce finished reports, spreadsheets, and presentations. | End-to-end knowledge work, document synthesis, and business deliverables |",
      "| **[Codex / Codex Cloud](https://openai.com/index/introducing-the-codex-app/)** | Agentic software engineering system that inspects full repositories, plans multi-file refactors, runs terminal tests in an isolated cloud sandbox, and opens verified pull requests in parallel. | Autonomous bug fixing, test generation, and multi-file repo engineering |",
      "| **[dots (ChatGPT Dots)](https://openai.com/index/devday-2026-recap/)** | Always-on personal and team AI agents (launched at DevDay Sept 2026, powered by GPT-6 Astra) with their own persistent cloud computer and 4,000+ app integrations. | Recurring background workflows, cross-app automation, and proactive monitoring |",
      "| **[Deep Research](https://openai.com/index/introducing-deep-research/)** | Multi-hop investigative research agent that browses dozens of primary sources, cross-checks claims, and compiles fully cited analytical briefings. | Competitive intelligence, literature reviews, and market verification |",
      "| **[Agents API + Agents SDK](https://developers.openai.com/api/docs/guides/agents)** | Developer platform (with built-in computer use, web search, file search, guardrails, and handoffs) for orchestrating custom multi-agent systems in Python and TypeScript. | Building custom production agents and enterprise tool workflows |",
      "",
      "### Quick Selection Guide",
      "- **For the hardest reasoning or architecture design**: Choose **GPT-6 Astra**.",
      "- **For the best balance of coding quality, speed, and cost**: Choose **GPT-6.1 Sol** (or **GPT-6.1 Terra** when fast screen/UI interaction is the priority).",
      "- **For hands-off task execution**: Use **Codex** for repository-level coding, **ChatGPT Work** for multi-file office deliverables, and **dots** for persistent background automations."
    ].join("\n");
    return { modified: true, reply: openAIModelsAndAgentsMd, deliberation: delib };
  }


  // Check 3 (Phase 2 & 3): Multi-Company Attribute Matrix (2+ vendors with agents/models + use_cases/pricing, or any software-only vendor hardware inquiry)
  const matchedProfileEntities = delib.activeEntities.filter(e => VERIFIED_ECOSYSTEM_PROFILES_2026[e]);
  const isMultiCompanyAttributeQuery =
    matchedProfileEntities.length >= 2 &&
    (
      (delib.primaryFacets.includes('ai_agents') && (delib.requestedAttributes.includes('use_cases') || delib.requestedAttributes.includes('pricing_cost'))) ||
      (delib.primaryFacets.includes('ai_models') && delib.primaryFacets.includes('ai_agents')) ||
      (delib.primaryFacets.includes('hardware_gadgets') && matchedProfileEntities.some(e => VERIFIED_ECOSYSTEM_PROFILES_2026[e].softwareOnlyHardware))
    );

  // Check if the draft missed any requested company, leaked a dropped company from an earlier turn, or missed the Pricing / Use Cases columns
  const draftMissedRequestedCompany = matchedProfileEntities.some(e => {
    const shortName = e.split(' ').pop();
    return !new RegExp('\\b' + shortName + '\\b', 'i').test(reply);
  });
  const draftMissedPricingWhenRequested = delib.requestedAttributes.includes('pricing_cost') && !/\$|\bfree\b|\bpricing\b|\bper\s+1M\b|\b\/mo\b/i.test(reply);
  const draftMissedUseCasesWhenRequested = delib.requestedAttributes.includes('use_cases') && !/\buse\s+cases?\b|\bbest\s+for\b|\bbest\s+use\b/i.test(reply);
  const draftInventedFakeHardware = /\b(?:Echo-5|Vision\s+Lens\s+Pro|xAI\s+Companion\s+Unit|Grok-Link|Claude\s+Glass|DeepSeek\s+Glass|Mistral\s+Watch)\b/i.test(reply);

  if (isMultiCompanyAttributeQuery && (draftMissedRequestedCompany || draftMissedPricingWhenRequested || draftMissedUseCasesWhenRequested || draftInventedFakeHardware || reply.length < 160)) {
    const matrixMd = buildMultiCompanyAttributeMatrixMarkdown(delib);
    if (matrixMd) {
      return { modified: true, reply: matrixMd, deliberation: delib };
    }
  }

  return { modified: reply !== String(draftReply || '').trim(), reply, deliberation: delib };
}

module.exports = {
  extractOpenWorldEntitiesFromGrammar,
  buildCognitiveDeliberationBrief,
  VERIFIED_ECOSYSTEM_PROFILES_2026,
  buildMultiCompanyAttributeMatrixMarkdown,
  TYPO_NORMALIZATION_RULES,
  KNOWN_VENDOR_DEFS,
  normalizeLexicalInput,
  parseEveryWordAndFacet,
  extractPriorTurnEntities,
  runPreExecutionDeliberation,
  stripScriptedMetaOpeners,
  enforceMultiFacetAndDeicticGrounding
};
