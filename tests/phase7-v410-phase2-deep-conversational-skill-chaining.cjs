'use strict';

/**
 * PC Voice Agent v4.1.0 — Phase 2 Verification Suite:
 * Deep Conversational Skill & Multi-Tool Chaining, Continuous User Activity Profile & Full-History Digest
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.PC_AGENT_HEADLESS_TEST = '1';

const {
  buildFullHistoryObjectLedger,
  buildFullHistoryPromptContext,
  deliberateTaskTurn,
  executeDeliberatedTaskTurn
} = require('../desktop/conversation-core/cognitive-task-arbiter.cjs');
const { runNativeToolCallingTurn } = require('../desktop/conversation-core/native-tool-agent.cjs');
const { globalVisionProfileMemory } = require('../desktop/conversation-core/vision-profile-memory.cjs');

async function runPhase2CognitiveChainingSuite() {
  console.log('\n================================================================================');
  console.log('PC Voice Agent v4.1.0 — Phase 2: Deep Conversational Skill Chaining & Profile Suite');
  console.log('================================================================================');

  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'pcva-v410-phase2-'));
  let passed = 0;

  // Build a realistic 9-turn history where Turn 1 listed browser tabs, Turn 2 created a Notepad file,
  // and Turns 3..9 had general chat + a huge base64 screenshot.
  const fakeHugePng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='.repeat(800);
  const longHistory = [
    { role: 'user', text: 'how many browser tabs are opened' },
    {
      role: 'assistant',
      text: [
        'Here are the 4 browser tabs currently open in Google Chrome:',
        '1. Analytics - DoItWithAI - Pinned',
        '2. GitHub - suleman/doitwithai',
        '3. TikTok - Make Your Day',
        '4. YouTube Studio'
      ].join('\n')
    },
    { role: 'user', text: 'open a new blank notepad , write a list of top 100 vegetables names in it and create a folder in drive c and save it inside it' },
    {
      role: 'assistant',
      text: '### Notepad Workflow Complete\nCreated folder `C:\\Vegetables` on Drive `C:` and saved `C:\\Vegetables\\list_of_top_100_vegetables_names.txt`.'
    },
    { role: 'user', text: 'can u take ss' },
    {
      role: 'assistant',
      text: `Captured Screenshot\n\n![Captured Screenshot of Desktop](data:image/png;base64,${fakeHugePng})`
    },
    { role: 'user', text: 'hmm nice' },
    { role: 'assistant', text: 'Glad that helped! Let me know what you would like to do next.' },
    { role: 'user', text: 'how is my workflow looking today' },
    { role: 'assistant', text: 'Your workflow is well organized across Chrome and Notepad.' }
  ];

  // ---------------------------------------------------------------------------
  // TEST 1: Full-History Prompt Context (Turn 1..10) & Base64 Stripping
  // ---------------------------------------------------------------------------
  {
    const promptCtx = buildFullHistoryPromptContext(longHistory, { storageDir: tmpBase });
    assert.ok(promptCtx.includes('[Full Conversation History Digest — Earlier Turns 1..4]'), 'Must include Earlier Turns Digest for turns beyond the last 6');
    assert.ok(promptCtx.includes('[Unified World-State & Full-History Object Ledger]'), 'Must include Unified World-State & Full-History Object Ledger');
    assert.ok(promptCtx.includes('#1 "Analytics - DoItWithAI"'), 'Must preserve Turn 1 browser tabs in the ledger even after 10 turns');
    assert.ok(promptCtx.includes('C:\\Vegetables\\list_of_top_100_vegetables_names.txt'), 'Must preserve Turn 2 saved file in the ledger even after 10 turns');
    assert.ok(!promptCtx.includes('iVBORw0KGgo'), 'Must strip raw base64 image payloads from the prompt context');
    passed++;
    console.log('  [PASS] Test 1: Full-History Prompt Context (Turns 1..10) preserves earlier turns & ledger while stripping base64');
  }

  // ---------------------------------------------------------------------------
  // TEST 2: Ordinal & Historical Browser Tab Selection Across Long History ("open the 2nd tab", "switch to tab #3")
  // ---------------------------------------------------------------------------
  {
    const dec2nd = deliberateTaskTurn('open the 2nd tab', { history: longHistory });
    assert.ok(dec2nd && dec2nd.kind === 'switch_tab_verified', 'Must route "open the 2nd tab" to switch_tab_verified');
    assert.ok(/GitHub/i.test(dec2nd.tabName), `Expected 2nd tab to be GitHub, got: ${dec2nd.tabName}`);
    assert.strictEqual(dec2nd.tabIndex, 2);

    const res3rd = await runNativeToolCallingTurn({
      text: 'switch to the third browser tab',
      history: longHistory,
      memoryContext: { storageDir: tmpBase }
    });
    assert.strictEqual(res3rd.status, 'replied');
    assert.ok(/TikTok/i.test(res3rd.reply), `Expected 3rd tab reply to switch to TikTok, got: ${res3rd.reply}`);
    assert.ok(!/package\.json|SEMrush/i.test(res3rd.reply), 'Must never search local disk files on ordinal tab commands');
    passed++;
    console.log('  [PASS] Test 2: Ordinal & historical browser tab selection ("open the 2nd tab", "switch to the third browser tab")');
  }

  // ---------------------------------------------------------------------------
  // TEST 3: Cross-Turn Workflow Replay ("do the same thing on drive E") & Live Notepad Append ("also add 10 fruits to that notepad file")
  // ---------------------------------------------------------------------------
  {
    // First execute the Drive C Notepad workflow in our temp sandbox so the file physically exists
    const cTurn = await runNativeToolCallingTurn({
      text: 'open a new blank notepad , write a list of top 100 vegetables names in it and create a folder in drive c and save it inside it',
      history: [],
      memoryContext: { storageDir: path.join(tmpBase, 'Drive_C'), artifactBus: [] }
    });
    const createdCFile = cTurn.receipt?.verified_artifacts?.[0]?.path;
    assert.ok(createdCFile && fs.existsSync(createdCFile), 'Drive C vegetables file must exist');

    const replayHistory = [
      ...longHistory,
      { role: 'user', text: 'open a new blank notepad , write a list of top 100 vegetables names in it and create a folder in drive c and save it inside it' },
      {
        role: 'assistant',
        text: cTurn.reply,
        execution_receipt: cTurn.receipt
      }
    ];

    // Now test: "do the same thing on drive E"
    const replayTurn = await runNativeToolCallingTurn({
      text: 'now do the same thing on drive E',
      history: replayHistory,
      memoryContext: { storageDir: tmpBase, artifactBus: [...(cTurn.receipt?.verified_artifacts || [])] }
    });
    assert.strictEqual(replayTurn.status, 'replied');
    const createdEFile = replayTurn.receipt?.verified_artifacts?.[0]?.path;
    assert.ok(createdEFile && fs.existsSync(createdEFile), 'Replayed Drive E file must exist on disk');
    assert.ok(/Drive_E[\\/]Vegetables[\\/]list_of_top_100_vegetables_names\.txt$/i.test(createdEFile), `Expected Drive_E/Vegetables path, got: ${createdEFile}`);
    const eContent = fs.readFileSync(createdEFile, 'utf8');
    assert.ok(eContent.includes('1. Artichoke') && eContent.includes('100. Sweet Potato'), 'Replayed file must contain all 100 vegetables');

    // Now test: "also add 10 fruits to that notepad file"
    const appendHistory = [
      ...replayHistory,
      { role: 'user', text: 'now do the same thing on drive E' },
      { role: 'assistant', text: replayTurn.reply, execution_receipt: replayTurn.receipt }
    ];
    const appendTurn = await runNativeToolCallingTurn({
      text: 'also add 10 fruits to that notepad file',
      history: appendHistory,
      memoryContext: { storageDir: tmpBase, artifactBus: [replayTurn.receipt.verified_artifacts[0]] }
    });
    assert.strictEqual(appendTurn.status, 'replied');
    assert.ok(/Notepad File Updated & Verified/i.test(appendTurn.reply), 'Must confirm Notepad file update');
    const updatedText = fs.readFileSync(createdEFile, 'utf8');
    assert.ok(updatedText.includes('100. Sweet Potato') && updatedText.includes('1. Apple') && updatedText.includes('10. Papaya'), 'Appended file must preserve all 100 vegetables AND include the 10 appended fruits');
    passed++;
    console.log('  [PASS] Test 3: Cross-turn workflow replay ("do the same thing on drive E") & live Notepad append ("also add 10 fruits to that notepad file")');
  }

  // ---------------------------------------------------------------------------
  // TEST 4: Multi-Skill Compound Task Chaining ("write top 100 vegetables on notepad in drive D and take a screenshot" & "check how many explorer windows are open and close them")
  // ---------------------------------------------------------------------------
  {
    const chainTurn1 = await runNativeToolCallingTurn({
      text: 'open a new blank notepad, write a list of top 100 vegetables names in it, create a folder in drive d and save it inside it, and take a screenshot',
      history: [],
      memoryContext: { storageDir: path.join(tmpBase, 'Drive_D'), artifactBus: [] }
    });
    assert.strictEqual(chainTurn1.status, 'replied');
    assert.ok(/Multi-Skill Workflow Complete/i.test(chainTurn1.reply), 'Must execute compound multi-skill chain');
    assert.ok(/Notepad Workflow Complete/i.test(chainTurn1.reply), 'Must include Step 1 Notepad workflow verification');
    assert.ok(/!\[Captured Screenshot[^\]]*\]\(data:image\/png;base64,/i.test(chainTurn1.reply), 'Must include Step 2 inline base64 screenshot');

    const chainTurn2 = await runNativeToolCallingTurn({
      text: 'check how many explorer windows are open and close them',
      history: [],
      memoryContext: { storageDir: tmpBase }
    });
    assert.strictEqual(chainTurn2.status, 'replied');
    assert.ok(/Multi-Skill Workflow Complete/i.test(chainTurn2.reply) && /shell_com_quit/i.test(chainTurn2.reply), 'Must chain Explorer inventory and shell_com_quit close');
    passed++;
    console.log('  [PASS] Test 4: Multi-Skill Compound Task Chaining (Notepad+Folder+Screenshot & Explorer Inventory+Close)');
  }

  // ---------------------------------------------------------------------------
  // TEST 5: Full-History Session Activity Recall & Continuous User Profile Learning
  // ---------------------------------------------------------------------------
  {
    const recallTurn = await runNativeToolCallingTurn({
      text: 'what files and folders have we created so far in this chat?',
      history: longHistory,
      memoryContext: { storageDir: tmpBase }
    });
    assert.strictEqual(recallTurn.status, 'replied');
    assert.ok(/Full-Session Activity & Artifact Summary/i.test(recallTurn.reply), 'Must return Full-Session Activity & Artifact Summary');
    assert.ok(recallTurn.reply.includes('list_of_top_100_vegetables_names.txt'), 'Must recall saved Notepad file from earlier turn');
    assert.ok(recallTurn.reply.includes('C:\\Vegetables'), 'Must recall created folder from earlier turn');

    const profileSummary = globalVisionProfileMemory.buildProfileSummaryForPrompt();
    assert.ok(/User's Active Drives|Recently Saved Files|Recently Interacted Browser\/App Tabs/i.test(profileSummary), 'VisionProfileMemory must reflect learned user behavior');
    passed++;
    console.log('  [PASS] Test 5: Full-History Session Recall & Continuous User Behavior Profile Learning');
  }

  // ---------------------------------------------------------------------------
  // TEST 6: Live Windows Test Forensic Fixes ("can u tell me how many windows are opened",
  //         {"call": "list_open_windows"} interception, "wrong" -> "yes try again",
  //         "open Screenshot (1310)" in 1,310-file folder, and Mission Control telemetry)
  // ---------------------------------------------------------------------------
  {
    const { parseModelToolCalls } = require("../desktop/conversation-core/native-tool-agent.cjs");
    const { detectDesktopLaunchOrOpenIntent, launchOrOpenTargetOnDesktop } = require("../desktop/conversation-core/continuous-vision-engine.cjs");
    const { TextSession } = require("../desktop/conversation-core/text-session.cjs");

    // 6a. "can u tell me how many windows are opened" routes to world_state_inventory without raw JSON
    const winCountTurn = await runNativeToolCallingTurn({
      text: "can u tell me how many windows are opened",
      history: [],
      memoryContext: { storageDir: tmpBase }
    });
    assert.strictEqual(winCountTurn.status, "replied");
    assert.ok(/Live Windows & Tab Inventory on Your PC/i.test(winCountTurn.reply), "Must return Live Windows & Tab Inventory on Your PC");
    assert.ok(!/"call"\s*:\s*"list_open_windows"/i.test(winCountTurn.reply), "Must NEVER dump raw list_open_windows JSON in chat");

    // 6b. Even if LLM emits fenced {"call": "list_open_windows", "arguments": {}}, parseModelToolCalls parses & maps it
    const parsedCalls = parseModelToolCalls({
      content: "Let me check that for you.\n```json\n{\n  \"call\": \"list_open_windows\",\n  \"arguments\": {}\n}\n```"
    });
    assert.strictEqual(parsedCalls.length, 1, "Must parse fenced {\"call\": \"list_open_windows\"}");
    assert.strictEqual(parsedCalls[0].name, "control_desktop_app");
    assert.strictEqual(parsedCalls[0].arguments.arbiter_decision.kind, "world_state_inventory");

    // 6c. Corrective retry ("wrong" -> "yes try again") re-runs world_state_inventory
    const retryTurn = await runNativeToolCallingTurn({
      text: "yes try again",
      history: [
        { role: "user", text: "can u tell me how many windows are opened" },
        { role: "assistant", text: "I see there are currently 1 window open on your PC." },
        { role: "user", text: "wrong" },
        { role: "assistant", text: "Shall I try a different method to get an accurate count?" }
      ],
      memoryContext: { storageDir: tmpBase }
    });
    assert.ok(/Live Windows & Tab Inventory on Your PC/i.test(retryTurn.reply), "Must re-run live inventory on \"yes try again\"");

    // 6d. "open Screenshot (1310)" finds Screenshot (1310).png inside a folder with >50 files and NEVER opens screenshot-window-...png
    const fakeScreenshotsDir = path.join(tmpBase, "Screenshots");
    fs.mkdirSync(fakeScreenshotsDir, { recursive: true });
    for (let i = 1; i <= 55; i++) {
      fs.writeFileSync(path.join(fakeScreenshotsDir, `Screenshot (${i}).png`), "fake-png");
    }
    const target1310 = path.join(fakeScreenshotsDir, "Screenshot (1310).png");
    fs.writeFileSync(target1310, "real-1310-png");

    const ssIntent = detectDesktopLaunchOrOpenIntent("open Screenshot (1310)", []);
    assert.ok(!ssIntent?.targetPath || !/screenshot-window-/i.test(ssIntent.targetPath), "Must NEVER route open Screenshot (1310) to generic runtime-data/captures screenshot-window");
    const openRes = launchOrOpenTargetOnDesktop({
      targetPath: "open Screenshot (1310)",
      extraSearchDirs: [fakeScreenshotsDir]
    });
    assert.strictEqual(openRes.ok, true, "Must find and open Screenshot (1310).png");
    assert.strictEqual(openRes.file_path, target1310, `Expected ${target1310}, got ${openRes.file_path}`);

    // 6e. Mission Control state populates open_windows from latest_frame
    const dummySession = Object.create(TextSession.prototype);
    const mcState = dummySession.missionControlState();
    assert.ok(Array.isArray(mcState.open_windows) && mcState.open_windows.length >= 1, "Mission Control must include open_windows from vStatus.latest_frame");

    passed++;
    console.log("  [PASS] Test 6: Live Windows Test Forensic Fixes (how many windows opened, {call: list_open_windows} bridge, Screenshot (1310), Mission Control)");
  }


  // -------------------------------------------------------------------------
  // Test 7: v4.1.2 Zero-Lag & Agentic Self-Awareness Overhaul (image_10cf06.png, image_10cf44.jpg, image_10cf43.jpg)
  // -------------------------------------------------------------------------
  {
    const { shouldSearchWeb } = require("../desktop/conversation-core/web-search.cjs");
    const { resolveUnifiedBrowserTabs3Tier, listLiveOpenDesktopWindows } = require("../desktop/conversation-core/continuous-vision-engine.cjs");

    // 7a. YouTube DOM filter chips ("All", "From LYNDA", "Pop Music", "Vocal Music", "Related", "For you", "Recently uploaded", "Watched")
    //     and Playwright "about:blank" tabs are strictly excluded from 3-Tier Browser Tabs
    const mockOpenWindows = [
      { id: "win:1", process: "chrome", title: "about:blank - Google Chrome", tabs: ["about:blank - Memory usage - 24.6 MB"] },
      { id: "win:2", process: "chrome", title: "(170) Lynda - Fini d'esperer (Clip officiel) - YouTube - Google Chrome", tabs: ["(170) Lynda - Fini d'esperer (Clip officiel) - YouTube", "All", "From LYNDA", "Pop Music", "Vocal Music", "Related", "For you", "Recently uploaded", "Watched", "Playlists - YouTube"] }
    ];
    const filteredTabs = resolveUnifiedBrowserTabs3Tier({ openWindows: mockOpenWindows });
    const tabTitles = filteredTabs.map(t => t.title);
    assert.ok(!tabTitles.some(t => /^about:blank/i.test(t)), "Must exclude about:blank from 3-Tier Browser Tabs");
    assert.ok(!tabTitles.includes("All") && !tabTitles.includes("From LYNDA") && !tabTitles.includes("Pop Music") && !tabTitles.includes("Related"), "Must exclude YouTube DOM filter chips from 3-Tier Browser Tabs");
    assert.ok(tabTitles.some(t => /Lynda - Fini/i.test(t)) && tabTitles.includes("Playlists - YouTube"), "Must preserve real YouTube video and Playlists browser tabs");

    // 7b. "what u see" NEVER opens a blank Playwright browser (/controller/start) and answers naturally with Mechanical OS state + Live Vision status
    let controllerStartCalled = false;
    const whatUSeeTurn = await runNativeToolCallingTurn({
      text: "what u see",
      history: [],
      requestImpl: async (method, route) => {
        if (route === "/controller/start") controllerStartCalled = true;
        return {};
      },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          message: { role: "assistant", content: "" },
          done: true
        })
      }),
      memoryContext: { storageDir: tmpBase }
    });
    assert.strictEqual(controllerStartCalled, false, "what u see must NEVER call /controller/start or open Playwright about:blank");
    assert.strictEqual(whatUSeeTurn.status, "replied");
    assert.ok(/Live Vision/i.test(whatUSeeTurn.reply) && /Mechanical OS Sensor/i.test(whatUSeeTurn.reply), 'Must explain Live Vision status and Mechanical OS Sensor state on "what u see"');
    assert.ok(!/blank browser tab/i.test(whatUSeeTurn.reply), "Must NEVER say I see you have opened a blank browser tab");

    // 7c. "how many browser and browser tabs are opened" NEVER triggers web_search and reports exact browser windows & tabs
    const wsBrowser = shouldSearchWeb("how many browser and browser tabs are opened", [], "auto");
    assert.strictEqual(wsBrowser.shouldSearch, false, 'Must NEVER trigger web_search on "how many browser and browser tabs are opened"');
    const browserCountTurn = await runNativeToolCallingTurn({
      text: "how many browser and browser tabs are opened",
      history: [],
      memoryContext: { storageDir: tmpBase }
    });
    assert.strictEqual(browserCountTurn.status, "replied");
    assert.ok(/browser window\(s\).*detected browser tab\(s\)/i.test(browserCountTurn.reply), "Must report open browser window(s) and detected browser tab(s)");

    // 7d. "how many file explore are opened" normalizes "file explore" -> "file explorer", NEVER triggers web_search, and NEVER outputs "Here is the updated breakdown for..."
    const wsExplorer = shouldSearchWeb("how many file explore are opened", [], "auto");
    assert.strictEqual(wsExplorer.shouldSearch, false, 'Must NEVER trigger web_search on "how many file explore are opened"');
    const explorerCountTurn = await runNativeToolCallingTurn({
      text: "how many file explore are opened",
      history: [],
      memoryContext: { storageDir: tmpBase }
    });
    assert.strictEqual(explorerCountTurn.status, "replied");
    assert.ok(/File Explorer Folder Window/i.test(explorerCountTurn.reply), "Must report File Explorer Folder Windows count");
    assert.ok(!/Here is the updated breakdown for/i.test(explorerCountTurn.reply), 'Must NEVER output broken "Here is the updated breakdown for..." fallback');

    // 7e. Non-blocking async listLiveOpenDesktopWindows returns cached array without blocking main thread
    const liveWins = await listLiveOpenDesktopWindows();
    assert.ok(Array.isArray(liveWins) && liveWins.length >= 1, "listLiveOpenDesktopWindows must return an array asynchronously");

    passed++;
    console.log("  [PASS] Test 7: v4.1.2 Zero-Lag & Agentic Self-Awareness Overhaul (what u see, browser/tab count, file explore count, YouTube chip filter)");
  }

  console.log(`\nPhase 2 Deep Conversational Skill Chaining Suite Complete: ${passed}/7 tests PASSED.`);
  return { passed, total: 7 };
}

if (require.main === module) {
  runPhase2CognitiveChainingSuite().catch(err => {
    console.error('Phase 2 Test Suite Failed:', err);
    process.exit(1);
  });
}

module.exports = { runPhase2CognitiveChainingSuite };
