# Workspace layout contract

The Text Chat message log and composer are primary. Keep their vertical space stable as capabilities grow. Place secondary model/history/task controls in the conversation inspector. Primary voice notes replace the composer textarea with an inline waveform on one microphone click. Use three accessible icon controls and the existing Send, never a separate recording panel or duplicate Send. Stop restores the editable draft; cancellation invalidates pending capture/transcript ownership. Keep secondary search/history controls in Conversation tools. Do not add new always-expanded blocks above or below the log.

Use the existing responsive layout block in style.css. Avoid accumulating additional fixed heights or overriding hidden elements with display rules. Every flex/grid child that must shrink needs a deliberate minimum size; only the log/inspector should scroll within the chat viewport. Preserve native hidden semantics.

Workspace pages use the available desktop width. A single active column must fill it. Use multiple columns only when both contain visible content, and collapse them on narrow windows. Navigation and focus remain reachable. Documentation is an inline selected page, not a separate persistent modal state.

Use gaps for action groups, visible labels for form controls and bounded wrapping for long names/paths. Keep tables/code independently scrollable. Do not hide working actions to make a screenshot cleaner; relocate them behind clearly named controls.

Run test:workspace-layout and relevant chat/voice regression tests. Use eval:workspace-layout -- --run on a machine with Electron for real viewport geometry and synthetic screenshots. A DOM test does not establish actual pixel layout or accessibility across every device. Check both opened and closed inspectors and the smallest supported viewport before adding UI controls.
