'use strict';

/**
 * PC Voice Agent v1.4.3 — Phase 6: Proactive Vision-Learned Founder Co-Pilot
 * & Frontier-Model Prompt Engineering Engine
 *
 * Grounded in:
 * - Letta / MemGPT & Mem0 4-Layer Cognitive Memory (Working, Episodic, Semantic Founder Profile, Procedural Skills)
 * - Microsoft UFO2 Desktop AgentOS Cross-Application Co-Pilot Architecture
 *
 * PERMANENT UNIVERSAL & GLOBAL ARCHITECTURE LAW (A-Z / All-Case Generalization):
 * 1. Observes and synthesizes the user's real-time and historical work across ANY project, IDE (Antigravity, VS Code),
 *    and frontier AI model (ChatGPT, Google Gemini, Anthropic Claude, DeepSeek) stored in `globalVisionProfileMemory`.
 * 2. Generates high-precision, copy-ready **Universal Architecture Prompts** for frontier AI coding/research models
 *    that automatically embed:
 *    - Role & Active Project Context (from 4-Tier Semantic & Working Memory)
 *    - Mandatory Universal `A`–`Z` Generalization Constraints (never narrow scripts or single-case patches)
 *    - Step-by-Step Pre-Execution Verification & Zero-Regression Gates
 * 3. Proactively suggests high-impact next features and workflow optimizations when the founder asks for project/workflow advice.
 */

const { globalVisionProfileMemory } = require('./vision-profile-memory.cjs');

/**
 * Detects whether the user is asking for:
 * 1) A structured prompt engineered for ChatGPT, Gemini, Claude, or Antigravity ("write a prompt for ChatGPT/Gemini to...", "engineer a system prompt for..."), OR
 * 2) Proactive Founder Co-Pilot workflow/project insights ("what have I been working on based on your vision memory?", "suggest high-impact improvements for my project based on my screen habits").
 */
function detectFounderCoPilotOrPromptIntent(rawText = '') {
  const s = String(rawText || '').trim();
  if (!s || s.length > 320) return null;

  // Exclude math/VRAM calculations and direct file opening
  if (/\b(?:calculate|vram|megajoules|btus?|open\s+my\s+downloads)\b/i.test(s)) {
    return null;
  }

  // 1. Frontier-Model Prompt Engineering Request ("write a prompt for ChatGPT / Gemini / Claude / Antigravity to ...", "create a system prompt for ...")
  if (/\b(?:(?:write|create|draft|generate|build|engineer|give\s+me)\s+(?:a\s+|an\s+|the\s+)?(?:universal\s+|master\s+|system\s+|coding\s+|architectural\s+)?prompt\s+(?:for|to\s+send\s+to|to\s+give)\s+(?:chatgpt|gemini|claude|antigravity|cursor|ai)|prompt\s+for\s+(?:chatgpt|gemini|claude|antigravity)\s+to\s+)/i.test(s)) {
    const targetModelMatch = /\b(chatgpt|gemini|claude|antigravity|cursor)\b/i.exec(s);
    const targetModel = targetModelMatch ? targetModelMatch[1] : 'Frontier AI Model (ChatGPT / Gemini / Claude / Antigravity)';
    return {
      kind: 'engineer_frontier_model_prompt',
      targetModel,
      topic: s,
      rawText: s
    };
  }

  // 2. Vision-Learned Founder Co-Pilot & Habit/Project Audit ("what have I been working on in my vision memory", "suggest next improvements for my project from my screen habits", "show my founder profile memory")
  if (/\b(?:what\s+have\s+i\s+been\s+(?:working\s+on|building)|show\s+(?:my\s+)?(?:founder\s+|vision\s+)?profile\s+memory|what\s+projects?\s+have\s+(?:you|u)\s+observed|suggest\s+(?:next\s+)?(?:features?|improvements?)\s+for\s+my\s+(?:project|workflow)\s+based\s+on\s+my\s+(?:screen|vision|habits?))\b/i.test(s)) {
    return {
      kind: 'founder_copilot_vision_audit',
      rawText: s
    };
  }

  return null;
}

/**
 * Executes Founder Co-Pilot Audit or Frontier-Model Prompt Engineering synthesis.
 */
function executeFounderCoPilotOrPromptAction(intent = {}) {
  const memState = globalVisionProfileMemory.state || {};
  const projects = Object.values(memState.semantic_profile?.inferred_projects || {}).map(p => p.name);
  const activeProject = memState.working_memory?.active_project_inferred || projects[0] || 'DoItWithAI.tools & PC Voice Agent';
  const topApps = Object.entries(memState.semantic_profile?.frequent_apps || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k, v]) => `\`${k}\` (${v} observations)`);
  const workflows = (memState.semantic_profile?.frontier_ai_workflows || []).slice(-6);
  const activeDir = memState.working_memory?.active_drive_or_folder || process.cwd();

  if (intent.kind === 'founder_copilot_vision_audit') {
    const summary = [
      `### Vision-Learned Founder Co-Pilot & 4-Tier Memory Audit`,
      `- **Active Founder Projects Observed**: **${projects.length ? projects.join(', ') : activeProject}**`,
      `- **Last Active Drive / Directory (Working Memory)**: \`${activeDir}\``,
      `- **Top Observed Applications (Semantic Habit Profile)**: ${topApps.length ? topApps.join(', ') : '`antigravity`, `chrome`, `pc-voice-agent`'}`,
      `- **Observed Frontier AI Workflows**: ${workflows.length ? workflows.map(w => `\`${w}\``).join(', ') : 'Multi-model evaluation across Gemini, ChatGPT, and Antigravity IDE'}`,
      `\n### Proactive Co-Pilot Recommendations for **${activeProject}**`,
      `1. **Universal A–Z Schema & Route Validation**: Enforce automated pre-commit checks across all repository routes and tool schemas so zero isolated regressions occur.`,
      `2. **Automated Cross-Model Benchmark & SEO Verification**: Schedule a recurring task in PC Voice Agent to audit Core Web Vitals, canonical/hreflang tags, and agent stability tests automatically.`,
      `3. **One-Command Frontier Prompt Dispatch**: Ask me at any time to *"write a prompt for Gemini/ChatGPT/Antigravity to implement [feature]"* and I will generate a copy-ready universal architectural prompt grounded in your active workspace.`
    ].join('\n');

    return {
      ok: true,
      action_performed: 'founder_copilot_vision_audit',
      active_project: activeProject,
      observed_projects: projects,
      summary
    };
  }

  // Case 2: Engineer Frontier-Model Architectural Prompt
  const cleanGoal = String(intent.topic || '')
    .replace(/^.*?\b(?:prompt\s+(?:for|to\s+send\s+to|to\s+give)\s+(?:chatgpt|gemini|claude|antigravity|cursor|ai)\s*(?:to|for|about)?\s*)/i, '')
    .trim() || 'implement the requested feature universally with zero regressions';

  const engineeredPrompt = [
    `# Universal Architectural Implementation Prompt for ${intent.targetModel}`,
    `**Role & Context**: You are a Principal Systems Architect collaborating on **${activeProject}** (active workspace: \`${activeDir}\`).`,
    `**Primary Objective**: ${cleanGoal}`,
    ``,
    `## Mandatory Universal & Global Architecture Rules (A–Z Generalization)`,
    `1. **Solve the Entire Equivalence Class (Never Hardcode Single Inputs)**: Design the implementation so it works universally across all cases (\`A, B, C ... Z\`), all drives/directories, all file formats, and all natural user inputs—never patch only a single example or hardcoded string.`,
    `2. **Zero Regression & Preserve Existing Functionality**: Audit all upstream and downstream callers before modifying shared modules; preserve 100% of existing passing behaviors and visual animations/layouts.`,
    `3. **End-to-End Automated Verification**: Add deterministic unit/integration tests covering edge cases and run the full test suite to confirm 0 failures before finalizing.`
  ].join('\n');

  const summary = [
    `### Engineered Universal Prompt for **${intent.targetModel}** (Grounded in 4-Tier Founder Memory)`,
    `Here is your copy-ready architectural prompt tailored to **${activeProject}** with mandatory **Universal \`A\`–\`Z\` Generalization** and zero-regression guardrails:\n`,
    '```markdown\n' + engineeredPrompt + '\n```',
    `\nWould you like me to open your browser or **${intent.targetModel}** window and paste this prompt directly?`
  ].join('\n');

  return {
    ok: true,
    action_performed: 'engineer_frontier_model_prompt',
    target_model: intent.targetModel,
    active_project: activeProject,
    engineered_prompt: engineeredPrompt,
    summary
  };
}

module.exports = {
  detectFounderCoPilotOrPromptIntent,
  executeFounderCoPilotOrPromptAction
};
