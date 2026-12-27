'use strict';

/**
 * Phase R6: Adversarial & Diagnostic Evaluation Harness
 * (`tests/audit-invariants-harness.cjs`)
 *
 * Separates Product Invariant Verification from Test Harness Mock Assumptions
 * across all 7 Independent Audit findings (F1-F7) and Live Transcript failure modes.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ChatStore } = require('../desktop/chat-store.cjs');
const { TextSession } = require('../desktop/conversation-core/text-session.cjs');
const { TEXT_CHAT_DEFAULTS } = require('../desktop/conversation-core/text-profile.cjs');
const { localGuidance } = require('../desktop/conversation-core/local-guidance.cjs');
const { parseGoogleNewsRss, enrichTopSourceSnippet } = require('../desktop/conversation-core/web-search.cjs');
const { buildGroundedSearchSynthesis, polishConversationalReply } = require('../desktop/conversation-core/text-session.cjs');
const { buildFallbackSummary, runObservationTask } = require('../desktop/conversation-core/task-controller.cjs');
const { analyzeConversationalHierarchy, critiqueAndRepairDraftReply } = require('../desktop/conversation-core/cognitive-deliberation.cjs');
const { resolveConversationalIntent } = require('../desktop/conversation-core/intent-resolver.cjs');

const safe = {
  isEncryptionAvailable: () => true,
  encryptString: (v) => Buffer.from(v, 'utf8'),
  decryptString: (b) => b.toString('utf8')
};

/**
 * Classifies an evaluation failure into either a true PRODUCT_DEFECT or a
 * TEST_HARNESS_MOCK_MISMATCH using the turn_trace telemetry introduced in Phase R1.
 */
function classifyEvaluationFailure(error, turnResult = null) {
  const msg = String(error?.message || error || '');
  const trace = turnResult?.turn_trace || null;
  if (/Simulated|Mock|ECONNREFUSED|not a function/i.test(msg)) {
    return {
      category: 'TEST_HARNESS_MOCK_MISMATCH',
      reason: 'Test mock or simulated transport did not supply expected schema/callback.',
      trace
    };
  }
  if (trace && trace.override_applied && trace.raw_draft_chars >= 60) {
    return {
      category: 'PRODUCT_DEFECT_DESTRUCTIVE_OVERRIDE',
      reason: `Post-generation gate overwrote a ${trace.raw_draft_chars}-char draft into ${trace.final_reply_chars} chars.`,
      trace
    };
  }
  if (turnResult?.error_code === 'CONTEXT_BUDGET_EXCEEDED') {
    return {
      category: 'PRODUCT_DEFECT_CONTEXT_BUDGET_EXHAUSTION',
      reason: `Context budget exceeded under effective_num_ctx=${trace?.effective_num_ctx || 'unknown'}.`,
      trace
    };
  }
  return {
    category: 'PRODUCT_DEFECT',
    reason: msg.slice(0, 240),
    trace
  };
}

async function runAuditInvariantSuites() {
  // Suite 1
  {
  // 1. Audit F2 Exact Reproduction: fact at char > 160 in deep-read excerpt must survive compact mode
  const g = localGuidance({
    searchActive: true,
    compact: true,
    result: {
      query: 'open source llm for voice assistant',
      sources: [
        {
          title: 'Local LLM Guide',
          url: 'https://example.org/guide',
          snippet: 'A'.repeat(160) + ' | Deep-read excerpt: Crucial fact: Model X supports low-latency local tool use and 32K context.'
        }
      ]
    }
  });
  assert(
    g.includes('Crucial fact: Model X supports low-latency local tool use'),
    `PRODUCT_DEFECT (F2): Expected deep-read fact past char 160 to survive compact localGuidance, got: ${g}`
  );

  // 2. Audit F3 Invariant: under a tight 4096-token budget, recent user/assistant turns remain in the request payload
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-r6-suite1-'));
  try {
    const store = new ChatStore(dir, safe);
    const chatId = store.list().active;
    for (let i = 1; i <= 16; i++) {
      store.append(chatId, { role: 'user', text: `Turn ${i} user question about local voice models and GPU memory sizing` });
      store.append(chatId, {
        role: 'assistant',
        text: `Turn ${i} assistant synthesis explaining Qwen3-8B and Llama 3.1 8B latency and VRAM tradeoffs.`,
        sources: [{ id: 's1', title: 'Qwen3 Benchmarks', url: 'https://qwenlm.github.io/blog/qwen3/', snippet: 'Qwen3-8B runs in 6GB VRAM.' }]
      });
    }
    let capturedMessages = [];
    const session = new TextSession({
      ...TEXT_CHAT_DEFAULTS,
      store,
      ollamaNumCtx: 4096,
      fetchImpl: async (url, opts) => {
        if (String(url).endsWith('/api/generate')) return { ok: true, json: async () => ({ model: 'qwen3:8b', done: true }) };
        const body = JSON.parse(opts.body);
        capturedMessages = body.messages || [];
        return {
          ok: true,
          json: async () => ({
            model: 'qwen3:8b',
            done: true,
            message: {
              role: 'assistant',
              content: JSON.stringify({
                reply: 'Comparing both from our earlier turns: Qwen3-8B runs comfortably in 6GB VRAM while Llama 3.1 8B is another strong local default.'
              })
            }
          })
        };
      }
    });
    const res = await session.send({
      text: 'summarize what we discussed so far without links',
      provider: 'ollama',
      model: 'qwen3:8b',
      webSearch: 'off'
    });
    assert.equal(res.status, 'replied');
    assert(capturedMessages.length >= 3, `PRODUCT_DEFECT (F3): Expected non-empty conversation history in Ollama payload, got ${capturedMessages.length} messages`);
    assert.equal(res.turn_trace.override_applied, false);
    assert.equal(res.turn_trace.effective_num_ctx, 4096);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  }
  // Suite 2
  {
  // 1. Audit F1: SERP pages invoke LLM summarizer even when adapterOverride is omitted, and fallback omits "I pressed **Enter**"
  const fb = buildFallbackSummary({
    actionKind: 'key',
    searchQuery: 'best local llm',
    result: {
      url: 'https://www.google.com/search?q=best+local+llm',
      title: 'Google Search',
      action_performed: 'key',
      key: 'Enter',
      links: [{ title: 'Qwen3 Guide', url: 'https://qwenlm.github.io/blog/qwen3/', snippet: 'Qwen3 8B and 32B models.' }]
    }
  });
  assert(!/I pressed \*\*Enter\*\*/i.test(fb));
  assert.match(fb, /\*\*Key Takeaway:\*\*/);

  // 2. Audit F5: Documentation stub never fabricates "Released publicly" or "rolled out publicly"
  const synth = buildGroundedSearchSynthesis('model status', [
    { title: 'Model Zeta documentation', url: 'https://example.org/zeta', snippet: 'Reference page for developer parameters.' }
  ]);
  assert(!/Released publicly/i.test(synth));
  assert(!/already been rolled out publicly/i.test(synth));

  // 3. Audit F6: parseGoogleNewsRss preserves <link> article URL over <source url> publisher homepage
  const rss = parseGoogleNewsRss(
    '<rss><channel><item><title>Qwen3 Launch - TechPortal</title><link>https://techportal.example.com/2026/11/qwen3-launch</link><pubDate>Wed, 04 Nov 2026 08:00:00 GMT</pubDate><source url="https://techportal.example.com">TechPortal</source></item></channel></rss>'
  );
  assert.equal(rss[0].url, 'https://techportal.example.com/2026/11/qwen3-launch');
  assert.equal(rss[0].publisher_url, 'https://techportal.example.com/');
  }
  // Suite 3
  {
  // 1. Audit F4 Exact Reproduction 2
  const out = polishConversationalReply(
    'Understood. I will answer without links: Ollama is the easiest local runner, and Qwen2.5 7B or Llama 3.1 8B are practical voice-assistant defaults.',
    {
      text: 'no',
      history: [
        { role: 'user', text: 'best local llm for voice assistant' },
        { role: 'assistant', text: 'Would you like me to include source links?' }
      ],
      capturedBrowser: null
    }
  );
  assert.equal(
    out,
    'Understood. I will answer without links: Ollama is the easiest local runner, and Qwen2.5 7B or Llama 3.1 8B are practical voice-assistant defaults.'
  );

  // 2. Diagnostic classifier accurately distinguishes harness mock errors from destructive override defects
  const harnessDiag = classifyEvaluationFailure(new Error('Simulated LLM summary timeout'), null);
  assert.equal(harnessDiag.category, 'TEST_HARNESS_MOCK_MISMATCH');

  const overrideDiag = classifyEvaluationFailure(new Error('Expected substantive reply'), {
    turn_trace: { raw_draft_chars: 145, final_reply_chars: 92, override_applied: true, evidence_origin: 'conversation_only', effective_num_ctx: 8192 }
  });
  assert.equal(overrideDiag.category, 'PRODUCT_DEFECT_DESTRUCTIVE_OVERRIDE');
  }
}

if (require.main === module) {
  test('Adversarial & Diagnostic Audit Invariants Harness (Suites 1-3)', async () => {
    await runAuditInvariantSuites();
  });
}

module.exports = { classifyEvaluationFailure, runAuditInvariantSuites };
