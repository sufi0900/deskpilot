'use strict';

/**
 * PC Voice Agent v4.1.0 — Phase 2: 4-Tier Vision + Conversational User Activity, Semantic & Procedural Memory Engine
 *
 * Grounded in:
 * - Letta / MemGPT OS-Inspired Tiered Memory (Core Working Memory in-context + Recall Temporal Stream + Archival Semantic Knowledge)
 * - Mem0 4-Layer Cognitive Map (Working, Episodic, Semantic, Procedural Memory)
 * - Microsoft UFO2 Desktop AgentOS Hybrid UIA + Vision Perception
 * - Simular Agent-S Experience-Augmented Hierarchical Planning
 *
 * Enforces the Permanent Universal & Global Architecture Law (A-Z / All-Case Generalization):
 * - Tracks active drives/folders (A:\-Z:\), active applications & windows, episodic timeline, semantic projects,
 *   procedural in-app skills, conversational task history, and universal screen blockers across all Windows applications.
 */

const fs = require('fs');
const path = require('path');
let atomicWriteJsonSync = null;
try {
  ({ atomicWriteJsonSync } = require('./atomic-disk-persistence.cjs'));
} catch {}

function isPollutedTmpPath(p = '') {
  const clean = String(p || '').trim();
  if (!clean) return false;
  if (/pcva-phase2-dag/i.test(clean)) return true;
  if (process.platform === 'win32' && /^(?:\/tmp\/|\\tmp\\)/i.test(clean)) return true;
  return false;
}

class VisionProfileMemoryEngine {
  constructor({ storagePath = null } = {}) {
    this.storagePath = storagePath || path.join(process.cwd(), 'runtime-data', 'founder-vision-profile.json');
    this.state = this._loadOrInitialize();
  }

  _loadOrInitialize() {
    const defaults = {
      schema_version: '4.1.0',
      updated_at: new Date().toISOString(),
      working_memory: {
        active_drive_or_folder: '',
        active_app_id: '',
        active_app_label: '',
        active_window_title: '',
        active_process: '',
        last_in_app_action: '',
        active_project_inferred: '',
        detected_blockers: []
      },
      user_behavior_profile: {
        preferred_drives: [],
        created_folders: [],
        saved_files_ledger: [],
        recent_tab_interactions: [],
        task_activity_log: []
      },
      semantic_profile: {
        inferred_projects: {},
        frequent_apps: {},
        time_of_day_habits: {
          morning: {},
          afternoon: {},
          evening: {},
          night: {}
        },
        frontier_ai_workflows: []
      },
      procedural_memory: {
        app_action_history: []
      },
      episodic_timeline: []
    };
    try {
      if (fs.existsSync(this.storagePath)) {
        const raw = JSON.parse(fs.readFileSync(this.storagePath, 'utf8'));
        const ubp = raw.user_behavior_profile || {};
        return {
          ...defaults,
          ...raw,
          working_memory: { ...defaults.working_memory, ...(raw.working_memory || {}) },
          user_behavior_profile: {
            preferred_drives: Array.isArray(ubp.preferred_drives) ? ubp.preferred_drives.slice(-26) : [],
            created_folders: Array.isArray(ubp.created_folders)
              ? ubp.created_folders.filter(f => !isPollutedTmpPath(f)).slice(-40)
              : [],
            saved_files_ledger: Array.isArray(ubp.saved_files_ledger)
              ? ubp.saved_files_ledger.filter(f => !isPollutedTmpPath(f?.path || '')).slice(-60)
              : [],
            recent_tab_interactions: Array.isArray(ubp.recent_tab_interactions) ? ubp.recent_tab_interactions.slice(-40) : [],
            task_activity_log: Array.isArray(ubp.task_activity_log) ? ubp.task_activity_log.slice(-60) : []
          },
          semantic_profile: {
            ...defaults.semantic_profile,
            ...(raw.semantic_profile || {}),
            time_of_day_habits: {
              ...defaults.semantic_profile.time_of_day_habits,
              ...(raw.semantic_profile?.time_of_day_habits || {})
            }
          },
          procedural_memory: {
            ...defaults.procedural_memory,
            ...(raw.procedural_memory || {}),
            app_action_history: Array.isArray(raw.procedural_memory?.app_action_history)
              ? raw.procedural_memory.app_action_history.slice(-80)
              : []
          },
          episodic_timeline: Array.isArray(raw.episodic_timeline) ? raw.episodic_timeline.slice(-150) : []
        };
      }
    } catch {}
    return defaults;
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.storagePath), { recursive: true });
      this.state.updated_at = new Date().toISOString();
      if (typeof atomicWriteJsonSync === 'function') {
        atomicWriteJsonSync(this.storagePath, this.state);
      } else {
        fs.writeFileSync(this.storagePath, JSON.stringify(this.state, null, 2));
      }
    } catch {}
  }

  _getTimeOfDayBucket(date = new Date()) {
    const hr = date.getHours();
    if (hr >= 5 && hr < 12) return 'morning';
    if (hr >= 12 && hr < 17) return 'afternoon';
    if (hr >= 17 && hr < 22) return 'evening';
    return 'night';
  }

  setActiveDriveOrFolder(dirPath = '') {
    const clean = String(dirPath || '').trim();
    if (!clean || isPollutedTmpPath(clean)) return;
    this.state.working_memory.active_drive_or_folder = clean;
    const driveM = /^([A-Za-z]):/.exec(clean);
    if (driveM) {
      const dl = `${driveM[1].toUpperCase()}:`;
      const drives = this.state.user_behavior_profile.preferred_drives;
      if (!drives.includes(dl)) drives.push(dl);
    }
    if (!this.state.user_behavior_profile.created_folders.includes(clean)) {
      this.state.user_behavior_profile.created_folders.push(clean);
      if (this.state.user_behavior_profile.created_folders.length > 40) {
        this.state.user_behavior_profile.created_folders.shift();
      }
    }
    if (!process.env.PC_AGENT_HEADLESS_TEST && !/^(?:\/tmp\/|\\tmp\\)/i.test(clean)) {
      this.save();
    }
  }

  getActiveDriveOrFolder() {
    const cur = this.state.working_memory.active_drive_or_folder || '';
    if (isPollutedTmpPath(cur)) {
      this.state.working_memory.active_drive_or_folder = '';
      return '';
    }
    return cur;
  }

  setActiveApplication({ appId = '', appLabel = '', windowTitle = '', lastAction = '' } = {}) {
    if (appId) this.state.working_memory.active_app_id = String(appId).trim().toLowerCase();
    if (appLabel) this.state.working_memory.active_app_label = String(appLabel).trim();
    if (windowTitle) this.state.working_memory.active_window_title = String(windowTitle).trim();
    if (lastAction) this.state.working_memory.last_in_app_action = String(lastAction).trim();
    if (!process.env.PC_AGENT_HEADLESS_TEST) this.save();
  }

  getActiveApplication() {
    return {
      appId: this.state.working_memory.active_app_id || '',
      appLabel: this.state.working_memory.active_app_label || '',
      windowTitle: this.state.working_memory.active_window_title || '',
      lastAction: this.state.working_memory.last_in_app_action || ''
    };
  }

  recordProceduralAction({ appId = '', appLabel = '', controlName = '', actionType = '', shortcut = '' } = {}) {
    if (!appId && !appLabel) return;
    this.setActiveApplication({ appId, appLabel, lastAction: `${actionType}:${controlName || shortcut}` });
    this.state.procedural_memory.app_action_history.push({
      timestamp: new Date().toISOString(),
      app_id: appId || appLabel.toLowerCase(),
      app_label: appLabel || appId,
      control_name: controlName,
      action_type: actionType,
      shortcut
    });
    if (this.state.procedural_memory.app_action_history.length > 80) {
      this.state.procedural_memory.app_action_history.splice(0, this.state.procedural_memory.app_action_history.length - 80);
    }
    if (!process.env.PC_AGENT_HEADLESS_TEST) this.save();
  }

  /**
   * Phase 2 Continuous Conversational & Task Activity Profiling:
   * Learns the user's behavior, preferred drives (A:–Z:), created folders, saved files,
   * and recent tab/window interactions from every conversation and task turn.
   */
  ingestConversationAndTaskTurn({ userText = '', assistantReply = '', actionPerformed = '', verifiedArtifacts = [], tabInteraction = '' } = {}) {
    const ubp = this.state.user_behavior_profile || (this.state.user_behavior_profile = {
      preferred_drives: [],
      created_folders: [],
      saved_files_ledger: [],
      recent_tab_interactions: [],
      task_activity_log: []
    });

    const u = String(userText || '').trim();
    const a = String(assistantReply || '').trim();

    // 1. Track drives mentioned by the user (A:–Z:)
    const driveRe = /\b(?:drive\s+([a-zA-Z])\b|([a-zA-Z]):(?:\\|\/|\s*drive|\b))/gi;
    let dm;
    while ((dm = driveRe.exec(u)) !== null) {
      const dl = `${(dm[1] || dm[2]).toUpperCase()}:`;
      if (!ubp.preferred_drives.includes(dl)) {
        ubp.preferred_drives.push(dl);
      }
    }

    // 2. Track verified saved artifacts and their parent folders
    for (const art of (Array.isArray(verifiedArtifacts) ? verifiedArtifacts : [])) {
      const p = String(art?.path || '').trim();
      if (!p || isPollutedTmpPath(p)) continue;
      const parentDir = path.dirname(p);
      if (parentDir && !isPollutedTmpPath(parentDir) && !ubp.created_folders.includes(parentDir)) {
        ubp.created_folders.push(parentDir);
      }
      if (!ubp.saved_files_ledger.some(x => String(x.path).toLowerCase() === p.toLowerCase())) {
        ubp.saved_files_ledger.push({
          path: p,
          filename: path.basename(p),
          title: art.title || path.basename(p),
          format: art.format || path.extname(p).replace(/^\./, ''),
          timestamp: new Date().toISOString()
        });
        if (ubp.saved_files_ledger.length > 60) ubp.saved_files_ledger.shift();
      }
    }

    // Also extract explicit Windows file paths from assistantReply
    const fileRe = /\b([A-Za-z]:\\[^\s`"'<>|?*\n]+?\.(?:docx|pdf|xlsx|pptx|txt|md|csv|png|mp4|zip))\b/gi;
    let fm;
    while ((fm = fileRe.exec(a)) !== null) {
      const p = fm[1].trim();
      if (isPollutedTmpPath(p)) continue;
      if (!ubp.saved_files_ledger.some(x => String(x.path).toLowerCase() === p.toLowerCase())) {
        ubp.saved_files_ledger.push({
          path: p,
          filename: path.basename(p),
          title: path.basename(p),
          format: path.extname(p).replace(/^\./, ''),
          timestamp: new Date().toISOString()
        });
      }
    }

    // 3. Track browser/editor tab interactions
    if (tabInteraction) {
      const cleanTab = String(tabInteraction).trim();
      if (cleanTab && !ubp.recent_tab_interactions.includes(cleanTab)) {
        ubp.recent_tab_interactions.push(cleanTab);
        if (ubp.recent_tab_interactions.length > 40) ubp.recent_tab_interactions.shift();
      }
    }

    // 4. Record task activity log entry
    if (u && (actionPerformed || verifiedArtifacts.length > 0)) {
      ubp.task_activity_log.push({
        timestamp: new Date().toISOString(),
        user_goal: u.slice(0, 180),
        action: actionPerformed || 'task_turn',
        artifacts: (verifiedArtifacts || []).map(x => x.path).filter(Boolean)
      });
      if (ubp.task_activity_log.length > 60) ubp.task_activity_log.shift();
    }

    if (!process.env.PC_AGENT_HEADLESS_TEST) {
      this.save();
    }
    return ubp;
  }

  /**
   * Ingests a live desktop observation frame (open windows + desktop items), extracts semantic project signals,
   * updates time-of-day app habits, detects blockers (CAPTCHA, update prompts, missing DLL, network errors),
   * and prunes noisy duplicate episodes.
   */
  ingestVisionFrame(frame = {}) {
    const openWindows = Array.isArray(frame.open_windows) ? frame.open_windows : [];
    if (!openWindows.length) return this.state;

    const now = new Date();
    const bucket = this._getTimeOfDayBucket(now);
    const primary = openWindows[0] || {};
    this.state.working_memory.active_window_title = primary.title || '';
    this.state.working_memory.active_process = primary.process || '';

    const blockers = [];
    for (const w of openWindows) {
      const title = String(w.title || '').trim();
      const proc = String(w.process || '').trim() || 'app';
      if (!title) continue;

      const appKey = proc.toLowerCase();
      if (!/^(?:electron|textinputhost|applicationframehost|explorer)$/i.test(appKey)) {
        this.state.semantic_profile.frequent_apps[appKey] = (this.state.semantic_profile.frequent_apps[appKey] || 0) + 1;
        this.state.semantic_profile.time_of_day_habits[bucket][appKey] =
          (this.state.semantic_profile.time_of_day_habits[bucket][appKey] || 0) + 1;
      }

      if (/doitwithai/i.test(title)) {
        this.state.semantic_profile.inferred_projects['DoItWithAI.tools'] = {
          name: 'DoItWithAI.tools',
          last_seen: now.toISOString(),
          context: title
        };
        this.state.working_memory.active_project_inferred = 'DoItWithAI.tools';
      }
      if (/chatgpt|gemini|claude|antigravity/i.test(title)) {
        const wfEntry = `${title} (${proc})`;
        if (!this.state.semantic_profile.frontier_ai_workflows.includes(wfEntry)) {
          this.state.semantic_profile.frontier_ai_workflows = [
            ...this.state.semantic_profile.frontier_ai_workflows.slice(-14),
            wfEntry
          ];
        }
      }

      if (/unusual traffic|human verification|captcha|security check/i.test(title)) {
        blockers.push({ kind: 'captcha_verification', window: title, suggestion: 'Complete the browser human verification check, then say "check again".' });
      } else if (/update required|update available|updating steam|patch available/i.test(title)) {
        blockers.push({ kind: 'app_update_required', window: title, suggestion: 'Application requires an update before launching. Ask me to start the update if you want.' });
      } else if (/\.dll|missing dll|system error|entry point not found|application error|0xc0000/i.test(title)) {
        blockers.push({ kind: 'system_or_dll_error', window: title, suggestion: 'Detected a system/DLL error dialog. I can diagnose the missing DLL/runtime and guide or execute the fix.' });
      } else if (/no internet|err_internet_disconnected|server not found|site can't be reached|dns_probe/i.test(title)) {
        blockers.push({ kind: 'network_disconnected', window: title, suggestion: 'Multiple pages or network checks indicate your internet connection is offline or DNS is unreachable.' });
      }
    }

    this.state.working_memory.detected_blockers = blockers;

    const lastEp = this.state.episodic_timeline[this.state.episodic_timeline.length - 1];
    const windowSummary = openWindows.slice(0, 6).map(w => w.title).join(' | ');
    if (!lastEp || lastEp.window_summary !== windowSummary) {
      this.state.episodic_timeline.push({
        timestamp: now.toISOString(),
        time_bucket: bucket,
        active_window: primary.title || '',
        window_summary: windowSummary,
        inferred_project: this.state.working_memory.active_project_inferred || null,
        blockers_count: blockers.length
      });
      if (this.state.episodic_timeline.length > 120) {
        this.state.episodic_timeline.splice(0, this.state.episodic_timeline.length - 120);
      }
      if (!process.env.PC_AGENT_HEADLESS_TEST) this.save();
    }

    return this.state;
  }

  buildProfileSummaryForPrompt() {
    const projects = Object.values(this.state.semantic_profile.inferred_projects || {}).map(p => `${p.name} ("${p.context}")`);
    const topApps = Object.entries(this.state.semantic_profile.frequent_apps || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k]) => k);
    const blockers = this.state.working_memory.detected_blockers || [];
    const activeDir = this.getActiveDriveOrFolder();
    const activeApp = this.state.working_memory.active_app_label;
    const ubp = this.state.user_behavior_profile || {};

    const lines = [];
    if (activeDir) lines.push(`- Last Inspected Drive / Folder in Session: \`${activeDir}\``);
    if (activeApp) lines.push(`- Last Controlled Desktop Application in Session: **${activeApp}** (${this.state.working_memory.last_in_app_action || 'focused'})`);
    if (Array.isArray(ubp.preferred_drives) && ubp.preferred_drives.length) {
      lines.push(`- User's Active Drives (A:–Z:): ${ubp.preferred_drives.join(', ')}`);
    }
    if (Array.isArray(ubp.saved_files_ledger) && ubp.saved_files_ledger.length) {
      const recentFiles = ubp.saved_files_ledger.slice(-5).map(f => `\`${f.path}\``).join(', ');
      lines.push(`- Recently Saved Files in User Profile: ${recentFiles}`);
    }
    if (Array.isArray(ubp.recent_tab_interactions) && ubp.recent_tab_interactions.length) {
      lines.push(`- Recently Interacted Browser/App Tabs: ${ubp.recent_tab_interactions.slice(-6).join(', ')}`);
    }
    if (projects.length) lines.push(`- Active Founder Projects Observed on Screen: ${projects.join(', ')}`);
    if (topApps.length) lines.push(`- Frequently Used Applications: ${topApps.join(', ')}`);
    if (blockers.length) {
      lines.push(`- Active Screen Blockers / Alerts Detected: ${blockers.map(b => `[${b.kind}] ${b.window} -> ${b.suggestion}`).join('; ')}`);
    }
    return lines.length ? `\n[Vision & Conversation-Learned User Profile & Working Memory:]\n${lines.join('\n')}` : '';
  }
}

const globalVisionProfileMemory = new VisionProfileMemoryEngine();

module.exports = {
  VisionProfileMemoryEngine,
  globalVisionProfileMemory
};
