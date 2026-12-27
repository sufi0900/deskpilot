'use strict';

/**
 * PC Voice Agent v2.1.0 (Phase 3) — Voyager-Style Procedural Skill Library
 *
 * Grounded in:
 * - Voyager: An Open-Ended Embodied Agent with Large Language Models (arXiv:2305.16291)
 * - Skill Library Pattern (Agentic Design) — Reusable Executable Skill Chains Stored in Procedural Memory
 *
 * PERMANENT UNIVERSAL & GLOBAL ARCHITECTURE LAW (A-Z / All-Case Generalization):
 * 1. Stores generalized, parameterized skill chains (never hardcoded to one URL, file, or app).
 * 2. Indexes each proven multi-step chain by normalized goal tokens + skill sequence so any 9B local model
 *    can retrieve and reuse proven workflows with minimal prompt tokens and zero drift.
 */

const fs = require('fs');
const path = require('path');

class ProceduralSkillLibrary {
  constructor({ storagePath = null } = {}) {
    this.storagePath = storagePath || path.join(process.cwd(), 'runtime-data', 'procedural-skill-library.json');
    this.skills = this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.storagePath)) {
        const raw = JSON.parse(fs.readFileSync(this.storagePath, 'utf8'));
        return Array.isArray(raw?.skills) ? raw.skills : [];
      }
    } catch {}
    return [];
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.storagePath), { recursive: true });
      fs.writeFileSync(this.storagePath, JSON.stringify({
        schema_version: '2.1.0',
        updated_at: new Date().toISOString(),
        skills: this.skills.slice(-100)
      }, null, 2));
    } catch {}
  }

  _tokenizeGoal(goal = '') {
    const stop = new Set(['the', 'a', 'an', 'to', 'in', 'on', 'for', 'and', 'then', 'my', 'it', 'is', 'of', 'with', 'from', 'that', 'this', 'please', 'can', 'you', 'u']);
    return String(goal || '')
      .toLowerCase()
      .replace(/https?:\/\/[^\s]+/g, ' url ')
      .replace(/[^a-z0-9_]+/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 2 && !stop.has(t));
  }

  recordVerifiedSkillChain({ goal = '', skillSequence = [], category = 'general' } = {}) {
    const tokens = this._tokenizeGoal(goal);
    const cleanSeq = (Array.isArray(skillSequence) ? skillSequence : []).filter(Boolean);
    if (!tokens.length || cleanSeq.length < 2) return null;

    const sig = cleanSeq.join('->');
    const existing = this.skills.find(s => s.signature === sig);
    if (existing) {
      existing.success_count += 1;
      existing.last_used_at = new Date().toISOString();
      for (const tok of tokens) {
        if (!existing.keywords.includes(tok) && existing.keywords.length < 24) {
          existing.keywords.push(tok);
        }
      }
      this.save();
      return existing;
    }

    const entry = {
      id: 'proc_' + Date.now() + '_' + (this.skills.length + 1),
      category,
      signature: sig,
      skill_sequence: cleanSeq,
      keywords: tokens.slice(0, 18),
      example_goal: String(goal || '').slice(0, 140),
      success_count: 1,
      created_at: new Date().toISOString(),
      last_used_at: new Date().toISOString()
    };
    this.skills.push(entry);
    this.save();
    return entry;
  }

  retrieveBestMatch(goal = '') {
    const qTokens = this._tokenizeGoal(goal);
    if (!qTokens.length || !this.skills.length) return null;

    let best = null;
    let bestScore = 0;
    for (const sk of this.skills) {
      const overlap = qTokens.filter(t => sk.keywords.includes(t)).length;
      if (overlap === 0) continue;
      const ratio = overlap / Math.max(2, Math.min(qTokens.length, sk.keywords.length));
      const score = ratio * 100 + Math.min(20, sk.success_count * 2);
      if (score > bestScore && overlap >= 2) {
        bestScore = score;
        best = { ...sk, match_score: Math.round(score) };
      }
    }
    return best;
  }

  buildHintForPrompt(goal = '') {
    const match = this.retrieveBestMatch(goal);
    if (!match) return '';
    return `\n[Procedural Skill Memory Hint (Proven ${match.success_count}x):] Similar task succeeded using chain: ${match.skill_sequence.join(' -> ')}.`;
  }
}

const globalProceduralSkillLibrary = new ProceduralSkillLibrary();

module.exports = {
  ProceduralSkillLibrary,
  globalProceduralSkillLibrary
};
