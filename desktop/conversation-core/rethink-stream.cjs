'use strict';

function formatInterleavedTraceToMarkdown(trace) {
  if (!trace || !Array.isArray(trace.blocks)) return '';
  const lines = [`**${trace.elapsed_label || 'Working…'}** · Profile: \`${trace.browser_profile || 'AgentControlProfile'}\` · Unified PC Access`, ''];
  for (const b of trace.blocks) {
    if (b.type === 'narrative') {
      lines.push(b.text_en || '');
      if (b.text_ur) lines.push(`> *${b.text_ur}*`);
      lines.push('');
    } else if (b.type === 'action_group') {
      lines.push(`* **🌐 ${b.summary}**`);
      for (const s of b.steps || []) {
        const icon = s.icon === 'file' ? '📖' : s.icon === 'rethink' ? '↻' : s.icon === 'check' ? '✓' : '🌐';
        lines.push(`  * ${icon} ${s.label}`);
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}

function detectMidTurnChannelRecovery(initialChannels = [], currentChannels = []) {
  const initSet = new Set(initialChannels.filter(c => c.connected).map(c => c.platform));
  const newlyConnected = currentChannels.filter(c => c.connected && !initSet.has(c.platform)).map(c => c.platform);
  return {
    recovered: newlyConnected.length > 0,
    newly_connected_platforms: newlyConnected,
    narrative: newlyConnected.length > 0
      ? `Detected newly connected channel(s) mid-turn: ${newlyConnected.join(', ')}. Submitting pending uploads automatically.`
      : 'No additional channels connected during turn.'
  };
}

module.exports = {
  formatInterleavedTraceToMarkdown,
  detectMidTurnChannelRecovery
};
