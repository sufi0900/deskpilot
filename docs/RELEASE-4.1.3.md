# PC Voice Agent 4.1.3
The source archive labelled 4.1.2 contained package version 4.0.0 and a 2.3.3 lockfile. This release builds on that archive. It retains the conversation engine and repairs specific action paths.

Live browser and Notepad inventory queries enumerate accessible top-level windows and their tab controls. A named query filters the result. Duplicate titles count as separate tabs. Missing tab lists make the exact total unknown. Windows UI Automation coverage depends on what each application exposes. The live vision sampler shares one background tab scan and caches it for ten seconds. Explicit inventory questions request a fresh scan. The assistant can select a unique named browser or Notepad tab and verify foreground and selection. Localized Device Manager titles require further testing.

The file workflow uses a prepared document as the source for an explicitly requested second-drive copy. It checks the saved text, confirms the document is visible in Notepad and compares the copy bytes. A failed step ends the chain and preserves earlier files. Explicit desktop requests arriving during a turn can queue in order. The UI may still disable submission while a reply is running.

Run Setup.ps1 in a fresh extraction and start with Start.ps1. For Windows acceptance open two browser windows with duplicate tab titles and a Notepad window with multiple tabs. Ask for counts separately, open Device Manager and request its screenshot, then request a draft saved to D and copied to C. Check the PNG target and compare the actual two files. Actual Windows behavior, elevated window access and RX 580 memory use were not measured on the Linux test host.

The archived focused-workflow.cjs test file from 2.3.3 imports a removed legacy module in the supplied 4.x tree. Current validation covers the stability suite, 4.x phase suites and scoped-inventory.cjs. The earlier aggregate test expected six successes from a seven-case suite. The corrected check compares against the suite's declared total. The browser fixture now provides its active tab as an observed tab item.

Reference: Microsoft UI Automation TabItem control type and SelectionItemPattern.
