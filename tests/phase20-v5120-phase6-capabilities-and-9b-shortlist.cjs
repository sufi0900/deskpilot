'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ADAPTER_CAPABILITY_CONTRACTS,
  getAdapterCapabilityContract,
  evaluateCapabilitySupport
} = require('../desktop/conversation-core/adapter-capability-contracts.cjs');
const { buildActiveToolsForTurn } = require('../desktop/conversation-core/native-tool-agent.cjs');
const { pageNoteIntent } = require('../desktop/conversation-core/page-note.cjs');
const { resolveCleanDesktopIntent, resolveCleanDesktopAction } = require('../desktop/conversation-core/clean-tool-bus.cjs');

test('Phase 6 (v5.12.0) Test 1: Every adapter capability contract declares read, change, verify, and unsupported boundaries', () => {
  for (const [id, contract] of Object.entries(ADAPTER_CAPABILITY_CONTRACTS)) {
    assert.equal(contract.adapter_id, id);
    assert.ok(Array.isArray(contract.read_capabilities) && contract.read_capabilities.length > 0);
    assert.ok(Array.isArray(contract.change_capabilities) && contract.change_capabilities.length > 0);
    assert.ok(Array.isArray(contract.verify_capabilities) && contract.verify_capabilities.length > 0);
    assert.ok(Array.isArray(contract.unsupported_actions) && contract.unsupported_actions.length > 0);
  }

  // Supported operation check
  const supBrowser = evaluateCapabilitySupport({ appOrAdapter: 'chrome', operation: 'list_open_tabs' });
  assert.equal(supBrowser.supported, true);
  assert.equal(supBrowser.adapter_id, 'browser_extension');

  // Unknown app exposes only window title & screenshot — reading internal document text returns explicit unsupported status
  const unknownApp = evaluateCapabilitySupport({
    appOrAdapter: 'CustomProprietaryCadApp',
    operation: 'read_internal_document_text_without_supported_adapter'
  });
  assert.equal(unknownApp.supported, false);
  assert.equal(unknownApp.status, 'unsupported');
  assert.equal(unknownApp.adapter_id, 'window_title_only_adapter');
  assert.match(unknownApp.explanation, /does not support/i);
});

test('Phase 6 (v5.12.0) Test 2: Dynamic 9B tool shortlist strictly caps active tools at 2 to 5 per turn across all domains', () => {
  const prompts = [
    'can you research upcoming Gemini 4 expectations',
    'organize my folder and find duplicate files in Workspace',
    'list open windows and minimize Notepad desktop window',
    'capture my screen and draw a circle annotation on the button',
    'schedule a task every 2 hours to check benchmarks and take a screenshot and organize my folder and write code'
  ];
  for (const p of prompts) {
    const tools = buildActiveToolsForTurn(p, []);
    assert.ok(tools.length >= 2 && tools.length <= 5, `Expected 2..5 tools for "${p}", got ${tools.length}`);
  }
  assert.ok(buildActiveToolsForTurn('organize my folder and find duplicate files in Workspace', []).some(t => t.function.name === 'manage_pc_files'));
  assert.ok(buildActiveToolsForTurn('list open windows and minimize Notepad desktop window', []).some(t => t.function.name === 'control_desktop_app'));
  assert.ok(buildActiveToolsForTurn('capture my screen and draw a circle annotation on the button', []).some(t => t.function.name === 'inspect_and_annotate_screen'));
});

test('Phase 6 (v5.12.0) Test 3: Held-out unseen wording and negative/hypothetical guardrails across all cumulative skills', () => {
  // Negative & hypothetical cases must never execute mutations
  assert.equal(pageNoteIntent('Suppose I asked you to delete that note').kind, 'reply');
  assert.equal(pageNoteIntent('Never overwrite or save this page').kind, 'reply');
  assert.equal(resolveCleanDesktopIntent('Can you explain what a browser tab is?'), null);
  assert.equal(resolveCleanDesktopIntent('Why does a browser use so much RAM?'), null);
  assert.equal(resolveCleanDesktopAction('how do I analyze a browser tab?'), null);

  // Unseen natural phrasings for supported skills
  const u1 = resolveCleanDesktopIntent('what right now do u see');
  assert.equal(u1?.intent, 'inspect_desktop_overview');

  const u2 = resolveCleanDesktopAction('inspect this tab Quarterly Revenue Dashboard');
  assert.equal(u2?.intent, 'inspect_specific_tab_content');
  assert.equal(u2?.targetQuery, 'Quarterly Revenue Dashboard');
  assert.equal(u2?.detailedReview, true);

  const u3 = resolveCleanDesktopAction('open the Search Console and tell me latest status');
  assert.equal(u3?.intent, 'focus_or_switch_target');
  assert.equal(u3?.targetQuery, 'Search Console');
  assert.equal(u3?.readContent, true);
});
