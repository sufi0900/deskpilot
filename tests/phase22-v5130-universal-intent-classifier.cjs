'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  shouldSkipUniversalClassifier,
  mapClassifiedIntentToBusAction,
  classifyUniversalDesktopIntent
} = require('../desktop/conversation-core/universal-intent-classifier.cjs');

const MOCK_SNAPSHOT = {
  windows: [{ id: 'W1', title: 'PC Voice Agent 5.13.0', process: 'electron' }],
  browserTabs: [
    { id: 'B6', title: 'Home – Google AdSense – Pinned', browser: 'chrome' },
    { id: 'B12', title: 'doitwithai.tools – Deployments – Vercel – Pinned', browser: 'chrome' }
  ],
  notepadTabs: [
    { id: 'N1', title: 'Final-Architecture-Notes.txt', isSaved: true }
  ]
};

test('v5.13.0 Test 1: Unseen English phrasing ("jump over to AdSense and break down today\'s revenue") classifies into verified switch_and_read', async () => {
  let capturedBody = null;
  const res = await classifyUniversalDesktopIntent({
    text: "jump over to AdSense and break down today's revenue",
    snapshot: MOCK_SNAPSHOT,
    model: 'qwen3.5:9b-q4_K_M',
    fetchImpl: async (_url, opts) => {
      capturedBody = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          message: {
            content: JSON.stringify({
              action: 'switch_and_read',
              target_id: 'B6',
              target_title: 'Home – Google AdSense',
              scope: 'browser',
              confidence: 0.94
            })
          }
        })
      };
    }
  });

  assert.ok(capturedBody, 'Should invoke Ollama structured-JSON classifier');
  assert.equal(capturedBody.think, false);
  assert.equal(capturedBody.options.temperature, 0);
  assert.equal(capturedBody.options.num_predict, 90);
  assert.equal(res?.kind, 'cleanAction');
  assert.equal(res.cleanAction.intent, 'inspect_specific_tab_content');
  assert.equal(res.cleanAction.symbolicId, 'B6');
  assert.equal(res.cleanAction.readContent, true);
  assert.equal(res.cleanAction.detailedReview, true);
});

test('v5.13.0 Test 2: Unseen Hinglish phrasing ("ss le lo iska") resolves activeFocus into verified capture_screenshot', async () => {
  const res = await classifyUniversalDesktopIntent({
    text: 'ss le lo iska',
    snapshot: MOCK_SNAPSHOT,
    activeFocus: { id: 'B12', title: 'doitwithai.tools – Deployments – Vercel', scope: 'browser' },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        message: {
          content: JSON.stringify({
            action: 'capture_screenshot',
            target_id: 'B12',
            target_title: '',
            scope: 'browser',
            confidence: 0.91
          })
        }
      })
    })
  });

  assert.equal(res?.kind, 'cleanAction');
  assert.equal(res.cleanAction.intent, 'focus_or_switch_target');
  assert.equal(res.cleanAction.symbolicId, 'B12');
  assert.equal(res.cleanAction.captureScreenshot, true);
});

test('v5.13.0 Test 3: Hallucinated target ID (e.g. "B99" not in live snapshot) is strictly rejected', () => {
  const validIds = new Set(['B6', 'B12', 'N1', 'W1']);
  const bad = mapClassifiedIntentToBusAction(
    { action: 'switch_and_read', target_id: 'B99', target_title: 'Fake Tab', scope: 'browser', confidence: 0.95 },
    { validIds }
  );
  assert.equal(bad, null, 'Classifier must reject any hallucinated ID not present in live candidates');

  const lowConf = mapClassifiedIntentToBusAction(
    { action: 'switch_and_read', target_id: 'B6', target_title: 'AdSense', scope: 'browser', confidence: 0.4 },
    { validIds }
  );
  assert.equal(lowConf, null, 'Low-confidence predictions must fall back to safe chat');
});

test('v5.13.0 Test 4: Conceptual, hypothetical, negative, and math prompts skip the classifier completely', () => {
  assert.equal(shouldSkipUniversalClassifier('What if I said delete that note?'), true);
  assert.equal(shouldSkipUniversalClassifier('How do I check my browser tabs?'), true);
  assert.equal(shouldSkipUniversalClassifier('Do not open anything right now'), true);
  assert.equal(shouldSkipUniversalClassifier('Explain what a browser tab is'), true);
  assert.equal(shouldSkipUniversalClassifier('calculate vram for a 9B model'), true);
  assert.equal(shouldSkipUniversalClassifier('pull up Vercel and see if anything broke'), false);
});
