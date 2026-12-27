// Sub-Phase 2A + Phase 3C: Adaptive Response Depth Controller & Frontier Conversation Style Exemplars for PC Voice Agent.
// Dynamically classifies each conversational or research turn into one of 4 depth tiers:
// 1. micro_social         (1-2 natural sentences, zero emojis/lists)
// 2. direct_answer        (crisp direct answer + concise supporting facts)
// 3. structured_synthesis (250-600 words with categorized sections/numbered items + clickable [Title](URL) links)
// 4. deep_comprehensive   (600-1500+ words with ### section headings, tables, examples, and deep analysis)

const DEEP_COMPREHENSIVE_PATTERNS=/\b(in\s+detail|in[-\s]depth|detailed|deep\s+dive|complete\s+guide|comprehensive|everything\s+about|thorough(?:ly)?|step[-\s]by[-\s]step|full\s+(?:breakdown|explanation|analysis|guide|list|summary|report)|explain\s+how.*works\s+in\s+detail|compare\s+and\s+contrast.*in\s+detail|all\s+\d+\s+(?:tools|items|features|models|ways)|elaborate\s+on|walk\s+me\s+through|architecture\s+of|implement(?:ation)?|(?:vs\.?|versus).*strongest|strongest.*(?:model|ai|community|communities)|consider(?:ed)?\s+by\s+communit(?:y|ies|es))\b/i;

const STRUCTURED_SYNTHESIS_PATTERNS=/\b(compare|comparison|difference\s+between|diff\s+b\/w|diff\s+between|vs\.?|versus|pros\s+and\s+cons|latest|newest|trending|release|tools?|generators?|models?|summarize|summary|research|search\s+for|what\s+are\s+the\s+best|top\s+\d+|overview\s+of|explain|teach|strongest|most\s+powerful|leaderboard|benchmarks?)\b/i;

const MICRO_SOCIAL_PATTERNS=/^(?:hi|hello|hey|salam|assalam[- ]?o[- ]?alaikum|aoa|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you|good|g00d|very\s+good|that'?s\s+(?:good|nice|great|cool)|thats\s+(?:i\s+think\s+)?nice(?:\s+of\s+(?:u|you))?|sounds\s+good|makes\s+sense|understood|i\s+see|perfect|awesome|excellent|fine|thanks|thank\s+you|shukriya|ok|okay|ohk|sure|yes|no|yep|nope|got\s+it|alright|cool|nice|great|bye|goodbye|see\s+you|oh+|oh\s+really|really|ah+|uh+|hmm+\d*|hmmm+\d*|wait|hold\s+on|now\s+what)[.!?\s]*$/i;


const CODING_AND_ENGINEERING_PATTERNS=/\b(write\s+(?:a\s+|the\s+)?(?:code|script|program|function|class|component|api|query|html|css|python|javascript|typescript|react|node)|debug|refactor|fix\s+(?:this\s+|the\s+)?(?:code|bug|error|exception|script)|implement|algorithm|leetcode|data\s+structure|regex|sql\s+query|dockerfile|bash\s+script|powershell)\b/i;

const FRONTIER_CODING_EXEMPLAR=`Formatting pattern for coding, debugging, and software engineering requests:
- Open with a concise 1–2 sentence **Approach / Root-Cause Summary**.
- Provide **complete, runnable, well-structured code** inside a fenced language block (e.g., \`\`\`python or \`\`\`javascript) with clear variable names and zero placeholder omissions (never leave "// ... rest of code").
- Follow with a brief **How It Works & Key Edge Cases** section, and note that you can save the script, documentation, PDF, or ZIP archive directly to the user's PC on request.`;

const FRONTIER_CATEGORY_EXEMPLAR=`Formatting pattern for tool/product/concept roundups and model comparisons:
- Open with a 2–3 sentence direct verdict answering the user's core question.
- When comparing AI models or ecosystems (e.g., ChatGPT vs. Gemini vs. Claude), include a **Latest Model Lineup Table** and a **Category Winner & Community Consensus Table** (Coding, Reasoning/Math, Multimodal/Context, Writing, Speed/Value).
- Group items into 3–5 meaningful categories with "- **Name**: Concrete strength and primary use case" (never repeat the tool name as a sub-bullet under itself).`;

function classifyResponseDepth(text='',history=[],{searchActive=false,hasBrowserTask=false}={}){
 const clean=String(text||'').trim().replace(/\b(?:teh|tje)\b/gi,'the');
 const words=clean.split(/\s+/).filter(Boolean).length;
 const isToolOrLandscapeRoundup=/\b(?:tools?|apps?|platforms?|software|generators?|models?|trending|best|top|strongest|vs\.?|versus|compare)\b/i.test(clean);
 const isCodingRequest=CODING_AND_ENGINEERING_PATTERNS.test(clean);

 if(MICRO_SOCIAL_PATTERNS.test(clean)&&!searchActive){
  return {
   tier:'micro_social',
   targetWords:'10–30 words',
   guidance:'Response depth (micro_social): Reply warmly and naturally in 1–2 concise sentences in your own words. Do not use bullet points, headings, capability menus, or decorative emojis.'
  };
 }

 if(DEEP_COMPREHENSIVE_PATTERNS.test(clean)||words>=35||(searchActive&&/\b(?:all|every|complete|detailed|full|comparison|compare|vs\.?|versus|strongest|communit(?:y|ies|es))\b/i.test(clean))){
  return {
   tier:'deep_comprehensive',
   targetWords:'600–1,500+ words',
   guidance:'Response depth (deep_comprehensive): The user wants a thorough, comprehensive, expert-level response. Organize your answer with clear ### section headings, a structured Markdown comparison table where relevant, concrete technical/factual specifics, practical examples, and clickable [Title](URL) links for all cited sources. Do not stop at a brief summary—cover every aspect thoroughly.'+(isToolOrLandscapeRoundup?'\n'+FRONTIER_CATEGORY_EXEMPLAR:'')+(isCodingRequest?'\n'+FRONTIER_CODING_EXEMPLAR:'')
  };
 }

 if(searchActive||STRUCTURED_SYNTHESIS_PATTERNS.test(clean)||isCodingRequest){
  return {
   tier:'structured_synthesis',
   targetWords:'250–650 words',
   guidance:'Response depth (structured_synthesis): Lead with a clear direct answer, followed by a well-structured categorized breakdown or compact Markdown comparison table covering the key points, exact names/versions, and clickable [Title](URL) source links.'+(isToolOrLandscapeRoundup?'\n'+FRONTIER_CATEGORY_EXEMPLAR:'')+(isCodingRequest?'\n'+FRONTIER_CODING_EXEMPLAR:'')
  };
 }

 return {
  tier:'direct_answer',
  targetWords:'60–220 words',
  guidance:'Response depth (direct_answer): Answer the question directly in the opening sentence and provide clear, accurate supporting details.'
 };
}

function buildResponseDepthNote(text='',history=[],options={}){
 const profile=classifyResponseDepth(text,history,options);
 if(options.compact){
  if(profile.tier==='deep_comprehensive'){
   return '\nDepth: Provide a thorough, detailed multi-section answer (direct verdict, Markdown comparison table, ### headings, concrete facts, and clickable [Title](URL) links).';
  }
  if(profile.tier==='structured_synthesis'){
   return '\nDepth: Provide a structured, categorized breakdown or comparison table with bold names, specific strengths, and clickable [Title](URL) links.';
  }
  return '';
 }
 return '\n'+profile.guidance;
}

module.exports={classifyResponseDepth,buildResponseDepthNote,FRONTIER_CATEGORY_EXEMPLAR};
