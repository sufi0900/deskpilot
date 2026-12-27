$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$rawIn = [Console]::In.ReadToEnd()
$a = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($rawIn)) | ConvertFrom-Json
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms
Add-Type -Namespace Atomic -Name Window -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool BringWindowToTop(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindowAsync(System.IntPtr h,int n);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr hWnd, uint Msg, System.IntPtr wParam, System.IntPtr lParam);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, int dwExtraInfo);
'@

Add-Type -Namespace Atomic -Name RestartManager -MemberDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential)]
public struct RM_UNIQUE_PROCESS {
    public int dwProcessId;
    public System.Runtime.InteropServices.ComTypes.FILETIME ProcessStartTime;
}

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct RM_PROCESS_INFO {
    public RM_UNIQUE_PROCESS Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string strAppName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string strServiceShortName;
    public int ApplicationType;
    public uint AppStatus;
    public uint TSSessionId;
    [MarshalAs(UnmanagedType.Bool)] public bool bRestartable;
}

public static class FileLockInspector {
    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
    static extern int RmStartSession(out uint pSessionHandle, int dwSessionFlags, string strSessionKey);
    [DllImport("rstrtmgr.dll")]
    static extern int RmEndSession(uint pSessionHandle);
    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
    static extern int RmRegisterResources(uint pSessionHandle, uint nFiles, string[] rgsFilenames, uint nApplications, [In] RM_UNIQUE_PROCESS[] rgApplications, uint nServices, string[] rgsServiceNames);
    [DllImport("rstrtmgr.dll")]
    static extern int RmGetList(uint dwSessionHandle, out uint pnProcInfoNeeded, ref uint pnProcInfo, [In, Out] RM_PROCESS_INFO[] rgAffectedApps, ref uint lpdwRebootReasons);

    public static RM_PROCESS_INFO[] GetLockingProcesses(string path) {
        uint handle;
        string key = Guid.NewGuid().ToString();
        if (RmStartSession(out handle, 0, key) != 0) return new RM_PROCESS_INFO[0];
        try {
            string[] resources = new string[] { path };
            if (RmRegisterResources(handle, (uint)resources.Length, resources, 0, null, 0, null) != 0) return new RM_PROCESS_INFO[0];
            uint needed = 0, count = 0, reason = 0;
            int res = RmGetList(handle, out needed, ref count, null, ref reason);
            if (res == 234 && needed > 0) {
                RM_PROCESS_INFO[] infos = new RM_PROCESS_INFO[needed];
                count = needed;
                if (RmGetList(handle, out needed, ref count, infos, ref reason) == 0) {
                    return infos;
                }
            }
            return new RM_PROCESS_INFO[0];
        } finally {
            RmEndSession(handle);
        }
    }
}
'@

function Focus-WindowHandle($proc) {
  if (!$proc -or !$proc.MainWindowHandle) { return }
  $hwnd = $proc.MainWindowHandle
  if ([Atomic.Window]::IsIconic($hwnd)) {
    [Atomic.Window]::ShowWindowAsync($hwnd, 9) | Out-Null
    Start-Sleep -Milliseconds 220
  }
  # Unlock Windows 11 Foreground Lock Timeout using harmless Alt keyup + AppActivate
  [Atomic.Window]::keybd_event(0x12, 0, 0, 0)
  [Atomic.Window]::keybd_event(0x12, 0, 2, 0)
  try {
    $ws = New-Object -ComObject WScript.Shell
    $ws.AppActivate($proc.Id) | Out-Null
  } catch {}
  [Atomic.Window]::BringWindowToTop($hwnd) | Out-Null
  [Atomic.Window]::SetForegroundWindow($hwnd) | Out-Null
  Start-Sleep -Milliseconds 220
}

function Select-TabElement($el) {
  if (!$el) { return $false }
  $selPat = $null
  if ($el.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selPat)) {
    try { $selPat.Select(); Start-Sleep -Milliseconds 180; return $true } catch {}
  }
  $invPat = $null
  if ($el.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$invPat)) {
    try { $invPat.Invoke(); Start-Sleep -Milliseconds 180; return $true } catch {}
  }
  # Fallback for Chrome/Chromium TabItems that expose BoundingRectangle without SelectionItemPattern
  try {
    $rect = $el.Current.BoundingRectangle
    if (!$rect.IsEmpty -and $rect.Width -gt 4 -and $rect.Height -gt 4) {
      $cx = [int]($rect.Left + ($rect.Width / 2))
      $cy = [int]($rect.Top + ($rect.Height / 2))
      [Atomic.Window]::SetCursorPos($cx, $cy) | Out-Null
      Start-Sleep -Milliseconds 60
      [Atomic.Window]::mouse_event(0x0002, 0, 0, 0, 0)
      [Atomic.Window]::mouse_event(0x0004, 0, 0, 0, 0)
      Start-Sleep -Milliseconds 200
      return $true
    }
  } catch {}
  return $false
}

function Get-WindowTabs($winHandle, $winTitle) {
  if (!$winHandle) { return @() }
  $rootEl = [Windows.Automation.AutomationElement]::FromHandle($winHandle)
  if (!$rootEl) { return @() }
  $cond = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::TabItem)
  $rawTabs = @($rootEl.FindAll([Windows.Automation.TreeScope]::Subtree, $cond))
  $out = @()
  $idx = 0
  foreach ($el in $rawTabs) {
    $nm = $el.Current.Name
    if (!$nm -or $nm -match '^(?:Add New Tab|New Tab|New tab)$') { continue }
    $idx++
    $sel = $false
    $pat = $null
    if ($el.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pat)) {
      $sel = [bool]$pat.Current.IsSelected
    } elseif ($winTitle -and $winTitle.IndexOf($nm, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      $sel = $true
    }
    $out += [pscustomobject]@{
      index = $idx
      name = $nm
      is_active = $sel
      is_dirty = ($nm.StartsWith('*') -or ($sel -and $winTitle -and $winTitle.StartsWith('*')))
      element = $el
      key = (($el.GetRuntimeId() -join '.') + '_' + $idx)
    }
  }
  return $out
}

function Read-UiaTextPattern($rootEl) {
  if (!$rootEl) { return '' }
  $tp = $null
  if ($rootEl.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern, [ref]$tp)) {
    try {
      $txt = $tp.DocumentRange.GetText(8000)
      if ($txt -and $txt.Trim().Length -gt 0) { return $txt.Trim() }
    } catch {}
  }
  $vp = $null
  if ($rootEl.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
    try {
      $val = $vp.Current.Value
      if ($val -and $val.Trim().Length -gt 0) { return $val.Trim() }
    } catch {}
  }
  $docCond = New-Object Windows.Automation.OrCondition(
    (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Document)),
    (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Edit))
  )
  $edits = @($rootEl.FindAll([Windows.Automation.TreeScope]::Subtree, $docCond))
  foreach ($ed in $edits) {
    $edTp = $null
    if ($ed.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern, [ref]$edTp)) {
      try {
        $t = $edTp.DocumentRange.GetText(8000)
        if ($t -and $t.Trim().Length -gt 0) { return $t.Trim() }
      } catch {}
    }
    $edVp = $null
    if ($ed.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$edVp)) {
      try {
        $v = $edVp.Current.Value
        if ($v -and $v.Trim().Length -gt 0) { return $v.Trim() }
      } catch {}
    }
  }
  return ''
}

if ($a.skill -eq 'clipboard_set_text') {
  [Windows.Forms.Clipboard]::SetText([string]$a.text)
  @{ ok = $true; bytes = [Text.Encoding]::UTF8.GetByteCount([string]$a.text) } | ConvertTo-Json -Compress
  exit 0
}

if ($a.skill -eq 'inspect_file_locks') {
  $fp = [string]$a.file_path
  $locks = @()
  if ($fp -and (Test-Path -LiteralPath $fp)) {
    $rawLocks = @([Atomic.RestartManager.FileLockInspector]::GetLockingProcesses($fp))
    foreach ($lk in $rawLocks) {
      $locks += [pscustomobject]@{
        pid = $lk.Process.dwProcessId
        app_name = $lk.strAppName
        restartable = [bool]$lk.bRestartable
      }
    }
  }
  @{ ok = $true; file_path = $fp; is_locked = ($locks.Count -gt 0); locking_processes = $locks } | ConvertTo-Json -Depth 4 -Compress
  exit 0
}

if ($a.skill -eq 'close_explorer_folder') {
  $folderQuery = ([string]$a.folder_target).Trim()
  $shell = New-Object -ComObject Shell.Application
  $closedList = @()
  foreach ($sw in @($shell.Windows())) {
    try {
      $locName = [string]$sw.LocationName
      $locPath = [string]$sw.Document.Folder.Self.Path
      $locUrl  = [string]$sw.LocationURL
      $matched = $false
      if (!$folderQuery -or $folderQuery -eq 'all') {
        $matched = $true
      } elseif (
        ($locName -and $locName.IndexOf($folderQuery, [StringComparison]::OrdinalIgnoreCase) -ge 0) -or
        ($locPath -and $locPath.IndexOf($folderQuery, [StringComparison]::OrdinalIgnoreCase) -ge 0) -or
        ($locUrl  -and $locUrl.IndexOf($folderQuery, [StringComparison]::OrdinalIgnoreCase) -ge 0)
      ) {
        $matched = $true
      }
      if ($matched) {
        $closedList += [pscustomobject]@{ name = $locName; path = $locPath }
        $sw.Quit()
      }
    } catch {}
  }
  if ($closedList.Count -gt 0) {
    @{
      ok = $true
      closed_count = $closedList.Count
      closed_folders = $closedList
      method = 'shell_com_quit'
    } | ConvertTo-Json -Depth 4 -Compress
    exit 0
  }
  # Fallback: check Windows 11 Explorer (CabinetWClass) UIA TabItems if folder is open as a tab
  $expProcs = @(Get-Process -Name explorer -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
  foreach ($ep in $expProcs) {
    $tabs = @(Get-WindowTabs $ep.MainWindowHandle $ep.MainWindowTitle)
    $hitTab = $tabs | Where-Object { !$folderQuery -or $_.name.IndexOf($folderQuery, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object -First 1
    if ($hitTab) {
      Focus-WindowHandle $ep
      Select-TabElement $hitTab.element | Out-Null
      [Windows.Forms.SendKeys]::SendWait('^w')
      Start-Sleep -Milliseconds 220
      @{
        ok = $true
        closed_count = 1
        closed_folders = @([pscustomobject]@{ name = $hitTab.name; path = $folderQuery })
        method = 'explorer_uia_tab_ctrl_w'
      } | ConvertTo-Json -Depth 4 -Compress
      exit 0
    }
  }
  @{ ok = $false; error = "No open File Explorer folder or tab matched '$folderQuery'" } | ConvertTo-Json -Compress
  exit 0
}

$targetStr = [string]$a.window_target
$allProcs = @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -ne '' -and $_.MainWindowTitle -notmatch 'PC Voice Agent' })
$patterns = @($targetStr)
if ($targetStr -match 'browser|chrome') {
  $patterns = @('chrome', 'msedge', 'firefox', 'brave', 'opera')
} elseif ($targetStr -match 'notepad') {
  $patterns = @('notepad')
} elseif ($targetStr -match 'explorer|folder') {
  $patterns = @('explorer')
}

$matchesByName = @()
foreach ($pItem in $allProcs) {
  foreach ($pat in $patterns) {
    if ($pItem.ProcessName -match $pat -or $pItem.MainWindowTitle.IndexOf($pat, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      $matchesByName += $pItem
      break
    }
  }
}

if (!$matchesByName.Count) {
  @{ ok = $false; error = "No open window matched '$targetStr'" } | ConvertTo-Json -Compress
  exit 0
}

# Prefer non-dirty / Untitled window when opening or creating a new tab in Notepad, otherwise first matching window
$p = $matchesByName[0]
if ($matchesByName.Count -gt 1 -and $a.skill -eq 'create_new_tab') {
  $cleanWin = $matchesByName | Where-Object { !$_.MainWindowTitle.StartsWith('*') } | Select-Object -First 1
  if ($cleanWin) { $p = $cleanWin }
}

Focus-WindowHandle $p
$h = $p.MainWindowHandle
$r = @{ ok = $true; window_title = $p.MainWindowTitle }

switch ($a.skill) {
  'focus_desktop_window' {}
  'inspect_window_tabs' {
    $allTabs = @()
    foreach ($candProc in $matchesByName) {
      $tList = @(Get-WindowTabs $candProc.MainWindowHandle $candProc.MainWindowTitle)
      foreach ($tItem in $tList) {
        $allTabs += [pscustomobject]@{
          index = ($allTabs.Count + 1)
          name = $tItem.name
          is_active = $tItem.is_active
          is_dirty = $tItem.is_dirty
          window_title = $candProc.MainWindowTitle
        }
      }
    }
    if (!$allTabs.Count) {
      $allTabs = @([pscustomobject]@{ index = 1; name = $p.MainWindowTitle; is_active = $true; is_dirty = $p.MainWindowTitle.StartsWith('*') })
    }
    $r.tabs = $allTabs
  }
  'switch_window_tab' {
    $switchedName = ''
    foreach ($candProc in $matchesByName) {
      $tabs = @(Get-WindowTabs $candProc.MainWindowHandle $candProc.MainWindowTitle)
      if (!$tabs.Count) { continue }
      $targetIdx = [int]$a.tab_index
      if ($targetIdx -eq -1) { $targetIdx = $tabs.Count }
      $hit = $null
      if ($a.tab_name) {
        $hit = $tabs | Where-Object { $_.name.IndexOf([string]$a.tab_name, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object -First 1
      } else {
        $hit = $tabs | Where-Object { $_.index -eq $targetIdx } | Select-Object -First 1
      }
      if ($hit) {
        Focus-WindowHandle $candProc
        Select-TabElement $hit.element | Out-Null
        $switchedName = $hit.name
        break
      }
    }
    if (!$switchedName) {
      $idxKey = if ($a.tab_index -ge 1 -and $a.tab_index -le 9) { [string]$a.tab_index } else { '1' }
      [Windows.Forms.SendKeys]::SendWait('^' + $idxKey)
      Start-Sleep -Milliseconds 180
      $switchedName = if ($a.tab_name) { [string]$a.tab_name } else { "Tab #$idxKey" }
    }
    $r.switched_tab = $switchedName
  }
  'close_window_tab' {
    $closedName = ''
    $forceClose = [bool]$a.force_close
    foreach ($candProc in $matchesByName) {
      $tabs = @(Get-WindowTabs $candProc.MainWindowHandle $candProc.MainWindowTitle)
      if (!$tabs.Count) { continue }
      $beforeCount = $tabs.Count
      $targetIdx = [int]$a.tab_index
      if ($targetIdx -eq -1) { $targetIdx = $tabs.Count }
      $hit = $null
      if ($a.tab_name) {
        $hit = $tabs | Where-Object { $_.name.IndexOf([string]$a.tab_name, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object -First 1
      } elseif ($targetIdx -ge 1) {
        $hit = $tabs | Where-Object { $_.index -eq $targetIdx } | Select-Object -First 1
      } else {
        $hit = $tabs | Where-Object { $_.is_active } | Select-Object -First 1
      }
      if ($hit) {
        if ($hit.is_dirty -and !$forceClose) {
          @{
            ok = $false
            blocked = $true
            code = 'DIRTY_TAB_CLOSE_BLOCKED'
            is_dirty = $true
            tab_name = $hit.name
            error = "Tab '$($hit.name)' has unsaved (*) changes. Confirm or save before closing."
          } | ConvertTo-Json -Compress
          exit 0
        }
        Focus-WindowHandle $candProc
        Select-TabElement $hit.element | Out-Null
        [Windows.Forms.SendKeys]::SendWait('^w')
        Start-Sleep -Milliseconds 220
        $afterTabs = @(Get-WindowTabs $candProc.MainWindowHandle $candProc.MainWindowTitle)
        $closedName = $hit.name
        $r.closed_tab = $closedName
        $r.tabs_before = $beforeCount
        $r.tabs_after = $afterTabs.Count
        break
      }
    }
    if (!$closedName) {
      if ($p.MainWindowTitle.StartsWith('*') -and !$forceClose) {
        @{
          ok = $false
          blocked = $true
          code = 'DIRTY_TAB_CLOSE_BLOCKED'
          is_dirty = $true
          tab_name = $p.MainWindowTitle
          error = "Active document '$($p.MainWindowTitle)' has unsaved (*) changes. Confirm or save before closing."
        } | ConvertTo-Json -Compress
        exit 0
      }
      [Windows.Forms.SendKeys]::SendWait('^w')
      Start-Sleep -Milliseconds 200
      $r.closed_tab = if ($a.tab_name) { [string]$a.tab_name } else { $p.MainWindowTitle }
    }
  }
  'close_desktop_window' {
    $forceClose = [bool]$a.force_close
    $tabs = @(Get-WindowTabs $h $p.MainWindowTitle)
    $dirtyTab = $tabs | Where-Object { $_.is_dirty } | Select-Object -First 1
    if (($p.MainWindowTitle.StartsWith('*') -or $dirtyTab) -and !$forceClose) {
      $dirtyLabel = if ($dirtyTab) { $dirtyTab.name } else { $p.MainWindowTitle }
      @{
        ok = $false
        blocked = $true
        code = 'DIRTY_WINDOW_CLOSE_BLOCKED'
        is_dirty = $true
        window_title = $p.MainWindowTitle
        error = "Window '$($p.MainWindowTitle)' contains unsaved (*) changes in '$dirtyLabel'. Confirm or save before closing."
      } | ConvertTo-Json -Compress
      exit 0
    }
    $rootEl = [Windows.Automation.AutomationElement]::FromHandle($h)
    $winPat = $null
    $closedVia = 'wm_close'
    if ($rootEl -and $rootEl.TryGetCurrentPattern([Windows.Automation.WindowPattern]::Pattern, [ref]$winPat)) {
      try {
        $winPat.Close()
        $closedVia = 'uia_window_pattern_close'
      } catch {
        [Atomic.Window]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
      }
    } else {
      [Atomic.Window]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    }
    Start-Sleep -Milliseconds 200
    $r.closed_window = $p.MainWindowTitle
    $r.method = $closedVia
  }
  'create_new_tab' {
    $isNotepad = ($p.ProcessName -match 'notepad')
    $key = if ($isNotepad) { '^n' } else { '^t' }
    [Windows.Forms.SendKeys]::SendWait($key)
    Start-Sleep -Milliseconds 260
    $r.shortcut = $key
    $r.tab_key = 'new_tab_' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  }
  'read_window_uia_text' {
    $root = [Windows.Automation.AutomationElement]::FromHandle($h)
    $r.items = @($root.FindAll([Windows.Automation.TreeScope]::Subtree, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name } | Where-Object { $_ -and $_.Length -ge 2 } | Select-Object -Unique -First 30)
    $docText = Read-UiaTextPattern $root
    if ($docText) { $r.document_text = $docText }
  }
  'paste_to_focused_window' {
    if ($a.text) {
      [Windows.Forms.Clipboard]::SetText([string]$a.text)
    }
    Focus-WindowHandle $p
    [Windows.Forms.SendKeys]::SendWait('^v')
    Start-Sleep -Milliseconds 240
    $r.pasted_chars = ([string]$a.text).Length
  }
}

$r | ConvertTo-Json -Depth 4 -Compress
exit 0
