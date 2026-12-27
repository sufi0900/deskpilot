# PC Voice Agent 2.3.3
## November 17 Windows transcript repair

The supplied terminal excerpt contains successful controller-context requests and one controller start followed by finish with no intervening action in the excerpt. It contains no recorded GPU out-of-memory error. The screenshots show a research badge and unrelated sources beside an alleged screenshot, and a desktop inventory in response to a write request. The release addresses the execution and reporting paths visible in those examples. The transcript alone cannot determine GPU utilization.

## Execution design

The text-chat entry point recognizes named-tab screenshots, focus-and-capture, browser-tab inventory and selection, and writing or reusing text in Notepad with a drive destination. Each recognized task owns its target and steps before automatic search or model warmup. These workflows execute one step at a time. Only drafting requests call the configured model. Local drafting uses a 4096-token context. Named-tab actions inspect Windows UI Automation, including top-level browser windows, and require a unique accessible match. Window aliases and accessibility support vary between browsers.

The Notepad workflow first writes a new UTF-8 file, checks that the bytes decode to the original draft, launches Notepad with the file path and looks for its document tab or window. This avoids sending keystrokes into an existing unsaved draft. It uses an exclusive file create. For a drive-only destination, it generates a unique filename. Failure to open the editor leaves the verified file available. Retrying that task during the same conversation reuses it. A screenshot includes an open-file link and a thumbnail derived from the captured bitmap. Failures have no research sources or completion score.

Explicit desktop jobs submitted while a turn is busy can wait in a per-session FIFO with up to 16 waiting jobs. Cancellation clears waiting jobs. The queue checks the active conversation before dispatch. Retries refer to the immediately preceding focused job in that conversation and expire after an unrelated turn or application restart. Other workflows retain the existing planner. Its tab context is bounded to three recent targets, twelve tabs per target, and short labels.

## Windows acceptance checks

1. Open Pinterest in Chrome and leave another tab selected. Request its screenshot. Compare the PNG preview and file with the selected tab. Repeat with a nonexistent or ambiguous title and confirm that the response reports the failed match.
2. Open a second Chrome window. List browser tabs, then ask whether a given tab is open. Select that tab and inspect the selected window. A browser that omits minimized tabs from UI Automation may need to be restored.
3. Leave an unsaved Notepad draft open. Request a new article and a save to a mounted drive. Check the linked text file, the selected Notepad document and the original draft. Repeat with an unavailable drive and retry after mounting it.
4. Ask for an open editor window by title, followed by “take ss and send me”. Compare the attachment with the named window. Inspect the response to “its not saved”.
5. From separate callers submit two supported desktop tasks while one is running. Check the execution order. Cancel during the first and verify the waiting task does not start.

Run the headless checks with PC_AGENT_HEADLESS_TEST=1 and Node's test runner against tests/phase1-v0450-stability.cjs, tests/atomic-failure-receipts.cjs and tests/focused-workflow.cjs. Unset the variable for normal Windows use. This release includes the existing prebuilt renderer. Live Windows capture, Notepad tab selection, voice input and real model generation require owner acceptance.
