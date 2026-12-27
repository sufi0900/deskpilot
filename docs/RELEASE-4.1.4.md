# PC Voice Agent 4.1.4 • Personal browser and Windows tasking

## Install on the PC with the open tabs

1. Extract the entire ZIP to a new folder. Close the older agent. Run `.\Setup.ps1` in the extracted project so Electron, Python dependencies and the renderer match this release.
2. In each Chrome, Edge or Brave profile you want the agent to see, open the extensions manager, enable Developer mode and use **Load unpacked** on this release's `tab-extension` folder. If updating at the same path, reload the extension. Use its actual ID from that profile.
3. In PowerShell from the new project folder, run `.\Install-Tab-Bridge.ps1 -ExtensionId YOUR_EXTENSION_ID -Browser Chrome`. Substitute Edge or Brave as appropriate. This points the native host at the new project. Keeping an older host registration can make the old copy receive the tabs.
4. Open the extension popup. Select its browser name, set a recognizable profile label, enable sharing and press **Refresh connection**. For selection and closing, enable navigation. Closing also checks site permission and unsaved forms. For captures, use **Enable tab screenshots**, review the browser prompt, and enable navigation. For page text, grant the site reading access. Start the agent with `.\Start.ps1`.
5. With Live Vision OFF ask “can u see chatgpt in the tab”. A match should identify the profile, window, actual position and host. A disconnected profile should produce a connection diagnostic. If just one profile reports, inspect the extension popup in the other profile. With a nondefault VOICE_AGENT_DATA, use the same directory in the app and the environment inherited by the native host.

## What the observed failures establish

The supplied 4.1.3 screenshot shows the toggle ON in the same view as a reply claiming OFF. Another reply reports a failed selection without revealing whether the underlying issue was access or ambiguity. The supplied terminal excerpt covers startup requests, including slow first responses and duplicate reads. It has no tab enumeration, selection receipt, Ollama error body, RAM or GPU measurement. It cannot identify which tabs were actually open or whether the host was registered.

Code inspection found three independent problems. The scoped chat route queried only UI Automation, the shared inventory resolver defaulted to runtime-data while the host normally wrote to data, and the old accessibility scanner traversed an entire window before filtering out document descendants. There was also a URL mismatch on some tabs. The snapshot writer stripped query strings while the command verifier could compare a URL retaining a query. This release uses the observed URL digest when available. These defects justify a targeted repair of 4.1.3. The working conversation and existing extension permission system remain in the project.

## Architecture and implemented paths

```mermaid
flowchart TD
    U["Chat or transcribed request"] --> R["Resolve operation, namespace and reference"]
    R --> B["Personal browser"]
    R --> W["Windows and app tabs"]
    R --> F["File and document workflow"]
    B --> P["Fresh, sharing profile inventories"]
    W --> A["Top-level windows or bounded app UIA"]
    F --> D["Resolve path and content"]
    P --> Q{"Unique target for action?"}
    Q -->|Yes| E["Dispatch by identity and check result"]
    Q -->|No| M["Return matching choices or coverage limit"]
    A --> E
    D --> E
```

**Routing.** TextSession handles supported personal-tab operations before model warmup, web search and the general native-tool loop. Fast frames preserve the literal entity. A separate read-only classifier handles additional local browser questions using a JSON schema in a single queued Ollama pass, a 4096 context, at most 80 output tokens and no tools or screenshots. Its selector must occur in the user's text. “Other” and unavailable inference return to the existing router. Direct named actions use explicit user verbs. The classifier does not authorize mutations. Site names need no hardcoded list. The string matcher uses all terms across title and sanitized URL. This supports partial names such as “ahref” but does not resolve every synonym or misspelling.

**State and continuity.** The extension observes changes and publishes bounded snapshots plus a heartbeat. All normal-profile tabs contribute to the numeric count in the new extension. HTTP(S) tabs contribute actionable metadata including title, sanitized URL, session/connection identity, window, tab ID, position, pinned and discarded flags. No page script is needed to count a sleeping tab. Profile inventories older than 75 seconds are unavailable. Counts refer to connected sharing profiles. Private tabs are excluded. Restricted internal pages can contribute to the total while having no actionable web record. The existing snapshot limit is 500 web rows per profile plus a byte limit. Partial snapshots can answer scoped questions but block name-based actions that depend on uniqueness. Older extensions have less complete count metadata. Windows accessibility can expose partial titles if a profile is disconnected.

**Execution and identity.** The authenticated local endpoint shares the existing ChromeControl lock with other operations. It revalidates the selected profile/session, window, tab ID and URL against a fresh registry read before dispatch. The extension checks the actual browser object again. The stored choices in a chat receipt bind “the second one” to the displayed list and allow a fresh identity check. A stale choice ends the action. Rechecking a presence question reuses the previous question. The general arbiter now receives the conversation history in the direct scoped path. Arbitrary long-range references, complex site workflows and free-form follow-ups still use the older agent and require qualification.

**Evidence.** A switch distinguishes selection from foreground focus. Reading requires website access. Closing retains the existing unsaved-form checks and verifies disappearance. A named tab capture selects the identified tab, checks readiness, captures the viewport and checks the tab again. The capture is a JPEG, downscaled when needed to fit native messaging. Python decodes it, writes an exclusive new file under data/screenshots, rereads it and compares SHA-256. The chat can display the image and offers the path. A loading discarded tab may need a second capture after it resumes. The existing Windows screenshot tool supplies window/screen PNGs. Model prose and a successful HTTP request alone do not constitute action receipts.

**Windows and files.** Top-level enumeration now visits desktop children, which can expose multiple windows from one process. Notepad and Explorer tab inspection uses a bounded ControlViewWalker that prunes Document and Chrome_RenderWidgetHostHWND before visiting children. A truncated walk is reported as partial. Inspecting browser tabs no longer triggers a periodic full browser accessibility walk. Existing launcher/document workflows handle the remaining desktop namespace. The disk fallback now checks required numeric tokens even in deep-search results. Search roots and depth remain bounded. Exact path, byte comparison and native window identity answer different questions: file creation alone cannot establish that the requested Notepad tab has focus.

## Research choices and remaining engineering

| Source | Decision for this hardware |
|---|---|
| [Chrome Tabs](https://developer.chrome.com/docs/extensions/reference/api/tabs) and [native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) | Use browser-owned tab identities, window positions and activation events for the personal profile. Keep page reading on demand. |
| [Chrome remote-debugging changes](https://developer.chrome.com/blog/remote-debugging-port) | A default-profile CDP attachment is a poor installation assumption. Keep managed automation explicit. Never launch a browser to answer a tab count. |
| [Microsoft UI Automation TreeWalker](https://learn.microsoft.com/en-us/dotnet/framework/ui-automation/navigate-among-ui-automation-elements-with-treewalker) | Traverse native app controls on demand. Budget visits and stop at document boundaries. Some application versions and privilege levels expose little or no tab structure. |
| [Microsoft UFO²](https://arxiv.org/abs/2504.14603) and [Agent S](https://arxiv.org/abs/2410.08164) | Borrow application-specific executors and stepwise observation. A heavyweight second desktop agent would require separate latency and memory qualification. |
| [OmniParser](https://github.com/microsoft/OmniParser) and [Browser Use](https://github.com/browser-use/browser-use) | Visual grounding is useful for visible controls. A background tab URL needs browser metadata. Page automation belongs after binding to the user's actual tab. |
| [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs) and [runtime FAQ](https://docs.ollama.com/faq) | Put uncertain questions through bounded structured classification. Common counts, tab actions and screenshot verification use zero inference calls. Artificial sleep intervals cannot create missing metadata. |

**Session files.** Chromium session recovery files are persisted history written on the browser's schedule. Even a non-locking read with shared read/write/delete access cannot verify the current live tab ID, focus or closure. Using a partial SNSS command log as current truth would reintroduce false presence and absence. This release uses the existing opt-in live bridge. An optional offline recovery viewer would need versioned binary parsers, replay of close/navigation commands and an explicit historical timestamp. It should never dispatch desktop actions.

**Broader 9B migration.** The remaining general native loop still has legacy rules and can include the base tool catalogue. The next migration unit is one app domain at a time: map a semantic frame to at most two tools, resolve candidates outside inference, persist the exact selected IDs and operation result, then execute one step. For “write on D and copy to C”, the plan holds source and destination paths, writes once, reads back the article, copies the verified bytes and compares hashes. Resume at the first unverified step after rechecking both paths. Record an uncertain side effect instead of automatically replaying it. For longer chats, index prior verified entities by conversation, namespace and turn; retrieve the latest relevant records under a fixed token allowance. Persisting every message does not make the entire transcript fit a 4096-token context.

**Memory and scheduling.** Attribute each request to inference, accessibility, disk or browser. Time each separately, count model calls, and measure the peak working set, dedicated VRAM and GPU video playback load on the owner PC. Bound the queue and serialize inference. Await observed page readiness or window selection with a deadline. On a model-memory error, stop subsequent mutations and preserve completed receipts. The broader retry policy and prompt/tool budget still need RX 580 measurements. A 50 ms classification ceiling, zero lag and zero HTTP 500s have not been established.

## Acceptance checks

| Owner test | Required observation |
|---|---|
| Keep YouTube playing, pin ChatGPT and leave two Ahrefs tabs in the background; repeat with vision OFF and ON | Same personal tab matches in both modes. No topic search, blank browser launch or claim about unseen profiles. Compare Task Manager video/GPU figures. |
| Ask for the count in two browser profiles, then disable one profile | Count labels the sharing scope. A missing profile cannot establish global absence. |
| Ask to switch to ChatGPT, then to one of two matching Ahrefs tabs | Unique tab becomes selected. Multiple candidates appear as choices. “The second one” selects the listed identity or reports that it changed. |
| Ask for a screenshot of a background web tab, then revoke permission | First attempt yields the requested tab image and existing local file if capture succeeds. Revocation yields a diagnostic. Review the actual pixels. |
| Open two Notepad windows and several Notepad and Explorer tabs | Separate scoped results. No browser/disk search. Missing accessibility data is reported. |
| Open Device Manager; create an article on D and copy it to C | Observe the actual window, check the two file paths and compare their bytes. Test an unavailable drive as well. |
| Disconnect the bridge, navigate the target during selection, disable site access, and test a blocked close on a populated form | No verified success without the matching receipt. No replay of uncertain mutations. |

Linux checks include the ordinary TextSession entry, mocked extension API, duplicate IDs in different profiles, stale and disabled profiles, truncated inventories, image decoding and file hash, and existing phase regressions. A live Windows 11/Chrome/Edge/Brave acceptance run, production Electron build and RX 580 performance measurement remain outstanding. Setup builds the UI on the Windows machine.
