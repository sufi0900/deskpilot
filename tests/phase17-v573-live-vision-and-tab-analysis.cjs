'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { resolveCleanDesktopIntent, resolveCleanDesktopAction } = require('../desktop/conversation-core/clean-tool-bus.cjs');

test('v5.7.3: "what currently u see" and "its already on" after screen-denial hit instant desktop overview fast path', () => {
  const intent1 = resolveCleanDesktopIntent('what currently u see');
  assert.ok(intent1, '"what currently u see" must resolve to desktop overview');
  assert.equal(intent1.intent, 'inspect_desktop_overview');

  const intent2 = resolveCleanDesktopIntent('its already on', {
    history: [
      { role: 'user', text: 'what currently u see' },
      { role: 'assistant', text: "Right now, I can only see the conversation we're having here! Since I don't have access to your screen yet, I can't tell you what apps or tabs are open." }
    ]
  });
  assert.ok(intent2, '"its already on" after screen-denial must trigger desktop overview');
  assert.equal(intent2.intent, 'inspect_desktop_overview');
});

test('v5.7.3: "analyze this tab Performance on Search results" resolves to single-turn inspect_specific_tab_content with detailedReview', () => {
  const act = resolveCleanDesktopAction('analyze this tab Performance on Search results', { history: [] });
  assert.ok(act, 'Should resolve to inspect_specific_tab_content');
  assert.equal(act.intent, 'inspect_specific_tab_content');
  assert.equal(act.targetQuery, 'Performance on Search results');
  assert.equal(act.scope, 'browser');
  assert.equal(act.readContent, true);
  assert.equal(act.detailedReview, true);
});

test('v5.7.3: previous-listing title grounding resolves "analyze Performance on Search results" even without the word "tab"', () => {
  const prevListing = [
    'You currently have 28 browser tabs open across 2 browser windows:',
    'Window 1 (19 tabs)',
    '9. Inbox - doitwithaitools@gmail.com - Gmail – Pinned',
    '10. Performance on Search results – Pinned',
    '11. Analytics | Home – Pinned'
  ].join('\n');

  const act = resolveCleanDesktopAction('analyze Performance on Search results', {
    history: [
      { role: 'user', text: 'Check my browser tab' },
      { role: 'assistant', text: prevListing }
    ]
  });
  assert.ok(act, 'Should ground against previous assistant tab listing');
  assert.equal(act.intent, 'inspect_specific_tab_content');
  assert.equal(act.targetQuery, 'Performance on Search results');
  assert.equal(act.scope, 'browser');
  assert.equal(act.readContent, true);
  assert.equal(act.detailedReview, true);
});

test('v5.7.3: hypothetical or question ("how do I analyze a tab?") does NOT trigger tab switching', () => {
  const act = resolveCleanDesktopAction('how do I analyze a browser tab?', { history: [] });
  assert.equal(act, null, 'How-to questions must remain conversational');
});
