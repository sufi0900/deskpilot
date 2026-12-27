'use strict';

/**
 * PC Voice Agent v5.12.0 — Phase 6: Adapter Capability Contracts & Dynamic 9B Tool Shortlist
 *
 * Each Windows or Browser adapter explicitly declares:
 *   - what it can read (read_capabilities)
 *   - what it can change/mutate (change_capabilities)
 *   - what it can verify (verify_capabilities)
 *   - what is unsupported or requires a specific method (unsupported_actions)
 *
 * If an app exposes only its window title (or an unverified operation is requested),
 * the agent reports the exact capability boundary and returns an explicit
 * unsupported/blocked status rather than guessing or claiming false completion.
 */

const ADAPTER_CAPABILITY_CONTRACTS = Object.freeze({
  browser_extension: Object.freeze({
    adapter_id: 'browser_extension',
    label: 'Personal Browser MV3 Extension Bridge (Chrome / Edge / Brave)',
    scope: 'browser',
    read_capabilities: Object.freeze([
      'list_open_tabs',
      'read_active_tab_dom_text',
      'read_tab_url_and_title',
      'detect_login_or_verification_blocker'
    ]),
    change_capabilities: Object.freeze([
      'select_or_focus_tab',
      'close_tab'
    ]),
    verify_capabilities: Object.freeze([
      'sha256_page_text_receipt',
      'tab_identity_recheck_across_packets',
      'active_tab_selection_verification'
    ]),
    unsupported_actions: Object.freeze([
      'bypass_captcha_or_login',
      'read_unloaded_infinite_scroll',
      'read_cross_origin_closed_shadow_dom',
      'modify_browser_extensions_or_passwords'
    ])
  }),

  playwright_agent_profile: Object.freeze({
    adapter_id: 'playwright_agent_profile',
    label: 'Isolated Playwright AgentControlProfile Browser',
    scope: 'public_web',
    read_capabilities: Object.freeze([
      'navigate_public_url',
      'read_rendered_dom_body',
      'capture_page_title_and_status'
    ]),
    change_capabilities: Object.freeze([
      'click_public_element',
      'fill_non_credential_input',
      'scroll_page'
    ]),
    verify_capabilities: Object.freeze([
      'http_status_receipt',
      'final_url_and_timestamp_receipt',
      'dom_content_hash'
    ]),
    unsupported_actions: Object.freeze([
      'access_personal_chrome_cookies',
      'switch_owner_personal_tabs',
      'autofill_passwords_or_payment_fields'
    ])
  }),

  notepad_win11_adapter: Object.freeze({
    adapter_id: 'notepad_win11_adapter',
    label: 'Windows 11 Notepad UIA + TabState/SavedPath Adapter',
    scope: 'notepad',
    read_capabilities: Object.freeze([
      'list_notepad_tabs',
      'read_unsaved_tabstate_bin_buffer',
      'read_saved_disk_file_utf8'
    ]),
    change_capabilities: Object.freeze([
      'focus_or_switch_notepad_tab',
      'save_verified_copy_to_drive_or_folder'
    ]),
    verify_capabilities: Object.freeze([
      'active_tab_uia_selection_check',
      'disk_readback_byte_and_sha256_match'
    ]),
    unsupported_actions: Object.freeze([
      'overwrite_existing_file_without_confirmation',
      'write_to_protected_system_directories'
    ])
  }),

  windows_explorer_file_adapter: Object.freeze({
    adapter_id: 'windows_explorer_file_adapter',
    label: 'Windows File Explorer & Verified File I/O Adapter',
    scope: 'explorer_and_files',
    read_capabilities: Object.freeze([
      'list_open_explorer_folders',
      'inspect_allowed_folder_entries',
      'read_verified_note_or_text_file'
    ]),
    change_capabilities: Object.freeze([
      'create_folder_and_write_verified_note',
      'open_explicit_file_or_folder_in_shell'
    ]),
    verify_capabilities: Object.freeze([
      'wx_exclusive_create_and_fsync',
      'byte_for_byte_readback_and_sha256'
    ]),
    unsupported_actions: Object.freeze([
      'fuzzy_launch_unmentioned_files',
      'delete_files_without_explicit_confirmation',
      'modify_windows_or_appdata_system_files'
    ])
  }),

  window_title_only_adapter: Object.freeze({
    adapter_id: 'window_title_only_adapter',
    label: 'Generic Windows App (Window-Title & Screenshot Access Only)',
    scope: 'generic_window',
    read_capabilities: Object.freeze([
      'read_window_title_and_process_name',
      'capture_window_screenshot'
    ]),
    change_capabilities: Object.freeze([
      'focus_or_minimize_window'
    ]),
    verify_capabilities: Object.freeze([
      'foreground_window_handle_check',
      'screenshot_png_artifact_hash'
    ]),
    unsupported_actions: Object.freeze([
      'read_internal_document_text_without_supported_adapter',
      'edit_internal_canvas_or_proprietary_buffer',
      'execute_unverified_in_app_macros'
    ])
  })
});

function getAdapterCapabilityContract(adapterOrApp = '') {
  const key = String(adapterOrApp || '').trim().toLowerCase();
  if (ADAPTER_CAPABILITY_CONTRACTS[key]) return ADAPTER_CAPABILITY_CONTRACTS[key];
  if (/\b(?:chrome|edge|brave|firefox|browser|tab)\b/.test(key)) return ADAPTER_CAPABILITY_CONTRACTS.browser_extension;
  if (/\b(?:playwright|public_web)\b/.test(key)) return ADAPTER_CAPABILITY_CONTRACTS.playwright_agent_profile;
  if (/\bnotepad\b/.test(key)) return ADAPTER_CAPABILITY_CONTRACTS.notepad_win11_adapter;
  if (/\b(?:explorer|folder|file|drive)\b/.test(key)) return ADAPTER_CAPABILITY_CONTRACTS.windows_explorer_file_adapter;
  return ADAPTER_CAPABILITY_CONTRACTS.window_title_only_adapter;
}

function evaluateCapabilitySupport({ appOrAdapter = '', operation = '' } = {}) {
  const contract = getAdapterCapabilityContract(appOrAdapter);
  const op = String(operation || '').trim().toLowerCase();

  const allSupported = [
    ...contract.read_capabilities,
    ...contract.change_capabilities,
    ...contract.verify_capabilities
  ];

  const isSupported = allSupported.some(cap => cap === op || cap.includes(op) || op.includes(cap));
  const isExplicitlyUnsupported = contract.unsupported_actions.some(u => u === op || u.includes(op) || op.includes(u));

  if (isSupported && !isExplicitlyUnsupported) {
    return {
      supported: true,
      status: 'supported',
      adapter_id: contract.adapter_id,
      contract
    };
  }

  return {
    supported: false,
    status: 'unsupported',
    adapter_id: contract.adapter_id,
    contract,
    explanation: `The adapter "${contract.label}" does not support "${operation}". It can read [${contract.read_capabilities.join(', ')}], change [${contract.change_capabilities.join(', ')}], and verify [${contract.verify_capabilities.join(', ')}].`
  };
}

module.exports = {
  ADAPTER_CAPABILITY_CONTRACTS,
  getAdapterCapabilityContract,
  evaluateCapabilitySupport
};
