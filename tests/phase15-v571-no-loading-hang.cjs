'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { runNativeToolCallingTurn, callOllamaChatWithFallback } = require('../desktop/conversation-core/native-tool-agent.cjs');
const { globalAciWorldStateIndex } = require('../desktop/conversation-core/aci-world-state-index.cjs');

test('v5.7.1: simple conversational turn ("wht can u d0") uses compact prompt (<1000 chars) and skips blocking UIA scan', async () => {
  let aciCalled = false;
  const origBuild = globalAciWorldStateIndex.buildAciWorldStatePromptBlock;
  globalAciWorldStateIndex.buildAciWorldStatePromptBlock = async () => {
    aciCalled = true;
    return '<aci_world_state_index>SHOULD NOT BE CALLED</aci_world_state_index>';
  };
  let capturedBody = null;
  try {
    const res = await runNativeToolCallingTurn({
      text: 'wht can u d0',
      history: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'Hey! How can I help you today?' }],
      chatId: 'v571_compact_chat',
      model: 'qwen3.5:9b-q4_K_M',
      numCtx: 4096,
      fetchImpl: async (_url, opts) => {
        capturedBody = JSON.parse(opts.body);
        return {
          ok: true,
          status: 200,
          json: async () => ({ message: { role: 'assistant', content: 'I can chat, inspect your open apps and tabs, save browser page notes, and take screenshots.' }, done: true })
        };
      }
    });
    assert.equal(res.status, 'replied');
    assert.equal(aciCalled, false, 'Simple conversational turn must not block on UIA world-state scan');
    assert.ok(capturedBody, 'Ollama fetch should be called');
    const sysChars = String(capturedBody.messages[0]?.content || '').length;
    assert.ok(sysChars < 1000, `Expected compact system prompt < 1000 chars, got ${sysChars}`);
    assert.equal(capturedBody.think, false);
    assert.equal(capturedBody.options.num_predict, 256);
  } finally {
    globalAciWorldStateIndex.buildAciWorldStatePromptBlock = origBuild;
  }
});

test('v5.7.1: callOllamaChatWithFallback aborts stalled Ollama fetch cleanly via timeoutMs instead of hanging forever', async () => {
  let attempts = 0;
  const stalledFetch = (_url, opts) => new Promise((_resolve, reject) => {
    attempts++;
    if (opts?.signal) {
      opts.signal.addEventListener('abort', () => {
        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        reject(err);
      }, { once: true });
    }
  });

  const t0 = Date.now();
  await assert.rejects(
    () => callOllamaChatWithFallback(stalledFetch, {
      model: 'qwen3.5:9b-q4_K_M',
      messages: [{ role: 'user', content: 'wht can u d0' }],
      isQwenReasoning: true,
      options: { num_ctx: 4096, num_predict: 512 },
      timeoutMs: 1000,
      retryDelaysMs: []
    }),
    err => err && err.code === 'OLLAMA_TIMEOUT'
  );
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 4500, `Expected bounded timeout recovery, took ${elapsed}ms`);
  assert.equal(attempts, 2, 'Should try primary + 1 compact fallback payload before throwing OLLAMA_TIMEOUT');
});

test('v5.7.1: hung buildAciWorldStatePromptBlock does not freeze desktop-context turns indefinitely', async () => {
  const origBuild = globalAciWorldStateIndex.buildAciWorldStatePromptBlock;
  globalAciWorldStateIndex.buildAciWorldStatePromptBlock = () => new Promise(() => {}); // never resolves
  try {
    const t0 = Date.now();
    const res = await runNativeToolCallingTurn({
      text: 'how does my browser work?',
      history: [],
      chatId: 'v571_aci_timeout',
      model: 'qwen3.5:9b-q4_K_M',
      numCtx: 4096,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ message: { role: 'assistant', content: 'Your browser renders web pages.' }, done: true })
      })
    });
    const elapsed = Date.now() - t0;
    assert.equal(res.status, 'replied');
    assert.ok(elapsed >= 3800 && elapsed < 7000, `Expected 4s bounded ACI timeout, got ${elapsed}ms`);
  } finally {
    globalAciWorldStateIndex.buildAciWorldStatePromptBlock = origBuild;
  }
});
