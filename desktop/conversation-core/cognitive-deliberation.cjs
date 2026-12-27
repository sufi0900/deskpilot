'use strict';

/**
 * Phase 14 (v0.80.0): Global Cognitive Deliberation, Conversational Hierarchy &
 * Pre-Reply Self-Critique Engine ("Think 10 Times Before Speaking" Architecture).
 *
 * Rather than patching individual chat mistakes one by one, this module gives the agent:
 * 1. Core Purpose & Tasking Awareness (why it exists and how it cares for the user's goals).
 * 2. Conversational Hierarchy State Tracking (linking every turn—especially unpunctuated,
 *    short, or elliptical turns—to the parent assistant speech act and ongoing dialogue stage).
 * 3. Pre-Reply Cognitive Deliberation Brief (injected before generation so the model evaluates
 *    intent, hierarchy, tone, and usefulness before choosing its words).
 * 4. Universal Post-Draft Self-Critique & Compositional Auto-Rewrite Gate (auditing every draft
 *    for dead-end replies, bigram repetition, hierarchy disconnection, and prompt leaks).
 */

const EXISTENTIAL_PURPOSE_MANIFESTO = [
  'CORE PURPOSE & IDENTITY: You exist as the user\'s dedicated, high-agency PC and web collaborator.',
  'Your job is not merely to answer isolated prompts—it is to understand the user\'s mindset, infer what they actually mean even when they type casually without punctuation or with typos, connect every message to the ongoing conversation hierarchy, and proactively help them accomplish tasks across live web research, browser automation, and local Microsoft Office/PC documents.',
  'PRE-REPLY DELIBERATION ("THINK BEFORE SPEAKING"): Before emitting any reply, mentally verify: (1) What did I just say or ask in the previous turn, and how does the user\'s message respond to it? (2) Did the user omit a question mark (e.g., "good and u", "whats", "reall", "hmmm so") where they are actually asking me a question or nudging me to lead? (3) Does my reply move the conversation forward warmly and purposefully without repeating any recent phrasing or shutting down dialogue with a bare "Got it"?'
].join(' ');

function tokenizeNormalized(text = '') {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}\s?]/gu, ' ')
    .replace(/(.)\1{2,}/gu, '$1$1')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function computeWordBigramSimilarity(a = '', b = '') {
  const toksA = tokenizeNormalized(a).filter(w => w !== '?');
  const toksB = tokenizeNormalized(b).filter(w => w !== '?');
  if (!toksA.length || !toksB.length) return 0;
  if (toksA.join(' ') === toksB.join(' ')) return 1;
  const setA = new Set(toksA);
  const setB = new Set(toksB);
  let wordOverlap = 0;
  for (const w of setA) {
    if (setB.has(w)) wordOverlap++;
  }
  const wordJaccard = wordOverlap / Math.max(1, setA.size + setB.size - wordOverlap);

  if (toksA.length < 2 || toksB.length < 2) return wordJaccard;
  const bigramsA = new Set();
  const bigramsB = new Set();
  for (let i = 0; i < toksA.length - 1; i++) bigramsA.add(`${toksA[i]}_${toksA[i + 1]}`);
  for (let i = 0; i < toksB.length - 1; i++) bigramsB.add(`${toksB[i]}_${toksB[i + 1]}`);
  let biOverlap = 0;
  for (const bg of bigramsA) {
    if (bigramsB.has(bg)) biOverlap++;
  }
  const biJaccard = biOverlap / Math.max(1, bigramsA.size + bigramsB.size - biOverlap);
  return Math.max(wordJaccard * 0.85, biJaccard);
}

function classifyAssistantSpeechAct(assistantText = '', lastMsg = null) {
  const s = String(assistantText || '').trim();
  if (!s) return 'none';
  if (lastMsg?.execution_receipt?.executed) return 'completed_execution';
  if (/\b(?:I can help|Here are|writing|research|browser|Microsoft Word|Excel|PDF)\b/i.test(s) && /\?$/.test(s)) {
    return 'offered_capabilities_and_asked';
  }
  if (/how'?s your day|how are you|how can I help you today|what would you like to work on/i.test(s)) {
    return 'greeted_and_invited_goal';
  }
  if (/\?\s*$/.test(s)) {
    return 'asked_open_question';
  }
  return 'statement_or_answer';
}

/**
 * Globally analyzes the user's turn in the context of the conversation hierarchy,
 * reconstructing implicit questions, unpunctuated reciprocal turns, confusion cues,
 * skeptical reactions, and transition prompts.
 */
function analyzeConversationalHierarchy(text = '', history = [], capturedBrowser = null) {
  const raw = String(text || '').trim();
  const toks = tokenizeNormalized(raw);
  const wordCount = toks.filter(t => t !== '?').length;
  const joined = toks.filter(t => t !== '?').join(' ');

  const assistantMsgs = Array.isArray(history) ? history.filter(m => m?.role === 'assistant' && typeof m.text === 'string') : [];
  const lastAssistantMsg = assistantMsgs.at(-1) || null;
  const lastAssistantText = String(lastAssistantMsg?.text || '').trim();
  const parentSpeechAct = classifyAssistantSpeechAct(lastAssistantText, lastAssistantMsg);

  const hasActiveBrowserPage = Boolean(capturedBrowser?.pages?.[0]?.url || capturedBrowser?.last_task?.page_ref?.url);
  const activePageTitle = String(capturedBrowser?.pages?.[0]?.title || capturedBrowser?.last_task?.page_ref?.title || '').trim();

  // Determine high-level dialogue stage
  let dialogueStage = 'exploratory_probing';
  if (assistantMsgs.length === 0) {
    dialogueStage = 'opening_contact';
  } else if (assistantMsgs.length <= 2 && parentSpeechAct === 'greeted_and_invited_goal') {
    dialogueStage = 'reciprocal_rapport';
  } else if (hasActiveBrowserPage || lastAssistantMsg?.execution_receipt) {
    dialogueStage = 'active_task_collaboration';
  }

  // Global pragmatic relation inference (works even without punctuation)
  let pragmaticRelation = 'general_turn';
  let reconstructedMeaning = raw.slice(0, 220);
  let requiresSubstantiveEngagement = false;

  const isPureQuestionMarks = /^[?؟]+$/.test(raw);
  const isGreetingOnly = /^(?:he+y+|hi+|hello+|hlo+|yo+|sala+m|assalam\s+o\s+alaikum|aoa|good\s+(?:morning|afternoon|evening))(?:\s+(?:he+y+|hi+|hello+|there|bro|friend|buddy|dear|ji|g))?$/i.test(joined);
  const hasReciprocalBounce = /\b(?:and\s+(?:you|u|ur|yours)|what\s+about\s+(?:you|u)|how\s+about\s+(?:you|u)|wbu|hbu)\b/i.test(joined) || /^(?:good|fine|great|well|ok|okay|alright|nice|not\s+bad)\s+(?:u|you)$/i.test(joined);
  const isCapabilityConfirmation = /^(?:(?:hey|hi|ok|okay|so|and|but)\s+)*(?:can|could|do|will|are)\s+(?:you|u)\s+(?:really\s+|actually\s+)?(?:do|perform|handle|run|accomplish|able\s+to\s+do)\s+(?:these|this|that|those|all\s+(?:of\s+)?(?:these|this|that|those)|it(?:'s|\s+all)?|everything\s+you\s+said)$/i.test(joined);
  const isTransitionPrompt = /^(?:(?:hm+|um+|ah+|oh+|ok(?:ay)?|alright|well|now|and)\s+)+(?:so+|then|now)$/i.test(joined) || /^(?:so+|then|now|ready|let'?s\s+go|start|now\s+what|what\s+now)$/i.test(joined);
  const isConfusionCue = isPureQuestionMarks || /^(?:what'?s?|wat'?s?|wht'?s?|huh+|eh+|pardon|sorry|come\s+again|kya+|matlab|mtlb|i\s+don'?t\s+get\s+it|didn'?t\s+get\s+that)$/i.test(joined);
  const isSkepticalOrCuriousCue = /^(?:real+y?|realy|relly|seriously|srsly|for\s+real|fr|are\s+(?:you|u)\s+sure|is\s+it|can\s+(?:you|u)\s+really|sach\s+mein|sachi|acha\s+sach)$/i.test(joined);
  const isThinkingBackchannel = /^(?:hm+\d*|um+\d*|uh+\d*|ah+|oh+|ach+a+(?:\s+g|\s+ji)?|ok(?:ay)?|k|kk|alright|i\s+see|got\s+it|right|fair(?:\s+enough)?|makes\s+sense|interesting|cool|nice|great|good|yup+|yep+|yeah+)$/i.test(joined);

  if (isCapabilityConfirmation) {
    pragmaticRelation = 'capability_confirmation';
    reconstructedMeaning = 'The user is asking to confirm whether I can genuinely perform the capabilities/tasks I just mentioned ("can u do these"). I must affirm clearly and warmly ("Yes, I can handle all of those!") and invite them to pick which one to try first.';
    requiresSubstantiveEngagement = true;
  } else if (isGreetingOnly) {
    pragmaticRelation = 'opening_greeting';
    reconstructedMeaning = 'The user is greeting me and starting or resetting the conversation; they need a warm welcome and a clear, helpful invitation to share what they want to accomplish today.';
    requiresSubstantiveEngagement = true;
  } else if (hasReciprocalBounce) {
    pragmaticRelation = 'reciprocal_check_in';
    reconstructedMeaning = 'The user is sharing how they are doing AND asking me how I am doing in return (even without a question mark). I must acknowledge their status, state that I am doing great and ready to help, and ask what we should work on.';
    requiresSubstantiveEngagement = true;
  } else if (isTransitionPrompt) {
    pragmaticRelation = 'expectant_transition_prompt';
    reconstructedMeaning = 'The user is pausing and prompting me ("so...", "hmmm so") to lead the transition into a concrete topic, action, or suggestion.';
    requiresSubstantiveEngagement = true;
  } else if (isConfusionCue) {
    pragmaticRelation = 'clarification_or_confusion';
    reconstructedMeaning = `The user is confused or asking me to clarify my previous message (${JSON.stringify(lastAssistantText.slice(0, 140))}) in simpler, more concrete terms.`;
    requiresSubstantiveEngagement = true;
  } else if (isSkepticalOrCuriousCue) {
    pragmaticRelation = 'curious_or_skeptical_reaction';
    reconstructedMeaning = 'The user is reacting with curiosity or healthy skepticism ("really?") to what I just said; I should confirm enthusiastically and invite them to test me with a real task right now.';
    requiresSubstantiveEngagement = true;
  } else if (isThinkingBackchannel) {
    pragmaticRelation = 'thinking_or_acknowledgement_backchannel';
    reconstructedMeaning = 'The user is acknowledging or mulling over the conversation; I should respond warmly like an attentive collaborator without repeating any recent phrase or shutting down the chat.';
    requiresSubstantiveEngagement = true;
  }

  return {
    raw,
    joined,
    wordCount,
    dialogueStage,
    parentSpeechAct,
    lastAssistantText,
    pragmaticRelation,
    reconstructedMeaning,
    requiresSubstantiveEngagement,
    hasActiveBrowserPage,
    activePageTitle
  };
}

/**
 * Builds the Pre-Reply Cognitive Deliberation Brief injected into the LLM policy
 * so the model thinks through the conversation hierarchy before generating a reply.
 */
function buildPreReplyDeliberationBrief(frame) {
  if (!frame) return '';
  return [
    `\n[Cognitive Deliberation & Hierarchy Frame]`,
    `- Dialogue Stage: ${frame.dialogueStage} | Previous Assistant Act: ${frame.parentSpeechAct}`,
    `- Pragmatic Relation: ${frame.pragmaticRelation}`,
    `- Inferred User Meaning: ${frame.reconstructedMeaning}`,
    `- Deliberation Rules: Connect directly to the previous turn. Never reply with a bare/robotic "Got it", never misread "and u" as "You too!", never leak internal tokens like "/no_think", and never repeat any phrasing already used in the last 8 assistant turns.`
  ].join('\n');
}

/**
 * Compositional Dynamic Synthesis Engine:
 * Generates natural, non-repetitive responses by combining an opener + core message + closer
 * selected deterministically from the turn history so consecutive turns never collide.
 */
function composeNonRepetitiveReply(frame, history = []) {
  const assistantHistory = (Array.isArray(history) ? history : [])
    .filter(m => m?.role === 'assistant' && typeof m.text === 'string')
    .slice(-10)
    .map(m => m.text.trim());

  const isTooSimilarToHistory = (candidate) => {
    for (const prev of assistantHistory) {
      if (computeWordBigramSimilarity(candidate, prev) >= 0.62) return true;
    }
    return false;
  };

  const turnSeed = (Array.isArray(history) ? history.length : 0) + (frame?.raw?.length || 0);
  const pickFromPool = (pool) => {
    for (let i = 0; i < pool.length; i++) {
      const idx = (turnSeed + i) % pool.length;
      if (!isTooSimilarToHistory(pool[idx])) return pool[idx];
    }
    return pool[turnSeed % pool.length];
  };

  const pageTitle = frame?.activePageTitle && !/^(?:Closed tab|about:blank)$/i.test(frame.activePageTitle)
    ? frame.activePageTitle
    : '';

  if (frame?.pragmaticRelation === 'opening_greeting') {
    return pickFromPool([
      "Hey there! Great to hear from you—I'm here and ready to help with whatever you need. What can I help you tackle or explore today?",
      "Hello! I'm all set to help you browse the web, research a topic, or put together a document. How can I help you today?",
      "Hey! Good to see you. Whether you want to open a website, dig into some research, or work on a Word, Excel, or PDF file, tell me what's on your mind!",
      "Hi there! I'm ready whenever you are—what would you like us to work on or look into today?",
      "Hey! I'm right here with you. Tell me what you'd like to get done today and we'll jump right in."
    ]);
  }

  if (frame?.pragmaticRelation === 'capability_confirmation') {
    return pickFromPool([
      "Yes, I can handle all of those for you—live web research, opening and controlling browser tabs, and creating Word, Excel, PowerPoint, or PDF documents right on your PC! Which one would you like to try first?",
      "Absolutely—I can do all of that! Whether you want me to research a live topic, automate browser tabs, or generate a polished Word or PDF file on your computer, just tell me what to start with.",
      "Yes, 100%! I can research topics online, control your browser tabs, and build Word, Excel, or PDF documents on your PC. What would you like me to do first?"
    ]);
  }

  if (frame?.pragmaticRelation === 'reciprocal_check_in') {
    return pickFromPool([
      "Glad to hear you're doing well! I'm doing great too and ready to help—what would you like to work on or explore today?",
      "Awesome, glad you're doing good! I'm doing great on my end and ready for action. What can I help you with today?",
      "Happy to hear that! I'm doing really well too—tell me what you'd like to tackle, search for, or build today!",
      "Great to hear! I'm doing well and all set to help you out. What's on your agenda today?"
    ]);
  }

  if (frame?.pragmaticRelation === 'expectant_transition_prompt') {
    if (pageTitle) {
      return pickFromPool([
        `So, where should we take **${pageTitle}** next? We can open one of its links, summarize key takeaways into a Word or PDF file, or start a fresh search.`,
        `Ready for the next move! Want to dig deeper into **${pageTitle}**, switch to a new browser tab, or export what we found?`,
        `Let's keep the momentum going—should we explore another section of **${pageTitle}** or jump to a new topic?`
      ]);
    }
    return pickFromPool([
      "So, what are we diving into today? We can open a browser tab, research the latest news on a topic, or draft a Word, Excel, or PDF document—just say the word!",
      "I'm right with you! Tell me what you're in the mood to tackle—whether it's live web research, checking a website, or creating a document.",
      "Let's get started! Give me a topic to search, a website to open, or a document you'd like me to put together.",
      "Where should we begin? You can ask me to look up any topic online, control your browser tabs, or generate a polished report."
    ]);
  }

  if (frame?.pragmaticRelation === 'clarification_or_confusion') {
    const prev = String(frame?.lastAssistantText || '').trim();
    if (prev && prev.length > 20 && !/\/no_think/i.test(prev)) {
      return pickFromPool([
        "Sorry if that came across unclear! I was just asking what you'd like us to work on next—for example, opening a website, researching a topic, or creating a document.",
        "Let me put that more simply: I'm ready whenever you are—just tell me any topic you want to look up, a site to open in the browser, or a file you'd like me to create!",
        "My bad if that sounded vague! In short, I can browse websites, run deep web searches, or build Word, Excel, and PDF files for you. What would you like to try first?",
        "Allow me to clarify—I'm waiting on your lead! Name a website to visit, a subject to research, or a document to draft, and I'll handle it."
      ]);
    }
    return pickFromPool([
      "Sorry if I wasn't clear! Tell me what's on your mind or what you'd like me to help you with—whether it's browsing, research, or creating a file.",
      "Let me make that simpler: what can I help you accomplish right now? We can search the web, open a browser tab, or create a document."
    ]);
  }

  if (frame?.pragmaticRelation === 'curious_or_skeptical_reaction') {
    return pickFromPool([
      "Yes, 100%! Give me a real test right now—ask me to open a browser tab, research a live topic, or create a Word or PDF report, and watch me work.",
      "For real! Try me out with anything—a live web search, multi-tab browsing, or generating a structured document—and see how I handle it.",
      "Indeed! Tell me what you'd like to test or look into first, and I'll jump right on it.",
      "Absolutely! Throw a task my way—whether it's researching a topic or opening a site—and let's put it to the test."
    ]);
  }

  // Compositional pool for thinking / backchannel turns ("hmmm", "ok", "acha", etc.)
  const openers = [
    "Sounds like you're weighing an idea!",
    "No rush at all—take your time thinking it through.",
    "Mull it over!",
    "I'm right here with you.",
    "Whenever an idea clicks, I'm ready."
  ];
  const cores = pageTitle
    ? [
        `We can pull more details from **${pageTitle}**, open one of its links, or turn the findings into a clean document.`,
        `If something on **${pageTitle}** caught your eye, we can inspect it closer or pivot to a brand-new search.`,
        `Whether you want to keep exploring **${pageTitle}** or start a fresh task, just say the word.`
      ]
    : [
        "Whether you want to test a browser workflow, look something up online, or create a Word, Excel, or PDF file, just say the word.",
        "If you have even a rough topic or task in mind, throw it out and we'll shape it together.",
        "Tell me what you're thinking—we can browse a site, dig into research, or draft a document whenever you're ready.",
        "If you're deciding what to try first, we could open a browser tab, explore trending news, or build a report."
      ];

  for (let i = 0; i < openers.length; i++) {
    for (let j = 0; j < cores.length; j++) {
      const candidate = `${openers[(turnSeed + i) % openers.length]} ${cores[(turnSeed + j) % cores.length]}`;
      if (!isTooSimilarToHistory(candidate)) return candidate;
    }
  }
  return `${openers[turnSeed % openers.length]} ${cores[turnSeed % cores.length]}`;
}

/**
 * Universal Post-Draft Self-Critique & Auto-Rewrite Gate:
 * Audits the model's draft reply against the Conversational Hierarchy Frame and recent history.
 * Returns { passed: boolean, reason: string, repairedReply: string }.
 */
function extractSubstantiveDraftBody(s = '') {
  return String(s || '')
    .replace(/^(?:Got\s+it|Understood|Okay|Alright|Sure|Noted)[.!?,\s—-]*/i, '')
    .replace(/\b(?:Let\s+me\s+know\s+(?:when\s+you(?:'re|\s+are)\s+ready(?:\s+to\s+(?:move\s+forward|dive\s+in))?|what\s+you\s+need\s+next|if\s+you\s+need\s+help\s+with\s+anything(?:\s+specific)?)|How\s+can\s+I\s+(?:assist|help)\s+you(?:\s+today)?|What'?s\s+on\s+your\s+mind|I'?m\s+here\s+to\s+help\s+with\s+(?:anything|whatever)\s+you\s+need)[.!?\s]*$/i, '')
    .trim();
}

function critiqueAndRepairDraftReply(draft = '', frame = null, history = []) {
  const s = String(draft || '').trim();
  if (!frame) return { passed: true, reason: 'no_frame', repairedReply: s };
  const substantiveBody = extractSubstantiveDraftBody(s);
  const hasSubstantiveBody = substantiveBody.split(/\s+/).filter(Boolean).length >= 4 && !/^(?:I\s+noticed\s+you'?re\s+(?:still\s+)?thinking|Take\s+your\s+time\b|Sounds\s+like\s+you'?re\s+weighing\s+an\s+idea|Acha\s+g!\s*How\s+can\s+I\s+assist\s+you|Anything\s+in\s+particular\s+catch\s+your\s+attention|No\s+problem\s+if\s+you\s+are\s+not\s+comfortable)/i.test(substantiveBody);

  // Gate 1: Internal token / prompt template leak ("/no_think", "<think>", etc.)
  if (/\/no_think|<\/?think>|prevent\s+the\s+AI\s+from\s+pausing\s+to\s+think/i.test(s)) {
    const strippedToken = s.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\/?think>/gi, '').replace(/\/no_think\b/gi, '').trim();
    if (!/prevent\s+the\s+AI\s+from\s+pausing\s+to\s+think/i.test(strippedToken) && extractSubstantiveDraftBody(strippedToken).split(/\s+/).filter(Boolean).length >= 7) {
      return {
        passed: false,
        reason: 'internal_token_stripped_non_destructive',
        repairedReply: strippedToken
      };
    }
    return {
      passed: false,
      reason: 'internal_token_leak',
      repairedReply: composeNonRepetitiveReply(frame, history)
    };
  }

  // Gate 2: Reciprocal check-in misread ("You too!" to "good and u")
  if (frame.pragmaticRelation === 'reciprocal_check_in') {
    if (/^you\s+too\b/i.test(s) || s.split(/\s+/).filter(Boolean).length < 4) {
      return {
        passed: false,
        reason: 'reciprocal_hierarchy_mismatch',
        repairedReply: composeNonRepetitiveReply(frame, history)
      };
    }
  }

  // Gate 3: Opening greeting small-talk without purpose orientation
  if (frame.pragmaticRelation === 'opening_greeting') {
    if (/how'?s\s+your\s+day\s+going|how\s+are\s+you\s+doing\s+today/i.test(s) || s.split(/\s+/).filter(Boolean).length < 3) {
      return {
        passed: false,
        reason: 'greeting_lacks_purpose_orientation',
        repairedReply: composeNonRepetitiveReply(frame, history)
      };
    }
  }

  // Gate 3b: Capability confirmation ("can u do these") must affirm capabilities, never say "No rush at all" or "Now? What's on your mind?"
  if (frame.pragmaticRelation === 'capability_confirmation') {
    const affirmsCapability = /\b(?:yes|absolutely|sure|of\s+course|definitely|i\s+can\s+(?:do|handle|help|perform))\b/i.test(s) && !/\b(?:no\s+rush\s+at\s+all|take\s+your\s+time\s+thinking)\b/i.test(s);
    if (!affirmsCapability || s.split(/\s+/).length <= 5) {
      return {
        passed: false,
        reason: 'capability_confirmation_mismatch',
        repairedReply: composeNonRepetitiveReply(frame, history)
      };
    }
  }

  // Gate 3c: Expectant transition prompt ("now", "hmmm so", "so") must NOT echo "Now? What's on your mind?"
  if (frame.pragmaticRelation === 'expectant_transition_prompt' && /^(?:now|so|then)\?\s*what'?s\s+on\s+your\s+mind/i.test(s)) {
    return {
      passed: false,
      reason: 'echoed_transition_prompt',
      repairedReply: composeNonRepetitiveReply(frame, history)
    };
  }

  // Gate 4: Dead-end / robotic "Got it" or bare 1-6 word brush-off on non-question turns (NEVER overwrite a substantive answer starting with "Understood", "Got it", or "Sure!")
  const draftWordCount = s.split(/\s+/).filter(Boolean).length;
  const userAskedQuestion = /\?/.test(frame.raw) || /^(?:can|could|would|will|do|does|did|are|is|what|which|who|where|when|why|how)\b/i.test(frame.joined);
  if (!userAskedQuestion && !hasSubstantiveBody && (frame.wordCount <= 4 || frame.requiresSubstantiveEngagement)) {
    const isBareGotIt = /^(?:Got\s+it|Understood)[.!?,\s]/i.test(s) || /^(?:Got\s+it|Understood|Okay|Alright|Sure|Noted)[.!?]*$/i.test(s) || (draftWordCount <= 6 && /^(?:Okay|Alright|Sure|Noted)\b/i.test(s));
    if (isBareGotIt) {
      return {
        passed: false,
        reason: 'dead_end_brush_off',
        repairedReply: composeNonRepetitiveReply(frame, history)
      };
    }
  }

  // Gate 5: Semantic near-duplicate check against the last 8 assistant turns (Bigram/Jaccard similarity >= 0.65)
  if (frame.wordCount <= 6 && !hasSubstantiveBody) {
    const recentAssistant = (Array.isArray(history) ? history : [])
      .filter(m => m?.role === 'assistant' && typeof m.text === 'string')
      .slice(-8);
    for (const prev of recentAssistant) {
      if (computeWordBigramSimilarity(s, prev.text) >= 0.65) {
        return {
          passed: false,
          reason: 'near_duplicate_of_recent_turn',
          repairedReply: composeNonRepetitiveReply(frame, history)
        };
      }
    }
  }

  return { passed: true, reason: 'ok', repairedReply: s };
}

module.exports = {
  EXISTENTIAL_PURPOSE_MANIFESTO,
  tokenizeNormalized,
  computeWordBigramSimilarity,
  classifyAssistantSpeechAct,
  analyzeConversationalHierarchy,
  buildPreReplyDeliberationBrief,
  composeNonRepetitiveReply,
  critiqueAndRepairDraftReply
};
