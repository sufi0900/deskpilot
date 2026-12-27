// Local provider only. Never included in ChatGPT or Gemini requests.
function extractBestPassage(src = {}, maxLen = 360) {
  const passage = String(src.extracted_passage || "").trim();
  const rawSnip = String(src.snippet || src.excerpt || "").trim();
  const deepIdx = rawSnip.indexOf("Deep-read excerpt:");
  let combined = rawSnip;
  if (passage) {
    combined = rawSnip && !rawSnip.includes(passage.slice(0, 60)) ? `${passage} | ${rawSnip}` : passage;
  } else if (deepIdx !== -1) {
    const deepPart = rawSnip.slice(deepIdx + "Deep-read excerpt:".length).trim();
    const headPart = rawSnip.slice(0, deepIdx).replace(/[|\s]+$/, "").trim();
    combined = headPart ? `${deepPart} (${headPart})` : deepPart;
  }
  return combined.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function localGuidance({ searchActive = false, result = {}, priorEvidence = [], compact = false, userText = "" } = {}) {
  const wantsNoLinks = /\b(?:don'?t\s+give\s+(?:me\s+)?links?|no\s+links?|without\s+links?|just\s+summarize|summarize\s+(?:me\s+)?(?:these|them|this|those))\b/i.test(String(userText || ""));
  const isModelComparison = /\b(?:vs\.?|versus|compare|comparison|strongest|most\s+powerful|best\s+.*model|communit(?:y|ies)|leaderboard)\b/i.test(String(userText || ""));
  const style = "\n\nLocal conversation guidance: Reply naturally in your own words with standard sentence/noun capitalization (OpenAI, Claude, Gemini, Qwen). Match depth to the query, avoid emoji or filler offers, and never call real actions simulated." + (wantsNoLinks ? " When asked for a summary without links: synthesize the findings in plain text without raw URL lists." : "");
  const isPureSocialTurn = !searchActive && /^(?:thanks|thank\s+you|shukriya|hi+|hello+|hey+|bye|goodbye|ok(?:ay)?|oh+|ah+|hmm+\d*|now\s+what|good(?:\s+and\s+u)?)[.!?\s]*$/i.test(String(userText || "").trim());
  const maxPrior = isPureSocialTurn ? 0 : (searchActive && Array.isArray(result.sources) && result.sources.length ? 1 : (compact ? 4 : 5));
  const priorExcerptLen = searchActive ? 130 : (compact ? 260 : 280);
  const trimmedPrior = Array.isArray(priorEvidence)
    ? priorEvidence.slice(0, maxPrior).map((s, idx) => ({
        id: idx + 1,
        title: String(s.title || "").slice(0, 95),
        ...(wantsNoLinks ? {} : { url: String(s.url || "").slice(0, 140) }),
        ...(!compact && (s.published_at || s.published_date) ? { published_at: String(s.published_at || s.published_date).slice(0, 32) } : {}),
        ...(!compact && s.release_status ? { release_status: s.release_status } : {}),
        excerpt: extractBestPassage(s, priorExcerptLen)
      }))
    : [];
  const priorBlock = trimmedPrior.length
    ? "\nPrior search evidence:\n" + JSON.stringify(trimmedPrior)
    : "";
  if (!searchActive) return style + priorBlock;
  const maxSrc = compact ? 4 : 6;
  const srcExcerptLen = compact ? 195 : 320;
  const sources = (Array.isArray(result.sources) ? result.sources : []).slice(0, maxSrc).map((s, i) => ({
    id: i + 1,
    title: String(s.title || "").slice(0, compact ? 85 : 160),
    ...(wantsNoLinks ? {} : { url: String(s.url || "").slice(0, compact ? 130 : 300) }),
    ...(!compact && (s.published_at || s.published_date) ? { published_at: String(s.published_at || s.published_date).slice(0, 32) } : {}),
    ...(!compact && s.authority_tier ? { authority_tier: s.authority_tier } : {}),
    ...(!compact && s.release_status ? { release_status: s.release_status } : {}),
    excerpt: extractBestPassage(s, srcExcerptLen)
  }));
  const compRule = isModelComparison
    ? " Lead with a 2–3 sentence verdict, a Markdown comparison table, category winners, and clickable [Title](URL) citations."
    : wantsNoLinks
      ? " Synthesize in plain text without raw URL lists."
      : " Synthesize and compare findings across titles and excerpts with clickable [Title](URL) citations; never invent model sizes.";
  const temporalRule = compact
    ? ""
    : " Current Date: November 2026; 2025–2026 releases in these sources override your 2024/2025 training cutoff—never call a released model speculative or unreleased.";
  return (
    style +
    priorBlock +
    "\n\nPublic search evidence (live web search is DONE; these are search titles and excerpts, not full-page reads):" +
    compRule +
    temporalRule +
    "\n" +
    JSON.stringify({ query: String(result.query || "").slice(0, 100), sources })
  );
}
module.exports = { localGuidance, extractBestPassage };
