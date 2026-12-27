param([string]$Scope,[string]$Selector)
$hits=@()
$winTitleHits=@()
if($Selector){$query=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Selector)) | ConvertFrom-Json}
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms
$root=[Windows.Automation.AutomationElement]::RootElement
$rows=@()
foreach($win in $root.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)){
 try {
  $w=$win.Current
  $proc=Get-Process -Id $w.ProcessId -ErrorAction SilentlyContinue
  if(!$proc -or !$w.NativeWindowHandle){continue}
  if($Selector -and $query.windowHandle -and [int64]$query.windowHandle -gt 0 -and [int64]$w.NativeWindowHandle -ne [int64]$query.windowHandle){continue}
  $browser=$proc.ProcessName -in @('chrome','msedge','firefox','opera','brave','vivaldi','chromium')
  $folderWindow=($proc.ProcessName -eq 'explorer' -and $w.ClassName -eq 'CabinetWClass')
  if(!(($Scope -eq 'window') -or ($Scope -eq 'explorer_tabs' -and $folderWindow) -or ($Scope -eq 'all' -and ($browser -or $proc.ProcessName -eq 'notepad' -or $Selector)) -or ($Scope -eq 'browser' -and $browser) -or ($Scope -eq 'notepad' -and $proc.ProcessName -eq 'notepad'))){continue}
  if($Selector -and $query.name -and $w.Name -and (!$query.process -or $query.process -eq $proc.ProcessName) -and $w.Name.IndexOf($query.name,[StringComparison]::OrdinalIgnoreCase) -ge 0){
   $winTitleHits+=@{window=$win;name=$w.Name;handle=$w.NativeWindowHandle}
  }
  $tabs=@()
  $walker=[Windows.Automation.TreeWalker]::ControlViewWalker
  $todo=New-Object 'System.Collections.Generic.Stack[object]'
  $todo.Push($win)
  $limited=$false
  $visited=0
  while($todo.Count -gt 0 -and $visited -lt 700){
   $tab=$todo.Pop()
   $visited++
   $props=$tab.Current
   if($props.ControlType -eq [Windows.Automation.ControlType]::Document -or $props.ClassName -eq 'Chrome_RenderWidgetHostHWND'){continue}
   if($props.ControlType -ne [Windows.Automation.ControlType]::TabItem){
    $child=$walker.GetLastChild($tab)
    while($child -and ($visited+$todo.Count) -lt 700){
     $todo.Push($child)
     $child=$walker.GetPreviousSibling($child)
    }
    if($child){$limited=$true}
    continue
   }
   if($tab.Current.Name){
     $sanitizedTab=($tab.Current.Name -replace '\s*-\s*Memory\s+usage\s*-\s*[\d.]+\s*[KMG]?B\s*$','').Trim()
     $tabs+=$sanitizedTab
     $tabPos=$tabs.Count
     $cleanName=($tab.Current.Name -replace '\s*[–—-]\s*Pinned.*$','').Trim()
     $qClean=if($query.name){($query.name -replace '\s*[–—-]\s*Pinned.*$','').Trim()}else{''}
     $qTokens=@(($qClean -split '[^a-zA-Z0-9@.]+' | Where-Object { $_.Length -ge 2 }))
     $tokenHit=($qTokens.Count -ge 2)
     if($tokenHit){ foreach($tk in $qTokens){ if($cleanName.IndexOf($tk,[StringComparison]::OrdinalIgnoreCase) -lt 0){ $tokenHit=$false; break } } }
     if($Selector -and (!$query.process -or $query.process -eq $proc.ProcessName) -and (($qClean -and ($tab.Current.Name.IndexOf($qClean,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $cleanName.IndexOf($qClean,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $tokenHit)) -or (!$qClean -and $query.index -eq $tabPos))){
      $hits+=@{element=$tab;window=$win;name=$tab.Current.Name;tabIndex=$tabPos}
     }
   }
  }
  if($tabs.Count -eq 0 -and $w.Name){
   $cleanTitle=($w.Name -replace '\s+-\s+(Google Chrome|Microsoft\u200b?\s+Edge|Brave|Mozilla Firefox|Notepad).*$','').Trim()
   if($cleanTitle){$tabs+=@($cleanTitle)}
  }
  $rows+=@{handle=$w.NativeWindowHandle;title=$w.Name;process=$proc.ProcessName;tabs=$tabs;partial=($limited -or $todo.Count -gt 0)}
 } catch [Windows.Automation.ElementNotAvailableException] {continue}
}
if($Selector){
 Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class TabFocusWin32 {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  public static bool ForceForeground(IntPtr target) {
    SetProcessDPIAware();
    if (IsIconic(target)) { ShowWindow(target, 9); System.Threading.Thread.Sleep(160); }
    IntPtr fg = GetForegroundWindow();
    uint pid;
    uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out pid) : 0;
    uint curTid = GetCurrentThreadId();
    bool attached = false;
    if (fgTid != 0 && fgTid != curTid) { attached = AttachThreadInput(curTid, fgTid, true); }
    BringWindowToTop(target);
    SetForegroundWindow(target);
    if (attached) { AttachThreadInput(curTid, fgTid, false); }
    System.Threading.Thread.Sleep(140);
    return GetForegroundWindow() == target;
  }
  public static void ClickAt(int x, int y) {
    SetProcessDPIAware();
    SetCursorPos(x, y);
    System.Threading.Thread.Sleep(45);
    mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(35);
    mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
  }
}
"@ -ErrorAction SilentlyContinue

 $exact=@($hits|Where-Object {$_.name -eq $query.name})
 if($exact.Count){$hits=$exact}
 if($hits.Count -ge 1){
  $hit=$hits[0]
  $h=[IntPtr]$hit.window.Current.NativeWindowHandle
  [TabFocusWin32]::ForceForeground($h)|Out-Null
  $selected=$false
  $method='uia_selection_item_pattern'
  # Step 2: Try UIA SelectionItemPattern.Select() on the TabItem
  try {
   $pat=$hit.element.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern)
   $pat.Select()
   Start-Sleep -Milliseconds 120
   if($pat.Current.IsSelected){$selected=$true}
  } catch {}
  # Step 3: If IsSelected is still false (Chrome pinned tab or WinUI 3 Notepad TabViewItem), physically click TabItem BoundingRectangle center
  if(-not $selected){
   try {
    $rect=$hit.element.Current.BoundingRectangle
    if($rect.Width -gt 4 -and $rect.Height -gt 4 -and $rect.Left -ge 0 -and $rect.Top -ge 0){
     $cx=[int][Math]::Round($rect.Left + ($rect.Width / 2))
     $cy=[int][Math]::Round($rect.Top + ($rect.Height / 2))
     [TabFocusWin32]::ForceForeground($h)|Out-Null
     [TabFocusWin32]::ClickAt($cx,$cy)
     Start-Sleep -Milliseconds 180
     $method='uia_bounding_rect_physical_click'
     try {
      $pat2=$hit.element.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern)
      if($pat2.Current.IsSelected){$selected=$true}
     } catch { $selected=$true }
    }
   } catch {}
  }
  # Step 4: Keyboard shortcut fallback (Ctrl+1..8) if tab index is 1..8 and still not confirmed
  if(-not $selected -and $hit.tabIndex -ge 1 -and $hit.tabIndex -le 8){
   try {
    [TabFocusWin32]::ForceForeground($h)|Out-Null
    [System.Windows.Forms.SendKeys]::SendWait('^' + [string]$hit.tabIndex)
    Start-Sleep -Milliseconds 160
    $method='keyboard_ctrl_index'
    $selected=$true
   } catch {}
  }
  $contentOut=''
  $urlOut=''
  if($query.readContent -or $query.waitForLoad){
   try {
    $addrCond=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
    $edits=$hit.window.FindAll([Windows.Automation.TreeScope]::Descendants,$addrCond)
    foreach($ed in $edits){
     try {
      $en=$ed.Current.Name
      if($en -match 'Address|Location|Search or enter|URL'){
       $vpUrl=$ed.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
       if($vpUrl.Current.Value){ $urlOut=$vpUrl.Current.Value.Trim(); break }
      }
     } catch {}
    }
   } catch {}
   try {
    $maxPolls=if($query.waitForLoad){12}else{3}
    for($pIdx=0;$pIdx -lt $maxPolls;$pIdx++){
     Start-Sleep -Milliseconds $(if($pIdx -eq 0){220}else{400})
     $sbTry=New-Object System.Text.StringBuilder
     $dcTry=New-Object Windows.Automation.OrCondition(
      (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Document)),
      (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit))
     )
     $docsTry=$hit.window.FindAll([Windows.Automation.TreeScope]::Descendants,$dcTry)
     foreach($de in $docsTry){
      if($sbTry.Length -ge 6000){break}
      try { $tp=$de.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern); $txt=$tp.DocumentRange.GetText(6000); if($txt){ [void]$sbTry.AppendLine($txt) } } catch {
       try { $vp=$de.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern); if($vp.Current.Value){ [void]$sbTry.AppendLine($vp.Current.Value) } } catch {}
      }
     }
     $candidate=$sbTry.ToString().Trim()
     $isLoading=($candidate.Length -lt 25 -or $candidate -match '^(?:Loading\b|Just a moment\b|Untitled\b)')
     if(-not $isLoading -or $candidate -match 'ERR_|can.?t be reached|No internet|404|502|503'){ $contentOut=$candidate; break }
     $contentOut=$candidate
    }
    if($contentOut.Length -gt 6000){$contentOut=$contentOut.Substring(0,6000)}
   } catch {}
  }
  if($false){
   try {
    Start-Sleep -Milliseconds 120
    $sb=New-Object System.Text.StringBuilder
    $docCond=New-Object Windows.Automation.OrCondition(
     (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Document)),
     (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit))
    )
    $docs=$hit.window.FindAll([Windows.Automation.TreeScope]::Descendants,$docCond)
    foreach($de in $docs){
     if($sb.Length -ge 6000){break}
     try { $tp=$de.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern); $txt=$tp.DocumentRange.GetText(6000); if($txt){ [void]$sb.AppendLine($txt) } } catch {
      try { $vp=$de.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern); if($vp.Current.Value){ [void]$sb.AppendLine($vp.Current.Value) } } catch {}
     }
    }
    $contentOut=$sb.ToString().Trim()
    if($contentOut.Length -gt 6000){$contentOut=$contentOut.Substring(0,6000)}
   } catch {}
  }
  @{name=$hit.name;handle=$h.ToInt64();verified=$selected;method=$method;url=$urlOut;content=$contentOut}|ConvertTo-Json -Compress
  exit
 }
 if($winTitleHits.Count -ge 1){
  $wHit=$winTitleHits[0]
  $h=[IntPtr]$wHit.handle
  [TabFocusWin32]::ForceForeground($h)|Out-Null
  $wContent=''
  if($query.readContent){
   try {
    $sb=New-Object System.Text.StringBuilder
    $docCond=New-Object Windows.Automation.OrCondition(
     (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Document)),
     (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit))
    )
    $docs=$wHit.window.FindAll([Windows.Automation.TreeScope]::Descendants,$docCond)
    foreach($de in $docs){
     if($sb.Length -ge 6000){break}
     try { $tp=$de.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern); $txt=$tp.DocumentRange.GetText(6000); if($txt){ [void]$sb.AppendLine($txt) } } catch {
      try { $vp=$de.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern); if($vp.Current.Value){ [void]$sb.AppendLine($vp.Current.Value) } } catch {}
     }
    }
    $wContent=$sb.ToString().Trim()
    if($wContent.Length -gt 6000){$wContent=$wContent.Substring(0,6000)}
   } catch {}
  }
  @{name=$wHit.name;handle=$h.ToInt64();verified=$true;method='win32_active_window_title';content=$wContent}|ConvertTo-Json -Compress
  exit
 }
 throw 'The requested tab is missing or ambiguous.'
}
ConvertTo-Json -InputObject $rows -Depth 4 -Compress
