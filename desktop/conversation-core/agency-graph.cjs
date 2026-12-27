'use strict';

function validateHierarchyAccess({ actorRole, actorGroupId = null, targetRole, targetGroupId = null, action = 'inspect' }) {
  if (actorRole === 'main_assistant') {
    return { permitted: true, authority: 'global_executive_authority' };
  }
  if (actorRole === 'group_head') {
    if (targetRole === 'main_assistant') {
      return { permitted: false, reason: 'group_head_cannot_interrupt_main_assistant' };
    }
    if (actorGroupId && targetGroupId && actorGroupId === targetGroupId) {
      return { permitted: true, authority: 'group_head_supervision_and_interrupt' };
    }
    if (action === 'inspect') {
      return { permitted: true, authority: 'cross_head_read_visibility' };
    }
    return { permitted: false, reason: 'cross_group_write_requires_main_assistant' };
  }
  if (actorRole === 'worker_agent') {
    if (action === 'handoff' || action === 'inspect') {
      return { permitted: true, authority: 'peer_node_handoff' };
    }
    return { permitted: false, reason: 'worker_cannot_interrupt_hierarchy' };
  }
  return { permitted: false, reason: 'unknown_role' };
}

module.exports = {
  validateHierarchyAccess
};
