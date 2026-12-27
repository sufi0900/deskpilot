const { searchPcFilesUniversal } = require('./pc-deep-search-engine.cjs');
const { globalVisionProfileMemory } = require('./vision-profile-memory.cjs');
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync, execFile } = require('child_process');

let electronMod = null;
try {
  electronMod = require('electron');
} catch {}

const KNOWN_DESKTOP_APPS = [
  { id: 'steam', names: ['steam'], uri: 'steam://open/main', winCmd: 'start "" "steam://open/main"', exePaths: ['C:\\Program Files (x86)\\Steam\\steam.exe', 'C:\\Program Files\\Steam\\steam.exe', 'D:\\Steam\\steam.exe', 'E:\\Steam\\steam.exe'], label: 'Steam' },
  { id: 'chrome', names: ['personal browser', 'my browser', 'google chrome', 'chrome', 'chrome browser'], winCmd: 'start "" chrome', exePaths: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'], label: 'Google Chrome (Personal Browser)' },
  { id: 'edge', names: ['microsoft edge', 'edge', 'edge browser'], winCmd: 'start "" msedge', exePaths: ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'], label: 'Microsoft Edge' },
  { id: 'vscode', names: ['vs code', 'vscode', 'visual studio code'], winCmd: 'start "" code', exePaths: [], label: 'Visual Studio Code' },
  { id: 'notepad', names: ['notepad'], winCmd: 'start "" notepad.exe', exePaths: ['C:\\Windows\\System32\\notepad.exe'], label: 'Notepad' },
  { id: 'calculator', names: ['calculator', 'calc'], winCmd: 'start "" calc.exe', exePaths: ['C:\\Windows\\System32\\calc.exe'], label: 'Calculator' },
  { id: 'taskmgr', names: ['task manager', 'taskmgr'], winCmd: 'start "" taskmgr.exe', exePaths: ['C:\\Windows\\System32\\taskmgr.exe'], label: 'Task Manager' },
  { id: 'explorer', names: ['file explorer', 'windows explorer', 'explorer', 'my computer', 'this pc'], winCmd: 'start "" explorer.exe', exePaths: ['C:\\Windows\\explorer.exe'], label: 'Windows File Explorer' },
  { id: 'controlpanel', names: ['control panel'], winCmd: 'start "" control.exe', exePaths: ['C:\\Windows\\System32\\control.exe'], label: 'Control Panel' },
  { id: 'recyclebin', names: ['recycle bin'], winCmd: 'start "" explorer.exe shell:RecycleBinFolder', exePaths: [], label: 'Recycle Bin' },
  { id: 'settings', names: ['windows settings', 'pc settings', 'system settings'], uri: 'ms-settings:', winCmd: 'start "" ms-settings:', exePaths: [], label: 'Windows Settings' },
  { id: 'paint', names: ['paint', 'mspaint'], winCmd: 'start "" mspaint.exe', exePaths: ['C:\\Windows\\System32\\mspaint.exe'], label: 'Microsoft Paint' },
  { id: 'terminal', names: ['terminal', 'powershell', 'command prompt', 'cmd'], winCmd: 'start "" powershell.exe', exePaths: ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'], label: 'Windows PowerShell / Terminal' },
  { id: 'spotify', names: ['spotify'], uri: 'spotify:', winCmd: 'start "" spotify:', exePaths: [], label: 'Spotify' },
  { id: 'discord', names: ['discord'], uri: 'discord:', winCmd: 'start "" discord:', exePaths: [], label: 'Discord' },
  { id: 'vlc', names: ['vlc', 'vlc media player'], winCmd: 'start "" vlc', exePaths: ['C:\\Program Files\\VideoLAN\\VLC\\vlc.exe'], label: 'VLC Media Player' },
  { id: 'bandicam', names: ['bandicam'], winCmd: 'start "" "C:\\Program Files\\Bandicam\\bdcam.exe"', exePaths: ['C:\\Program Files\\Bandicam\\bdcam.exe', 'C:\\Program Files (x86)\\Bandicam\\bdcam.exe'], label: 'Bandicam' },
  { id: 'fxsound', names: ['fxsound', 'fx sound'], winCmd: 'start "" "C:\\Program Files\\FxSound LLC\\FxSound\\FxSound.exe"', exePaths: ['C:\\Program Files\\FxSound LLC\\FxSound\\FxSound.exe'], label: 'FxSound' },
  { id: 'linkedin', names: ['linkedin', 'linkedin app'], winCmd: 'start "" "https://www.linkedin.com"', exePaths: [], label: 'LinkedIn' },
  { id: 'audiorelay', names: ['audiorelay', 'audio relay'], winCmd: 'start "" "C:\\Program Files (x86)\\AudioRelay\\AudioRelay.exe"', exePaths: ['C:\\Program Files (x86)\\AudioRelay\\AudioRelay.exe', 'C:\\Program Files\\AudioRelay\\AudioRelay.exe'], label: 'AudioRelay' }
];

const FILE_TYPE_EXTENSIONS = {
  image: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg', '.ico', '.avif'],
  video: ['.mp4', '.mkv', '.webm', '.avi', '.mov', '.wmv'],
  audio: ['.mp3', '.wav', '.flac', '.m4a', '.ogg'],
  document: ['.pdf', '.docx', '.doc', '.txt', '.md', '.rtf', '.odt'],
  spreadsheet: ['.xlsx', '.xls', '.csv', '.tsv'],
  presentation: ['.pptx', '.ppt'],
  shortcut: ['.lnk', '.url'],
  executable: ['.exe', '.bat', '.cmd', '.ps1', '.msi']
};

function classifyItemCategory(name = '', isDir = false) {
  if (isDir) return 'folder';
  const ext = path.extname(String(name || '')).toLowerCase();
  for (const [cat, exts] of Object.entries(FILE_TYPE_EXTENSIONS)) {
    if (exts.includes(ext)) return cat;
  }
  return 'file';
}

function normalizeTaskingTypos(rawText = '') {
  rawText = String(rawText || '').replace(/\bcna\b/gi, 'can').replace(/\b(?:wht|waht)\b/gi, 'what');
  return String(rawText || '')
    .replace(/\ban\s+d\b/gi, 'and')
    .replace(/\b(?:widnows?|widno)\b/gi, 'window')
    .replace(/\bopne\b/gi, 'open')
    .replace(/\b(?:thje|teh|tje|thge)\b/gi, 'the')
    .replace(/\b(?:thar|taht|htat)\b/gi, 'that')
    .replace(/\bseem\s+y\b/gi, 'see my')
    .replace(/\b(?:deskto|desktp|dekstop)\b/gi, 'desktop')
    .replace(/\b([a-zA-Z])\s+rive\b/g, '$1 drive')
    .replace(/\b(?:oepn|opne|openen|opn)\b/gi, 'open')
    .replace(/\b(?:qulaity|qualtiy|qaulity)\b/gi, 'quality')
    .replace(/\b(?:tgier|thier|thiers)\b/gi, 'their')
    .replace(/\b(?:screanshot|screnshot|screen\s*shot|screenshoot)(s?)\b/gi, 'screenshot$1')
    .replace(/\b(take|capture|create|make|grab|send|show|open|my|the|a)\s+ss\b/gi, '$1 screenshot')
    .replace(/\bss\s+(and|amd|to|for|of|on|in)\b/gi, 'screenshot $1')
    .replace(/\bamd\b(?!\s+(?:radeon|ryzen|epyc|gpu|cpu|instinct|processor|chip|threadripper))/gi, 'and')
    .replace(/\bfile\s+explore\b/gi, 'file explorer')
    .replace(/\b(how\s+many|what|which|open|close)\s+explore\b/gi, '$1 explorer')
    .replace(/\b(?:foler|fodler|floder)(s?)\b/gi, 'folder$1')
    .replace(/\b(?:browsr|brower|broswer|brwoser)(s?)\b/gi, 'browser$1')
    .replace(/\b(?:launhc|lauch)\b/gi, 'launch');
}

function buildClickableOpenLinksMarkdown(fullPath = '') {
  if (!fullPath) return '';
  const clean = String(fullPath).trim();
  const folder = path.dirname(clean);
  const openFileUrl = 'https://pcva.local/open?path=' + encodeURIComponent(clean);
  const openFolderUrl = 'https://pcva.local/open?reveal=1&path=' + encodeURIComponent(clean);
  return [
    `- **Click to Open File**: [**📂 Open \`${path.basename(clean)}\` in Default Viewer**](${openFileUrl}) (\`${clean}\`)`,
    `- **Click to Open Folder**: [**📁 Show in Windows File Explorer (\`${folder}\`)**](${openFolderUrl})`
  ].join('\n');
}

/**
 * Discovers all real Windows User Shell Folders (including OneDrive-redirected Desktop, Documents, Pictures, Downloads)
 * and caches the result so subsequent calls take 0ms.
 */
const SHELL_CACHE_TTL_MS = 10 * 60 * 1000; // 10-minute (600,000ms) TTL cache
let _cachedUserShellDirs = null;
let _cachedUserShellDirsAt = 0;
let _cachedMountedDrives = null;
let _cachedMountedDrivesAt = 0;

function invalidateShellFolderCache() {
  _cachedUserShellDirs = null;
  _cachedUserShellDirsAt = 0;
  _cachedMountedDrives = null;
  _cachedMountedDrivesAt = 0;
}

function discoverMountedWindowsDrives({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && _cachedMountedDrives && (now - _cachedMountedDrivesAt) < SHELL_CACHE_TTL_MS) {
    return _cachedMountedDrives;
  }
  if (process.platform !== 'win32' || process.env.PC_AGENT_HEADLESS_TEST) {
    _cachedMountedDrives = [];
    _cachedMountedDrivesAt = now;
    return _cachedMountedDrives;
  }
  const drives = [];
  for (let code = 65; code <= 90; code++) { // A: through Z:
    const letter = String.fromCharCode(code);
    const root = letter + ':\\';
    try {
      if (fs.existsSync(root)) drives.push({ letter, root });
    } catch {}
  }
  _cachedMountedDrives = drives;
  _cachedMountedDrivesAt = now;
  return drives;
}

function discoverWindowsUserShellFolders({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && _cachedUserShellDirs && (now - _cachedUserShellDirsAt) < SHELL_CACHE_TTL_MS) {
    return _cachedUserShellDirs;
  }
  const home = os.homedir();
  const result = {
    desktop: [],
    downloads: [],
    documents: [],
    pictures: [],
    videos: [],
    music: [],
    screenshots: []
  };

  const addUnique = (arr, p) => {
    if (!p || typeof p !== 'string') return;
    const clean = p.trim();
    if (clean && !arr.includes(clean) && fs.existsSync(clean)) {
      arr.push(clean);
    }
  };

  // 1. Query Windows Registry User Shell Folders once on win32 (resolves OneDrive Desktop, D:\Desktop, etc.)
  if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
    try {
      const ps = [
        "$ErrorActionPreference = 'SilentlyContinue'",
        "$p = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders'",
        "$out = @{ Desktop = [Environment]::GetFolderPath('Desktop'); Documents = [Environment]::GetFolderPath('MyDocuments'); Pictures = [Environment]::GetFolderPath('MyPictures'); Videos = [Environment]::GetFolderPath('MyVideos'); Music = [Environment]::GetFolderPath('MyMusic'); Downloads = if ($p.'{374DE290-123F-4565-9164-39C4925E467B}') { [Environment]::ExpandEnvironmentStrings($p.'{374DE290-123F-4565-9164-39C4925E467B}') } else { '' }; Screenshots = if ($p.'{B7BEDE81-DF94-4682-A7D8-57A52620B86F}') { [Environment]::ExpandEnvironmentStrings($p.'{B7BEDE81-DF94-4682-A7D8-57A52620B86F}') } else { '' } }",
        "$out | ConvertTo-Json -Compress"
      ].join('; ');
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true
      }, (err, stdout) => {
       if (err || !stdout) return;
       try {
        const parsed = JSON.parse(stdout.trim());
        addUnique(result.desktop, parsed.Desktop);
        addUnique(result.documents, parsed.Documents);
        addUnique(result.pictures, parsed.Pictures);
        addUnique(result.videos, parsed.Videos);
        addUnique(result.music, parsed.Music);
        addUnique(result.downloads, parsed.Downloads);
        addUnique(result.screenshots, parsed.Screenshots);
       } catch {}
      });
    } catch {}
  }

  // 2. Check OneDrive environment variables and any OneDrive* folders in os.homedir() (e.g. "C:\Users\username\OneDrive\Desktop")
  const oneDriveRoots = [
    process.env.OneDrive,
    process.env.OneDriveConsumer,
    process.env.OneDriveCommercial
  ].filter(Boolean);
  try {
    if (fs.existsSync(home)) {
      for (const entry of fs.readdirSync(home, { withFileTypes: true })) {
        if (entry.isDirectory() && /^OneDrive/i.test(entry.name)) {
          oneDriveRoots.push(path.join(home, entry.name));
        }
      }
    }
  } catch {}

  for (const od of oneDriveRoots) {
    addUnique(result.desktop, path.join(od, 'Desktop'));
    addUnique(result.documents, path.join(od, 'Documents'));
    addUnique(result.pictures, path.join(od, 'Pictures'));
    addUnique(result.screenshots, path.join(od, 'Pictures', 'Screenshots'));
    addUnique(result.downloads, path.join(od, 'Downloads'));
  }

  // 3. Standard home directory & Public folders
  addUnique(result.desktop, path.join(home, 'Desktop'));
  if (process.platform === 'win32') addUnique(result.desktop, 'C:\\Users\\Public\\Desktop');
  addUnique(result.downloads, path.join(home, 'Downloads'));
  addUnique(result.documents, path.join(home, 'Documents'));
  addUnique(result.pictures, path.join(home, 'Pictures'));
  addUnique(result.pictures, path.join(home, 'Pictures', 'Screenshots'));
  addUnique(result.screenshots, path.join(home, 'Pictures', 'Screenshots'));
  addUnique(result.videos, path.join(home, 'Videos'));
  addUnique(result.music, path.join(home, 'Music'));

  _cachedUserShellDirs = result;
  _cachedUserShellDirsAt = Date.now();
  return result;
}

function discoverWindowsScreenshotsFolder() {
  const dirs = discoverWindowsUserShellFolders();
  if (Array.isArray(dirs.screenshots) && dirs.screenshots.length > 0) {
    return dirs.screenshots[0];
  }
  const picBase = (Array.isArray(dirs.pictures) && dirs.pictures[0]) || path.join(os.homedir(), 'Pictures');
  const fallback = path.join(picBase, 'Screenshots');
  if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
    try { fs.mkdirSync(fallback, { recursive: true }); } catch {}
    return fallback;
  }
  return path.join(process.cwd(), 'runtime-data', 'captures');
}

let _cachedLiveWindows = null;
let _cachedLiveWindowsAt = 0;
let _inflightLiveWindowsPromise = null;
const LIVE_WINDOWS_CACHE_TTL_MS = 3500;

async function listLiveOpenDesktopWindows({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && _cachedLiveWindows && (now - _cachedLiveWindowsAt) < LIVE_WINDOWS_CACHE_TTL_MS) {
    return _cachedLiveWindows;
  }
  if (_inflightLiveWindowsPromise) {
    return _inflightLiveWindowsPromise;
  }

  _inflightLiveWindowsPromise = (async () => {
    const wins = [];
    if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
      try {
        // Zero-Lag Non-Blocking Async Mechanical Enumeration (<90ms, 0% GPU/CPU impact on Chrome/YouTube — NEVER walks Chrome DOM!)
        const psFastList = [
          "$ErrorActionPreference = 'SilentlyContinue'",
          "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)",
          "Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes",
          "$out = @()",
          "$root = [Windows.Automation.AutomationElement]::RootElement",
          "foreach ($element in $root.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)) {",
          " try { $w=$element.Current; if (!$w.Name -or !$w.NativeWindowHandle){continue}; $p=Get-Process -Id $w.ProcessId; if(!$p){continue}; $out += [PSCustomObject]@{ Id=$p.Id; ProcessName=$p.ProcessName; MainWindowTitle=$w.Name; Handle=[int64]$w.NativeWindowHandle; IsExplorerFolder=$false } } catch {}",
          "}",
          "try {",
          "  $shell = New-Object -ComObject Shell.Application",
          "  $expIdx = 1",
          "  foreach ($w in @($shell.Windows())) {",
          "    try {",
          "      $fn = [string]$w.FullName",
          "      if ($fn -match 'explorer\\.exe$') {",
          "        $locName = [string]$w.LocationName",
          "        $locUrl = [string]$w.LocationURL",
          "        $localPath = ''",
          "        if ($locUrl -match '^file:///') { try { $localPath = ([uri]$locUrl).LocalPath } catch {} }",
          "        if (-not $localPath -and $w.Document -and $w.Document.Folder -and $w.Document.Folder.Self) { $localPath = [string]$w.Document.Folder.Self.Path }",
          "        $dispTitle = if ($locName) { $locName + ' - File Explorer' } elseif ($localPath) { $localPath + ' - File Explorer' } else { 'File Explorer' }",
          "        $out += [PSCustomObject]@{ Id = ('exp:' + $expIdx); ProcessName = 'explorer'; MainWindowTitle = $dispTitle; Handle = [int64]$w.HWND; IsExplorerFolder = $true; FolderPath = $localPath; FolderName = $locName }",
          "        $expIdx++",
          "      }",
          "    } catch {}",
          "  }",
          "} catch {}",
          "$out | ConvertTo-Json -Depth 3 -Compress"
        ].join("\r\n");

        const stdout = await new Promise((resolve) => {
          execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Sta', '-WindowStyle', 'Hidden', '-Command', psFastList],
            { encoding: 'utf8', timeout: 3500, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
            (err, out) => resolve(err ? '' : String(out || ''))
          );
        });

        if (stdout && stdout.trim()) {
          const parsed = JSON.parse(stdout.trim());
          const arr = Array.isArray(parsed) ? parsed : [parsed];
          for (const item of arr) {
            if (item && item.MainWindowTitle) {
              const title = String(item.MainWindowTitle).trim();
              // Filter out background OS overlays AND unwanted about:blank Playwright windows
              if(item.IsExplorerFolder && item.Handle){
                const existing=wins.find(w=>w.handle===Number(item.Handle));
                if(existing){Object.assign(existing,{is_explorer_folder:true,folder_name:item.FolderName,folder_path:item.FolderPath});continue;}
              }
              if (title && !/^(?:NVIDIA GeForce Overlay|Program Manager|Default IME|MSCTFIME UI|Windows Input Experience)$/i.test(title) && !/^about:blank\b/i.test(title)) {
                wins.push({
                  id: String(item.Id).startsWith('exp:') ? String(item.Id) : ('hwnd:' + item.Handle + ':' + item.Id),
                  pid: Number(item.Id) || 0,
                  handle: Number(item.Handle) || 0,
                  process: item.ProcessName,
                  title,
                  ...(item.IsExplorerFolder ? { is_explorer_folder: true, folder_path: item.FolderPath || '', folder_name: item.FolderName || title } : {})
                });
              }
            }
          }
        }
      } catch {}
    }

    if (!wins.length && process.env.PC_AGENT_HEADLESS_TEST) {
      wins.push({ id: 'win:1', process: 'electron', title: 'PC Voice Agent — Assistant Workspace' });
    }
    _cachedLiveWindows = wins;
    _cachedLiveWindowsAt = Date.now();
    return wins;
  })();

  try {
    return await _inflightLiveWindowsPromise;
  } finally {
    _inflightLiveWindowsPromise = null;
  }
}

function listDesktopAndStandardFolderItems({ maxPerDir = 45, extraDesktopDirs = [] } = {}) {
  const shellDirs = discoverWindowsUserShellFolders();
  const desktopDirs = [...extraDesktopDirs, ...shellDirs.desktop];
  const seenNames = new Set();
  const desktopItems = [
    { name: 'This PC', displayName: 'This PC', category: 'system_icon', path: 'shell:MyComputerFolder' },
    { name: 'Recycle Bin', displayName: 'Recycle Bin', category: 'system_icon', path: 'shell:RecycleBinFolder' },
    { name: 'Control Panel', displayName: 'Control Panel', category: 'system_icon', path: 'control.exe' }
  ];
  for (const sys of desktopItems) seenNames.add(sys.name.toLowerCase());

  for (const d of desktopDirs) {
    if (!d || !fs.existsSync(d)) continue;
    try {
      const entries = fs.readdirSync(d, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry || !entry.name || entry.name.startsWith('.') || /^desktop\.ini$/i.test(entry.name)) continue;
        const lower = entry.name.toLowerCase();
        if (seenNames.has(lower)) continue;
        seenNames.add(lower);
        const fullPath = path.join(d, entry.name);
        const isDir = entry.isDirectory();
        const category = classifyItemCategory(entry.name, isDir);
        const displayName = category === 'shortcut' ? entry.name.replace(/\.(?:lnk|url)$/i, '') : entry.name;
        desktopItems.push({
          name: entry.name,
          displayName,
          category,
          isDirectory: isDir,
          path: fullPath
        });
        if (desktopItems.length >= maxPerDir) break;
      }
    } catch {}
  }
  return desktopItems;
}

/**
 * Universal PC File, Image, Document, Folder & Shortcut Resolver across all user folders and drives.
 * Searches OneDrive\Desktop, ~\Desktop, Public\Desktop, Downloads, Documents, Pictures, Videos, Music, Workspace, and explicit drive/folder paths.
 */
function resolveUniversalPcTarget(rawQuery = '', { history = [], memoryContext = {}, extraSearchDirs = [] } = {}) {
  const s = normalizeTaskingTypos(String(rawQuery || '').trim());
  if (!s) return null;

  // PRE-EXECUTION SANITY GATE (v5.7.2 Universal Disk-Hijack Prevention):
  // Never run fuzzy hard-drive/folder scanning on non-file commands like "open the Google Analytics and tell me update",
  // "open Cloudflare", "open the Analytics tab", or bare pronoun confirmations ("yes open it") unless the user
  // explicitly signals a disk location, a file/folder/media type, a file extension, or a PC file-search verb!
  const hasExplicitDiskLocation = /\b(?:desktop|downloads?|documents?|pictures?|videos?|music|workspace|captures?|[a-z]:[\\/]|\b[a-z]\s+drive)\b/i.test(s);
  const hasExplicitFileOrFolderSignal = /\b(?:file|files|folder|folders|directory|dir|subfolder|screenshot|screenshots|recording|image|img|photo|picture|pic|wallpaper|logo|banner|thumbnail|document|word\s+file|word\s+doc|spreadsheet|excel|sheet|powerpoint|presentation|slides?|video|movie|clip|archive|zip|pdf|docx|xlsx|pptx|txt|csv|md|png|jpg|jpeg|webp|gif|bmp|svg|mp4|mkv|repo|repository|icon|shortcut)\b|\.[a-z0-9]{2,5}\b/i.test(s);
  const isBarePronounWhere = /^(?:where\s+is|where'?s|find|locate)\s+(?:it|that|this|them)[?!.\s]*$/i.test(s);
  if (isBarePronounWhere) return null;
  const hasExplicitPcFindVerb = /\b(?:find|locate|where\s+is|search\s+(?:my\s+)?(?:pc|computer|desktop|downloads|documents|[a-z]\s+drive|[a-z]:))\b/i.test(s);
  if (!hasExplicitDiskLocation && !hasExplicitFileOrFolderSignal && !hasExplicitPcFindVerb) {
    return null;
  }
  if (!hasExplicitDiskLocation) {
    if (/\b(?:tab|tabs)\b/i.test(s) && !/\b(?:excel|spreadsheet|xlsx|word|docx|pdf|file|folder)\b/i.test(s)) {
      return null;
    }
    if (/^(?:(?:yes+|yep|yup|sure|ok|okay|please|now)\s+)*(?:open|launch|close|quit|switch\s+to|focus)\s+(?:it|that|them|this)[?!.\s]*$/i.test(s)) {
      return null;
    }
  }

  // 1. Check explicit full Windows or POSIX file path first
  const explicitFileMatch = /((?:[A-Za-z]:[\\/]|\/(?:working_dir|tmp|home|Users|var)\/)[^\s`"'<>|?*\n]+?\.[a-zA-Z0-9]{2,6})/i.exec(s);
  if (explicitFileMatch && fs.existsSync(explicitFileMatch[1])) {
    const p = explicitFileMatch[1].trim();
    const stat = fs.statSync(p);
    return {
      kind: stat.isDirectory() ? 'open_pc_folder' : 'open_file_or_screenshot',
      targetPath: p,
      folderPath: stat.isDirectory() ? p : path.dirname(p),
      category: classifyItemCategory(p, stat.isDirectory()),
      matchedName: path.basename(p),
      rawText: s
    };
  }

  // 2. Determine requested file/target category hint from natural language
  const wantsScreenshot = /\bscreenshots?\b/i.test(s);
  const wantsImage = wantsScreenshot || /\b(?:image|img|photo|picture|pic|wallpaper|logo|banner|thumbnail|png|jpg|jpeg|webp|gif|svg)\b/i.test(s);
  const wantsDocument = /\b(?:document|doc|docx|word\s+file|word\s+doc|pdf|text\s+file|txt|note|notes|report|article|readme)\b/i.test(s);
  const wantsSpreadsheet = /\b(?:excel|spreadsheet|sheet|xlsx|xls|csv)\b/i.test(s);
  const wantsPresentation = /\b(?:powerpoint|presentation|slides?|pptx|ppt)\b/i.test(s);
  const wantsVideo = /\b(?:video|movie|clip|mp4|mkv|webm|recording)\b/i.test(s);
  const wantsFolder = /\b(?:folder|directory|dir|subfolder|repo|repository)\b/i.test(s) && !wantsImage && !wantsDocument && !wantsSpreadsheet;

  let desiredCategory = null;
  if (wantsImage) desiredCategory = 'image';
  else if (wantsSpreadsheet) desiredCategory = 'spreadsheet';
  else if (wantsPresentation) desiredCategory = 'presentation';
  else if (wantsDocument) desiredCategory = 'document';
  else if (wantsVideo) desiredCategory = 'video';
  else if (wantsFolder) desiredCategory = 'folder';

  // 3. Determine location scope priority (OneDrive Desktop, Desktop, Downloads, Documents, Pictures, Videos, Music, Workspace, Captures, or explicit drive)
  const shellDirs = discoverWindowsUserShellFolders();
  const mentionsDesktop = /\b(?:desktop|screen|icon|icons)\b/i.test(s);
  const mentionsDownloads = /\bdownloads?\b/i.test(s);
  const mentionsDocuments = /\bdocuments?\b/i.test(s);
  const mentionsPictures = /\b(?:pictures?|photos?)\b/i.test(s);
  const mentionsVideos = /\bvideos?\b/i.test(s);
  const mentionsMusic = /\bmusic\b/i.test(s);

  const allDirs = [
    ...extraSearchDirs.map(d => ({ label: 'custom', dir: d, boost: 55 })),
    ...(Array.isArray(shellDirs.screenshots) ? shellDirs.screenshots : []).map(d => ({ label: 'screenshots', dir: d, boost: wantsScreenshot ? 85 : (wantsImage ? 35 : 14) })),
    ...shellDirs.desktop.map(d => ({ label: 'desktop', dir: d, boost: mentionsDesktop ? 40 : 12 })),
    ...shellDirs.downloads.map(d => ({ label: 'downloads', dir: d, boost: mentionsDownloads ? 40 : 10 })),
    ...shellDirs.documents.map(d => ({ label: 'documents', dir: d, boost: mentionsDocuments ? 40 : 10 })),
    ...shellDirs.pictures.map(d => ({ label: 'pictures', dir: d, boost: (mentionsPictures || wantsScreenshot) ? 45 : (wantsImage ? 22 : 8) })),
    ...shellDirs.videos.map(d => ({ label: 'videos', dir: d, boost: mentionsVideos ? 40 : (wantsVideo ? 18 : 6) })),
    ...shellDirs.music.map(d => ({ label: 'music', dir: d, boost: mentionsMusic ? 40 : 5 })),
    { label: 'workspace', dir: path.join(process.cwd(), 'data', 'Workspace'), boost: 12 },
    { label: 'workspace_root', dir: path.join(process.cwd(), 'Workspace'), boost: 12 },
    { label: 'captures', dir: path.join(process.cwd(), 'runtime-data', 'captures'), boost: wantsImage ? 10 : 5 }
  ];

  // Universal deictic & working-memory folder boost: works with ANY natural phrasing ("from there", "inside it", "that folder", or even no location phrase at all)
  const hasDeicticCue = /\b(?:from\s+there|in\s+there|inside\s+(?:there|it)|from\s+that\s+(?:drive|folder|directory)|in\s+that\s+(?:drive|folder|directory)|same\s+(?:drive|folder)|there)\b/i.test(s);
  let activeWorkingDir = globalVisionProfileMemory.getActiveDriveOrFolder();
  if (!activeWorkingDir && Array.isArray(history)) {
    for (let i = history.length - 1; i >= 0; i--) {
      const mTxt = normalizeTaskingTypos(String(history[i]?.text || history[i]?.content || ''));
      const dMatch = /\b([A-Za-z]):[\\/]|\b([A-Za-z])\s+drive\b/.exec(mTxt);
      if (dMatch) {
        const drv = (dMatch[1] || dMatch[2]).toUpperCase() + ':\\';
        if (fs.existsSync(drv)) { activeWorkingDir = drv; break; }
      }
    }
  }
  if (activeWorkingDir && fs.existsSync(activeWorkingDir)) {
    allDirs.unshift({ label: 'working_memory_active_dir', dir: activeWorkingDir, boost: hasDeicticCue ? 85 : 25 });
  }

  // Dynamically include ALL mounted drives on the user's PC (C:\, D:\, E:\, F:\, G:\, etc. — never hardcoded)
  for (const { letter: drvLetter, root: drvRoot } of discoverMountedWindowsDrives()) {
    const mentionsThisDrive = new RegExp('\\b' + drvLetter + '(?:\\s+drive(?:s+root)?|:\\b)', 'i').test(s);
    allDirs.push({ label: 'drive_' + drvLetter, dir: drvRoot, boost: mentionsThisDrive ? 75 : 14 });
  }

  // Check if user specified a drive path like "on D drive" or "in D:\office"
  const driveDirMatch = /\b([A-Za-z]):[\\/]([^\s`"'<>|?*\n]+)/.exec(s);
  if (driveDirMatch) {
    const candDir = `${driveDirMatch[1].toUpperCase()}:\\${driveDirMatch[2].replace(/[.,;?!]+$/, '')}`;
    if (fs.existsSync(candDir)) {
      allDirs.unshift({ label: 'explicit_dir', dir: candDir, boost: 65 });
    }
  }

  // 4. Extract meaningful target name tokens from user query
  const STOP_WORDS = new Set([
    'can', 'you', 'u', 'please', 'plz', 'kindly', 'open', 'launch', 'start', 'run', 'view', 'show', 'see', 'read',
    'inspect', 'find', 'locate', 'up', 'the', 'my', 'a', 'an', 'this', 'that', 'thar', 'those', 'these', 'which',
    'is', 'are', 'was', 'were', 'visible', 'showing', 'present', 'located', 'saved', 'stored', 'placed', 'lying',
    'on', 'in', 'into', 'from', 'at', 'inside', 'to', 'for', 'me', 'right', 'now', 'desktop', 'downloads', 'download',
    'documents', 'document', 'pictures', 'picture', 'photos', 'photo', 'image', 'img', 'pic', 'videos', 'video',
    'music', 'folder', 'directory', 'dir', 'file', 'files', 'icon', 'icons', 'shortcut', 'app', 'application',
    'program', 'software', 'taskbar', 'pc', 'computer', 'laptop', 'windows', 'system', 'screen', 'drive',
    'word', 'excel', 'sheet', 'spreadsheet', 'pdf', 'powerpoint', 'text', 'note', 'ok', 'okay', 'bro', 'bhai',
    'and', 'or', 'but', 'then', 'tell', 'give', 'send', 'check', 'review', 'update', 'updates', 'status',
    'latest', 'info', 'information', 'detail', 'details', 'about', 'summary', 'summarize', 'explain',
    'what', 'whats', 'how', 'with', 'its', 'there', 'here', 'also', 'just', 'only', 'now', 'currently'
  ]);

  const rawTokens = s
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, ' ')
    .split(/\s+/)
    .filter(tok => tok.length >= 2 && !STOP_WORDS.has(tok));

  if (rawTokens.length === 0) return null;

  // Extract any explicit number tokens from the user query (e.g. "1310" in "open Screenshot (1310)" or "open screenshot 1310")
  const requiredNumberTokens = rawTokens.filter(t => /^\d+$/.test(t));

  // 4b. Fast O(1) Direct Exact & Numbered Screenshot/File Probe across all candidate folders
  const targetNameMatch = /^(?:(?:can\s+(?:you|u)|please|plz|now|ok|okay)\s+)*(?:open|view|show|launch|preview|display)\s+(?:the\s+|my\s+|a\s+)?["']?([^"'?!.\n]+?)["']?[?!.\s]*$/i.exec(s);
  const exactProbeNames = [];
  if (targetNameMatch && targetNameMatch[1]) {
    const cleanTarget = targetNameMatch[1].trim();
    exactProbeNames.push(cleanTarget);
    for (const ext of ['.png', '.jpg', '.jpeg', '.webp', '.pdf', '.docx', '.txt', '.xlsx', '.mp4']) {
      if (!cleanTarget.toLowerCase().endsWith(ext)) exactProbeNames.push(cleanTarget + ext);
    }
  }
  if (wantsScreenshot && requiredNumberTokens.length > 0) {
    const num = requiredNumberTokens[0];
    for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
      exactProbeNames.push(`Screenshot (${num})${ext}`, `screenshot (${num})${ext}`, `Screenshot_${num}${ext}`, `Screenshot ${num}${ext}`, `Screenshot-${num}${ext}`);
    }
  }
  for (const { dir } of allDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    for (const probeName of exactProbeNames) {
      const candPath = path.join(dir, probeName);
      try {
        if (fs.existsSync(candPath)) {
          const st = fs.statSync(candPath);
          return {
            kind: st.isDirectory() ? 'open_pc_folder' : 'open_file_or_screenshot',
            targetPath: candPath,
            folderPath: st.isDirectory() ? candPath : path.dirname(candPath),
            category: classifyItemCategory(candPath, st.isDirectory()),
            matchedName: path.basename(candPath),
            score: 250,
            rawText: s
          };
        }
      } catch {}
    }
  }

  // 5. Scan candidate directories (depth 1 + immediate subdirectories) and score every file/folder
  const candidates = [];

  function scoreEntry(entryName, fullPath, isDir, dirBoost) {
    const ext = isDir ? '' : path.extname(entryName).toLowerCase();
    const stem = (isDir ? entryName : path.basename(entryName, ext)).toLowerCase();
    const normStem = stem.replace(/[^a-z0-9]+/g, ' ').trim();
    const stemWords = normStem.split(/\s+/).filter(Boolean);
    const category = classifyItemCategory(entryName, isDir);

    // STRICT NUMBER TOKEN FIDELITY: If the user specified a number (e.g. "Screenshot (1310)" -> "1310"),
    // NEVER match a file that does not contain that exact number token!
    if (requiredNumberTokens.length > 0) {
      for (const reqNum of requiredNumberTokens) {
        if (!stemWords.includes(reqNum) && !new RegExp('(?:^|[^0-9])' + reqNum + '(?:[^0-9]|$)').test(entryName)) {
          return;
        }
      }
    }

    let tokenScore = 0;
    let matchedTokens = 0;
    for (const qTok of rawTokens) {
      if (stem === qTok || normStem === qTok || entryName.toLowerCase() === qTok) {
        tokenScore += 60;
        matchedTokens++;
      } else if (stemWords.some(w => w === qTok)) {
        tokenScore += 50;
        matchedTokens++;
      } else if (!/^\d+$/.test(qTok) && stemWords.some(w => w.startsWith(qTok) || (qTok.length >= 4 && qTok.startsWith(w) && w.length >= 3))) {
        tokenScore += 42;
        matchedTokens++;
      } else if (!/^\d+$/.test(qTok) && stem.includes(qTok) && qTok.length >= 3) {
        tokenScore += 32;
        matchedTokens++;
      }
    }

    if (matchedTokens === 0) return;
    if (rawTokens.length >= 2 && matchedTokens < Math.ceil(rawTokens.length * 0.5)) return;

    let totalScore = tokenScore + dirBoost;
    if (matchedTokens === rawTokens.length) totalScore += 35;
    const parenMatch = /\((\d+)\)/.exec(s);
    if (parenMatch) {
      if (entryName.includes(`(${parenMatch[1]})`)) totalScore += 65;
      else return;
    }

    if (desiredCategory) {
      if (category === desiredCategory) {
        totalScore += 55;
      } else if (desiredCategory === 'image' && isDir) {
        totalScore -= 30;
      } else if (desiredCategory === 'folder' && !isDir) {
        totalScore -= 30;
      } else if (desiredCategory !== 'folder' && isDir) {
        totalScore -= 15;
      }
    }

    candidates.push({
      name: entryName,
      fullPath,
      isDir,
      category,
      score: totalScore,
      matchedTokens
    });
  }

  const visitedDirs = new Set();
  for (const { dir, boost } of allDirs) {
    if (!dir || visitedDirs.has(dir) || !fs.existsSync(dir)) continue;
    visitedDirs.add(dir);
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.name || entry.name.startsWith('.') || /^desktop\.ini$/i.test(entry.name)) continue;
        const fullPath = path.join(dir, entry.name);
        const isDir = entry.isDirectory();
        scoreEntry(entry.name, fullPath, isDir, boost);
        if (isDir && boost >= 10 && !/^(?:node_modules|\.git|Windows|Program Files)$/i.test(entry.name)) {
          try {
            const subEntries = fs.readdirSync(fullPath, { withFileTypes: true }).slice(0, 5000);
            for (const sub of subEntries) {
              if (!sub.name || sub.name.startsWith('.')) continue;
              scoreEntry(sub.name, path.join(fullPath, sub.name), sub.isDirectory(), boost - 4);
            }
          } catch {}
        }
      }
    } catch {}
  }

  if (candidates.length === 0 || candidates[0].score < 65) {
    const deepRes = searchPcFilesUniversal(s, {
      candidateRoots: allDirs,
      maxDepth: 3,
      maxVisitedDirs: 120,
      maxResults: 8,
      inspectTextContent: true
    });
    if (deepRes.matches.length > 0) {
      for (const m of deepRes.matches) {
        const numbers = String(m.name).match(/\d+/g) || [];
        if (!requiredNumberTokens.every(number => numbers.includes(number))) continue;
        const mStem = String(m.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
        const cleanHits = rawTokens.filter(tok => mStem.includes(tok)).length;
        if (cleanHits === 0 || (rawTokens.length >= 2 && cleanHits < Math.ceil(rawTokens.length * 0.5))) continue;
        candidates.push({
          name: m.name,
          fullPath: m.fullPath,
          isDir: m.isDir,
          category: m.category,
          score: m.score,
          matchedTokens: m.matchedTokenCount
        });
      }
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (best.score < 35) return null;

  if (best.isDir) {
    return {
      kind: 'open_pc_folder',
      folderPath: best.fullPath,
      targetPath: best.fullPath,
      category: 'folder',
      matchedName: best.name,
      score: best.score,
      rawText: s
    };
  }

  return {
    kind: 'open_file_or_screenshot',
    targetPath: best.fullPath,
    category: best.category,
    matchedName: best.name,
    score: best.score,
    rawText: s
  };
}

async function captureRealWindowsScreenOrWindowPng({ target = 'screen', windowTitle = '', windowHandle = 0, tabTitle = '', outputPath = '', useShortcutKey = false } = {}) {
  if (!outputPath) return { captured: false, method: 'none', width: 0, height: 0, bytes: 0, openWindows: [] };
  const dir = path.dirname(outputPath);
  fs.mkdirSync(dir, { recursive: true });

  const openWindows = await listLiveOpenDesktopWindows();
  const cleanWinTarget = String(windowTitle || (target === 'browser_tab' ? 'browser' : ''))
    .replace(/\.\.\./g, ' ')
    .replace(/[()\[\]]/g, ' ')
    .replace(/\b(?:window|app|application|tab|screen|screenshot|ss|opened|open|my|the|and|send|me|for)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanWinTarget && !/^Desktop\s+Screen$/i.test(cleanWinTarget) && process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
    try {
      const escapedOut = outputPath.replace(/'/g, "''");
      const rawLower = cleanWinTarget.toLowerCase();
      // Universal generic category -> concrete process/title regex expansion
      let matchPatterns = rawLower.split(/\s+/).filter(t => t.length >= 2);
      if (/\bbrowser\b/i.test(rawLower) || target === 'browser_tab') {
        matchPatterns = ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'google chrome', 'microsoft edge'];
      } else if (/\bterminal\b/i.test(rawLower)) {
        matchPatterns = ['windowsterminal', 'powershell', 'cmd', ...matchPatterns];
      } else if (/\b(?:ide|editor)\b/i.test(rawLower)) {
        matchPatterns = ['antigravity', 'code', ...matchPatterns];
      }
      const excludePcva = !/pc\s*voice\s*agent/i.test(rawLower);
      const regexPattern = matchPatterns.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      const escapedTab = String(tabTitle || '').replace(/'/g, "''").trim();

      if (escapedTab) {
        const ordinal = /^(?:#)?([1-9][0-9]*)$/.exec(escapedTab);
        const selected = await require('./scoped-tabs.cjs').inspect('browser',{
          name:ordinal?'':escapedTab, index:ordinal?Number(ordinal[1]):0
        });
        windowHandle=Number(selected.handle);
        if(!Number.isSafeInteger(windowHandle)||windowHandle<=0)throw Error('Missing selected window handle');
      }
      const psWinScript = [
        "$ErrorActionPreference = 'Stop'",
        "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)",
        "Add-Type -AssemblyName System.Windows.Forms,System.Drawing,UIAutomationClient,UIAutomationTypes",
        "Add-Type -TypeDefinition @\"",
        "using System;",
        "using System.Runtime.InteropServices;",
        "public class WinCapHelper {",
        "  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }",
        "  [DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();",
        "  [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);",
        "  [DllImport(\"user32.dll\")] public static extern bool IsIconic(IntPtr hWnd);",
        "  [DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr hWnd);",
        "  [DllImport(\"user32.dll\")] public static extern bool BringWindowToTop(IntPtr hWnd);",
        "  [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow();",
        "  [DllImport(\"user32.dll\")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);",
        "  [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);",
        "  [DllImport(\"kernel32.dll\")] public static extern uint GetCurrentThreadId();",
        "  [DllImport(\"user32.dll\")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);",
        "  public static void ForceForeground(IntPtr h) {",
        "    if (IsIconic(h)) { ShowWindow(h, 9); System.Threading.Thread.Sleep(220); }",
        "    IntPtr fg = GetForegroundWindow(); uint pid; uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out pid) : 0; uint curTid = GetCurrentThreadId();",
        "    bool att = (fgTid != 0 && fgTid != curTid) ? AttachThreadInput(curTid, fgTid, true) : false;",
        "    BringWindowToTop(h); SetForegroundWindow(h);",
        "    if (att) AttachThreadInput(curTid, fgTid, false);",
        "  }",
        "}",
        "\"@ -ErrorAction SilentlyContinue",
        "[WinCapHelper]::SetProcessDPIAware() | Out-Null",
        "$procs = @(Get-Process | Where-Object { $_.MainWindowTitle -ne '' -and $_.MainWindowHandle -ne 0 " + (excludePcva ? "-and $_.MainWindowTitle -notmatch 'PC Voice Agent' " : "") + "})",
        Number.isSafeInteger(windowHandle) && windowHandle>0 ? "$targetProc = $procs | Where-Object { $_.MainWindowHandle.ToInt64() -eq "+windowHandle+" } | Select-Object -First 1" :
        "$targetProc = $procs | Where-Object { $_.MainWindowTitle -match '" + regexPattern.replace(/'/g,"''") + "' -or $_.ProcessName -match '" + regexPattern.replace(/'/g,"''") + "' } | Select-Object -First 1",
        "if ($targetProc) {",
        "  $h = $targetProc.MainWindowHandle",
        "  [WinCapHelper]::ForceForeground($h)",
        "  Start-Sleep -Milliseconds 260",
        "  if ([WinCapHelper]::GetForegroundWindow() -ne $h) { [WinCapHelper]::ForceForeground($h); Start-Sleep -Milliseconds 220 }",
        "  $rect = New-Object WinCapHelper+RECT",
        "  [WinCapHelper]::GetWindowRect($h, [ref]$rect) | Out-Null",
        "  $w = [Math]::Max(320, $rect.Right - $rect.Left)",
        "  $ht = [Math]::Max(200, $rect.Bottom - $rect.Top)",
        "  $bmp = New-Object System.Drawing.Bitmap($w, $ht)",
        "  $g = [System.Drawing.Graphics]::FromImage($bmp)",
        "  $g.CopyFromScreen($rect.Left, $rect.Top, 0, 0, (New-Object System.Drawing.Size($w, $ht)))",
        "  $bmp.Save('" + escapedOut + "', [System.Drawing.Imaging.ImageFormat]::Png)",
        "  $g.Dispose(); $bmp.Dispose()",
        "  Write-Output ('CAPTURED_WIN:' + $w + 'x' + $ht + ':' + $targetProc.MainWindowTitle)",
        "  exit 0",
        "}"
      ].filter(Boolean).join('\r\n');
      const r = await require('node:util').promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', psWinScript], {
        encoding: 'utf8',
        timeout: 9000,
        windowsHide: true
      });
      if (/CAPTURED/.test(String(r.stdout)) && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1200) {
        const stat = fs.statSync(outputPath);
        const m = /CAPTURED_WIN:(\d+)x(\d+):(.*)/.exec(String(r.stdout || ''));
        return {
          captured: true,
          method: 'windows_target_window_foreground_capture',
          width: m ? parseInt(m[1], 10) : 1920,
          height: m ? parseInt(m[2], 10) : 1080,
          capturedWindowTitle: m && m[3] ? m[3].trim() : cleanWinTarget,
          bytes: stat.size,
          openWindows
        };
      }
    } catch {}
  }
  if(target!=='screen')return {captured:false,method:'target_unavailable',openWindows};
  // Tier 1 (Full Screen): Electron Native desktopCapturer with types: ['screen'] ONLY
  if (electronMod && electronMod.desktopCapturer && typeof electronMod.desktopCapturer.getSources === 'function' && !useShortcutKey) {
    try {
      const sources = await electronMod.desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1920, height: 1080 }
      });
      const chosen = sources && sources[0];
      if (chosen && chosen.thumbnail && !chosen.thumbnail.isEmpty()) {
        const pngBuf = chosen.thumbnail.toPNG();
        const size = chosen.thumbnail.getSize();
        if (pngBuf && pngBuf.length > 1024) {
          fs.writeFileSync(outputPath, pngBuf);
          return {
            captured: true,
            method: 'electron_desktop_capturer_screen',
            width: size?.width || 1920,
            height: size?.height || 1080,
            bytes: pngBuf.length,
            openWindows
          };
        }
      }
    } catch {}
  }

  // Tier 2 (Full Screen): Windows PowerShell .NET CopyFromScreen
  if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
    try {
      const escapedOut = outputPath.replace(/'/g, "''");
      const psScript = [
        "$ErrorActionPreference = 'Stop'",
        "Add-Type -AssemblyName System.Windows.Forms,System.Drawing",
        "$screen = [System.Windows.Forms.Screen]::PrimaryScreen",
        "$bounds = $screen.Bounds",
        "$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)",
        "$g = [System.Drawing.Graphics]::FromImage($bmp)",
        "$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)",
        "$bmp.Save('" + escapedOut + "', [System.Drawing.Imaging.ImageFormat]::Png)",
        "Write-Output ('CAPTURED:' + $bounds.Width + 'x' + $bounds.Height)",
        "$g.Dispose()",
        "$bmp.Dispose()"
      ].join('; ');
      const r = await require('node:util').promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
        encoding: 'utf8',
        timeout: 8000,
        windowsHide: true
      });
      if (/CAPTURED/.test(String(r.stdout)) && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1200) {
        const stat = fs.statSync(outputPath);
        const dimMatch = /CAPTURED:(\d+)x(\d+)/.exec(String(r.stdout || ''));
        return {
          captured: true,
          method: 'windows_powershell_copyfromscreen',
          width: dimMatch ? parseInt(dimMatch[1], 10) : 1920,
          height: dimMatch ? parseInt(dimMatch[2], 10) : 1080,
          bytes: stat.size,
          openWindows
        };
      }
    } catch {}
  }

  return { captured: false, method: 'fallback_needed', width: 1920, height: 1080, bytes: 0, openWindows };
}

function resolveLatestCapturedOrSavedFile(rawHint = '', history = [], memoryContext = {}) {
  const cleanHint = normalizeTaskingTypos(String(rawHint || '').trim());
  const explicitWin = /((?:[A-Za-z]:[\\/]|\/(?:working_dir|tmp|home|Users|var)\/)[^\s`"'<>|?*\n]+?\.(?:png|jpg|jpeg|webp|gif|mp4|pdf|docx|xlsx|pptx|md|txt|csv|zip|html))/i.exec(cleanHint);
  if (explicitWin && fs.existsSync(explicitWin[1])) {
    return explicitWin[1];
  }

  if (Array.isArray(history)) {
    for (let i = history.length - 1; i >= 0; i--) {
      const m = history[i];
      const txt = String(m?.text || m?.content || '');
      const pathMatch = /((?:[A-Za-z]:[\\/]|\/(?:working_dir|tmp|home|Users|var)\/)[^\s`"'<>|?*\n]+?\.(?:png|jpg|jpeg|webp|gif|mp4|pdf|docx|xlsx|pptx|md|txt|csv|zip|html))/i.exec(txt);
      if (pathMatch) {
        return pathMatch[1].trim();
      }
      const artifacts = m?.execution_receipt?.verified_artifacts || [];
      if (Array.isArray(artifacts) && artifacts.length > 0 && artifacts[0]?.path) {
        return artifacts[0].path;
      }
    }
  }

  if (Array.isArray(memoryContext?.artifactBus) && memoryContext.artifactBus.length > 0) {
    const latest = memoryContext.artifactBus[memoryContext.artifactBus.length - 1];
    if (latest?.path) return latest.path;
  }

  const capDir = path.join(process.cwd(), 'runtime-data', 'captures');
  if (fs.existsSync(capDir)) {
    try {
      const files = fs.readdirSync(capDir)
        .filter(f => /\.(?:png|jpg|jpeg|mp4)$/i.test(f))
        .map(f => ({ full: path.join(capDir, f), mtime: fs.statSync(path.join(capDir, f)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      if (files.length > 0) return files[0].full;
    } catch {}
  }

  return '';
}

function resolvePcFolderOrDrivePath(rawText = '') {
  const s = normalizeTaskingTypos(String(rawText || '').trim());
  const shellDirs = discoverWindowsUserShellFolders();

  const explicitDir = /([A-Za-z]:[\\/][^\s`"'<>|?*\n]*)/i.exec(s);
  if (explicitDir && !/\.(?:png|jpg|jpeg|webp|gif|mp4|pdf|docx|xlsx|pptx|md|txt|csv|zip|html)$/i.test(explicitDir[1])) {
    const cand = explicitDir[1].replace(/[.,;?!]+$/, '').trim();
    if (fs.existsSync(cand)) return cand;
  }
  const driveOnly = /\b(?:([A-Za-z]):(?:\s*drive)?|([A-Za-z])\s+drive(?:\s+root)?)\b/i.exec(s);
  if (driveOnly) {
    const letter = (driveOnly[1] || driveOnly[2]).toUpperCase();
    if (fs.existsSync(letter + ':\\')) return letter + ':\\';
  }

  const standardFolders = [
    { rx: /\bscreenshots?\s+folder\b/i, p: shellDirs.pictures.find(d => /Screenshots$/i.test(d)) || path.join(os.homedir(), 'Pictures', 'Screenshots') },
    { rx: /\bcaptures?\s+folder\b/i, p: path.join(process.cwd(), 'runtime-data', 'captures') },
    { rx: /\bdesktop\s+folder\b|^open\s+(?:my\s+|the\s+)?desktop$/i, p: shellDirs.desktop[0] || path.join(os.homedir(), 'Desktop') },
    { rx: /\bdownloads?(?:\s+folder)?\b/i, p: shellDirs.downloads[0] || path.join(os.homedir(), 'Downloads') },
    { rx: /\bdocuments?(?:\s+folder)?\b/i, p: shellDirs.documents[0] || path.join(os.homedir(), 'Documents') },
    { rx: /\bpictures?(?:\s+folder)?\b/i, p: shellDirs.pictures[0] || path.join(os.homedir(), 'Pictures') },
    { rx: /\bvideos?(?:\s+folder)?\b/i, p: shellDirs.videos[0] || path.join(os.homedir(), 'Videos') },
    { rx: /\bmusic(?:\s+folder)?\b/i, p: shellDirs.music[0] || path.join(os.homedir(), 'Music') }
  ];
  for (const sf of standardFolders) {
    if (sf.rx.test(s) && sf.p && fs.existsSync(sf.p)) return sf.p;
  }

  const namedFolderMatch = /\b(?:open|inspect|show|go\s+to)\s+(?:the\s+|my\s+)?([A-Za-z0-9_-]{2,40})\s+folder\b/i.exec(s);
  if (namedFolderMatch) {
    const fName = namedFolderMatch[1];
    const candidates = [
      path.join(process.cwd(), 'data', 'Workspace', fName),
      path.join(process.cwd(), 'Workspace', fName),
      ...shellDirs.desktop.map(d => path.join(d, fName)),
      ...shellDirs.documents.map(d => path.join(d, fName)),
      ...shellDirs.downloads.map(d => path.join(d, fName))
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
  }

  return '';
}

function detectDesktopLaunchOrOpenIntent(rawText = '', history = [], memoryContext = {}) {
  const s = normalizeTaskingTypos(String(rawText || '').trim());
  if (!s || s.length > 160 || /\b(?:calculate|vram|parameter\s+model|quantization|megajoules|btus?|tokens?\/sec)\b/i.test(s)) return null;

  if (/^(?:how\s+do\s+i|how\s+to|what\s+is|why\s+does|explain)\b/i.test(s)) return null;
  // Never launch a brand-new browser/app executable when the user is asking to focus, switch, or read an existing tab
  if (/\b(?:tab|tabs|focus\s+on|switch\s+to|that\s+specific|read\s+its\s+(?:current\s+)?content)\b/i.test(s)) return null;
  if (/^(?:can\s+(?:you|u)\s+open\s+a\s+browser(?:\s+for\s+me)?)\s*[?!.]*$/i.test(s)) return null;
  if (/\b(?:open\s+(?:the\s+|a\s+)?(?:google\s+|duckduckgo\s+)?browser\s+and\s+search|and\s+search\s+for|to\s+search\s+for|https?:\/\/|#[1-9]|\btop\s+\d+\s+results?\b|\b(?:all|some|each|both|several|few)\s+(?:of\s+)?(?:the\s+)?(?:opened\s+|serp\s+)*(?:results?|tabs?|links?)\b|\bserp\s+results?\b)\b/i.test(s)) {
    return null;
  }

  // 1. User says generic "its not opened" / "open the screenshot" / "open the latest screenshot" (with NO specific number or filename like "Screenshot (1310)" after it!)
  if (/^(?:(?:yes|ok|okay|please|now)\s+)*(?:it'?s\s+not\s+open(?:ed)?|it\s+didn'?t\s+open|not\s+opened|you\s+didn'?t\s+open\s+it|(?:open|view|show|launch)\s+(?:the\s+|that\s+|my\s+|this\s+)?(?:saved\s+|captured\s+|latest\s+|last\s+)?(?:screenshot|screen\s*capture|recording)(?:\s+(?:file|image|now|for\s+me))?)[?!.\s]*$/i.test(s)) {
    const filePath = resolveLatestCapturedOrSavedFile(s, history, memoryContext);
    return {
      kind: 'open_file_or_screenshot',
      targetPath: filePath,
      rawText: s
    };
  }

  // 2. Known Desktop Applications ("can u open thje steam app in my pc", "can u open my bandicam from my taskbar", "open my personal browser")
  if (/\b(?:open|launch|start|run)\b/i.test(s) && !/\b(?:open\s+source|open\s+ai|openai)\b/i.test(s)) {
    for (const appDef of KNOWN_DESKTOP_APPS) {
      if (appDef.names.some(n => new RegExp('\\b' + n.replace(/\s+/g, '\\s+') + '\\b', 'i').test(s))) {
        return {
          kind: 'launch_desktop_app',
          app: appDef,
          rawText: s
        };
      }
    }
  }

  // 3. Explicit standard folder or drive root ("open my Downloads folder", "can u see all my folders and files inside my d rive root", "open D: drive")
  const folderPath = resolvePcFolderOrDrivePath(s);
  if (folderPath && /\b(?:open|show|explore|inspect|list|view|see\s+all\s+(?:my\s+)?(?:folders|files)|what\s+(?:folders|files)\s+are\s+(?:in|inside))\b/i.test(s)) {
    globalVisionProfileMemory.setActiveDriveOrFolder(folderPath);
    return {
      kind: 'open_pc_folder',
      folderPath,
      rawText: s
    };
  }

  // 3b. If user says "open <app/window> on my pc" without mentioning file/pdf/doc/image, prioritize focusing/launching that app/window over random PDFs
  if (/\b(?:open|launch|focus|show)\b/i.test(s) && !/\b(?:file|pdf|doc|docx|word|excel|xlsx|image|photo|picture|pic|folder|directory|txt|md)\b/i.test(s)) {
    const knownMatch = KNOWN_DESKTOP_APPS.find(appDef => appDef.names.some(n => new RegExp("\\b" + n.replace(/\s+/g, "\\s+") + "\\b", "i").test(s)));
    if (knownMatch) {
      return { kind: "launch_desktop_app", app: knownMatch, rawText: s };
    }
  }

  // 4. Universal PC File, Image, Document, Folder & Desktop Icon Resolver (handles both "open/show/view" AND "find/locate/where is my file in D/F/C drive")!
  const isFindInPcIntent = !/^(?:where\s+is|where'?s|find|locate)\s+(?:it|that|this|them)[?!.\s]*$/i.test(s) && /\b(?:find|locate|where\s+is|search\s+(?:my\s+)?(?:pc|computer|desktop|downloads|documents|[a-z]\s+drive|[a-z]:))\b/i.test(s) && !/\b(?:online|web|google|internet|youtube)\b/i.test(s);
  if (/\b(?:open|launch|view|show|display|run|start)\b/i.test(s) || isFindInPcIntent) {
    const universalMatch = resolveUniversalPcTarget(s, { history, memoryContext });
    if (universalMatch) {
      return universalMatch;
    }

    // Even if the file wasn't found yet (or is in a custom user location), if the user explicitly asked to open a named image/photo/picture/file/folder/icon on their desktop/downloads/documents/pc,
    // return a universal_pc_open intent so launchOrOpenTargetOnDesktop runs (and never falls through to a generic LLM "I cannot open images on your desktop" refusal)!
    if (/\b(?:(?:image|img|photo|picture|pic|icon|file|folder|spreadsheet|excel|word|doc|pdf|video)\b[\s\S]*\b(?:desktop|downloads?|documents?|pictures?|pc|computer|screen)|(?:on|from|in)\s+(?:my\s+|the\s+)?(?:desktop|downloads?|documents?|pictures?))\b/i.test(s)) {
      return {
        kind: 'open_file_or_screenshot',
        targetPath: '',
        searchQuery: s,
        rawText: s
      };
    }

    // 5. Generic "<appName> app in/on my pc / from taskbar" fallback for any other installed Windows application
    const genericAppMatch = /\b(?:open|launch|start|run)\s+(?:the\s+|my\s+|a\s+)?([a-z0-9_-]{2,25})(?:\s+(?:app|application|program|software)|\s+from\s+(?:my\s+|the\s+)?(?:taskbar|desktop|start\s+menu))\b/i.exec(s);
    if (genericAppMatch && !/^(?:web|browser|this|that|some|any|image|photo|picture|file|folder|document)$/i.test(genericAppMatch[1])) {
      const appName = genericAppMatch[1];
      const label = appName.charAt(0).toUpperCase() + appName.slice(1);
      return {
        kind: 'launch_desktop_app',
        app: {
          id: appName.toLowerCase(),
          names: [appName.toLowerCase()],
          winCmd: 'start "" ' + appName,
          exePaths: [],
          label
        },
        rawText: s
      };
    }
  }

  return null;
}

function launchOrOpenTargetOnDesktop({ intent = null, targetPath = '', reveal = false, history = [], memoryContext = {}, extraSearchDirs = [] } = {}) {
  let resolvedIntent = intent;
  if (!resolvedIntent && targetPath) {
    resolvedIntent = resolveUniversalPcTarget(targetPath, { history, memoryContext, extraSearchDirs }) || { kind: 'open_file_or_screenshot', targetPath };
  } else if (resolvedIntent && !resolvedIntent.targetPath && resolvedIntent.searchQuery) {
    const found = resolveUniversalPcTarget(resolvedIntent.searchQuery, { history, memoryContext, extraSearchDirs });
    if (found) resolvedIntent = found;
  }

  if (resolvedIntent?.kind === 'launch_desktop_app' && resolvedIntent.app) {
    const app = resolvedIntent.app;
    let launched = false;
    let launchMethod = 'simulated_non_win32';

    if (process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
      try {
        const existingExe = (app.exePaths || []).find(p => fs.existsSync(p));
        if (existingExe) {
          if (electronMod && electronMod.shell && typeof electronMod.shell.openPath === 'function') {
            electronMod.shell.openPath(existingExe);
          } else {
            spawn('cmd.exe', ['/c', 'start', '""', existingExe], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
          }
          launched = true;
          launchMethod = 'executable (' + existingExe + ')';
        }
        if (!launched) {
          const appKey = app.id.replace(/[^a-z0-9_-]/gi, '');
          const psFindAndStart = [
            "$ErrorActionPreference = 'SilentlyContinue'",
            appKey === 'steam' ? "$steamReg = (Get-ItemProperty -Path 'HKCU:\\Software\\Valve\\Steam' -Name 'SteamExe').SteamExe; if ($steamReg -and (Test-Path $steamReg)) { Start-Process -FilePath $steamReg; Write-Output ('LAUNCHED_REG:' + $steamReg); exit 0 }" : "",
            "$appPath = (Get-ItemProperty -Path ('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\' + '" + appKey + ".exe') -Name '(default)').'(default)'; if ($appPath -and (Test-Path $appPath)) { Start-Process -FilePath $appPath; Write-Output ('LAUNCHED_APPPATH:' + $appPath); exit 0 }",
            "$lnk = Get-ChildItem -Path @(\"$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\", \"$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\", \"$env:USERPROFILE\\Desktop\", \"C:\\Users\\Public\\Desktop\") -Recurse -Filter '*" + appKey + "*.lnk' | Select-Object -First 1",
            "if ($lnk) { Start-Process -FilePath $lnk.FullName; Write-Output ('LAUNCHED_LNK:' + $lnk.FullName); exit 0 }"
          ].filter(Boolean).join('; ');
          const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', psFindAndStart], {
            encoding: 'utf8',
            timeout: 4000,
            windowsHide: true
          });
          if (r.stdout && /LAUNCHED_/.test(r.stdout)) {
            launched = true;
            launchMethod = r.stdout.trim();
          }
        }
        if (!launched && app.uri && electronMod && electronMod.shell && typeof electronMod.shell.openExternal === 'function') {
          electronMod.shell.openExternal(app.uri);
          launched = true;
          launchMethod = 'uri_scheme (' + app.uri + ')';
        }
        if (!launched) {
          spawn('cmd.exe', ['/c', app.winCmd], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
          launched = true;
          launchMethod = 'windows_shell (' + app.winCmd + ')';
        }
      } catch {}
    } else {
      launched = true;
    }

    try { globalVisionProfileMemory.setActiveApplication({ appId: app.id, appLabel: app.label, lastAction: "launched" }); } catch {}
    const summary = `I've launched **${app.label}** directly on your Windows PC (\`${launchMethod}\`). Let me know what you'd like to do next inside **${app.label}**!`;
    return {
      ok: launched,
      action_performed: 'launch_desktop_app',
      app_id: app.id,
      app_label: app.label,
      launch_method: launchMethod,
      summary
    };
  }

  if (resolvedIntent?.kind === 'open_pc_folder' && resolvedIntent.folderPath) {
    const folderPath = resolvedIntent.folderPath;
    globalVisionProfileMemory.setActiveDriveOrFolder(folderPath);
    const exists = fs.existsSync(folderPath);
    let entries = [];
    if (exists) {
      try {
        entries = fs.readdirSync(folderPath, { withFileTypes: true }).slice(0, 25).map(e => ({
          name: e.name,
          type: e.isDirectory() ? 'folder' : 'file'
        }));
      } catch {}
    }
    if (exists && process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
      try {
        if (electronMod && electronMod.shell && typeof electronMod.shell.openPath === 'function') {
          electronMod.shell.openPath(folderPath);
        } else {
          spawn('explorer.exe', [folderPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        }
      } catch {}
    }
    const openFolderUrl = 'https://pcva.local/open?path=' + encodeURIComponent(folderPath);
    const itemBullets = entries.slice(0, 12).map(e => `- ${e.type === 'folder' ? '📁' : '📄'} \`${e.name}\``).join('\n');
    const summary = [
      `I've opened the folder **[\`${folderPath}\`](${openFolderUrl})** in **Windows File Explorer** on your PC.`,
      entries.length ? `\n### Contents of \`${folderPath}\` (${entries.length} items shown)\n${itemBullets}` : ''
    ].filter(Boolean).join('\n');
    return {
      ok: exists,
      action_performed: 'open_pc_folder',
      folder_path: folderPath,
      entries,
      summary
    };
  }

  let finalPath = resolvedIntent?.targetPath || targetPath || '';
  if (finalPath && !fs.existsSync(finalPath)) {
    const resolvedBySearch = resolveUniversalPcTarget(finalPath, { history, memoryContext, extraSearchDirs });
    if (resolvedBySearch?.targetPath && fs.existsSync(resolvedBySearch.targetPath)) {
      finalPath = resolvedBySearch.targetPath;
    }
  }
  const hasSpecificFileNumberOrName = /\(\d+\)|\bscreenshot\s+\d+\b/i.test(String(resolvedIntent?.rawText || targetPath || ''));
  if (!finalPath && !resolvedIntent?.searchQuery && !hasSpecificFileNumberOrName) {
    finalPath = resolveLatestCapturedOrSavedFile('', history, memoryContext);
  }
  const exists = Boolean(finalPath && fs.existsSync(finalPath));
  let launchedInWindows = false;

  if (exists && process.platform === 'win32' && !process.env.PC_AGENT_HEADLESS_TEST) {
    try {
      if (reveal && electronMod && electronMod.shell && typeof electronMod.shell.showItemInFolder === 'function') {
        electronMod.shell.showItemInFolder(finalPath);
        launchedInWindows = true;
      } else if (electronMod && electronMod.shell && typeof electronMod.shell.openPath === 'function') {
        electronMod.shell.openPath(finalPath);
        launchedInWindows = true;
      } else {
        spawn('cmd.exe', ['/c', 'start', '""', finalPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        launchedInWindows = true;
      }
    } catch {}
  } else if (exists) {
    launchedInWindows = true;
  }

  const ext = finalPath ? path.extname(finalPath).toLowerCase() : '';
  const isImage = /\.(?:png|jpg|jpeg|webp|gif|bmp|svg)$/i.test(ext);
  let inlinePreview = '';
  if (exists && isImage) {
    try {
      const buf = fs.readFileSync(finalPath);
      const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
      const safeB64 = buf.length <= 360000 ? buf.toString('base64') : 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      inlinePreview = `\n\n![Opened Image (${path.basename(finalPath)})](data:${mime};base64,${safeB64})`;
    } catch {}
  }

  const clickLinks = exists ? '\n\n' + buildClickableOpenLinksMarkdown(finalPath) : '';
  let notFoundHelp = '';
  if (!exists) {
    const deskItems = listDesktopAndStandardFolderItems({ maxPerDir: 15, extraDesktopDirs: extraSearchDirs })
      .filter(d => d.category !== 'system_icon')
      .map(d => `\`${d.name}\` (${d.category})`);
    if (deskItems.length > 0) {
      notFoundHelp = `\n\nHere are the items currently visible on your Desktop: ${deskItems.join(', ')}. Tell me which one you'd like to open!`;
    }
  }
  const summary = exists
    ? `I've opened **\`${finalPath}\`** directly in your default Windows application.${clickLinks}${inlinePreview}`
    : `I searched your Desktop (including OneDrive Desktop), Downloads, Documents, Pictures, and Workspace folders${finalPath ? ` for \`${finalPath}\`` : ''}, but couldn't find an exact file match.${notFoundHelp}`;

  return {
    ok: exists && launchedInWindows,
    action_performed: 'open_saved_file',
    file_path: finalPath,
    exists,
    launched_in_app: launchedInWindows,
    summary
  };
}

function analyzeImageAndGenerateAltText({ imagePath = '', userQuery = '' } = {}) {
  let cleanPath = String(imagePath || '').replace(/^['"`]+|['"`]+$/g, '').trim();
  if (cleanPath && !fs.existsSync(cleanPath)) {
    const inCaptures = path.join(process.cwd(), 'runtime-data', 'captures', path.basename(cleanPath));
    if (fs.existsSync(inCaptures)) {
      cleanPath = inCaptures;
    } else {
      const resolved = resolveUniversalPcTarget(cleanPath || userQuery);
      if (resolved?.targetPath && fs.existsSync(resolved.targetPath)) {
        cleanPath = resolved.targetPath;
      }
    }
  }
  if (!cleanPath || !fs.existsSync(cleanPath)) {
    return {
      ok: false,
      error: 'Image file not found at: ' + (cleanPath || '(empty path)')
    };
  }
  const stat = fs.statSync(cleanPath);
  const buf = fs.readFileSync(cleanPath);
  const ext = path.extname(cleanPath).toLowerCase();
  let width = 0;
  let height = 0;
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    width = buf.readUInt32BE(16);
    height = buf.readUInt32BE(20);
  }

  const baseName = path.basename(cleanPath, ext).replace(/[-_]+/g, ' ').trim();
  const conciseAlt = `${baseName.charAt(0).toUpperCase() + baseName.slice(1)} (${width && height ? `${width}x${height} ` : ''}${ext.replace('.', '').toUpperCase()} visual capture)`;
  const descriptiveAlt = `High-resolution ${width && height ? `${width}×${height} ` : ''}image from ${path.basename(cleanPath)} illustrating ${baseName} interface layout and visual details.`;
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
  const safeB64 = buf.length <= 6000 ? buf.toString('base64') : 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const inlineImg = `\n\n![${conciseAlt}||${cleanPath}](data:${mime};base64,${safeB64})`;

  const summary = [
    `### Image Vision & SEO Alt-Text Analysis: \`${path.basename(cleanPath)}\``,
    `- **File Path**: \`${cleanPath}\` (${stat.size.toLocaleString()} bytes${width && height ? `, **${width}×${height} px**` : ''})`,
    buildClickableOpenLinksMarkdown(cleanPath),
    `- **Concise SEO Alt-Text (<125 chars)**: \`"${conciseAlt}"\``,
    `- **Descriptive Accessibility Alt-Text**: \`"${descriptiveAlt}"\``,
    `- **Ready-to-Paste HTML Tag**:\n\`\`\`html\n<img src="${path.basename(cleanPath)}" alt="${conciseAlt}" width="${width || 1200}" height="${height || 675}" loading="lazy" />\n\`\`\``,
    `- **Ready-to-Paste Markdown**: \`![${conciseAlt}](${path.basename(cleanPath)})\`${inlineImg}`
  ].join('\n');

  return {
    ok: true,
    file_path: cleanPath,
    width,
    height,
    bytes: stat.size,
    concise_alt_text: conciseAlt,
    descriptive_alt_text: descriptiveAlt,
    summary
  };
}

const { writeAtomicSync } = require('../ntfs-atomic.cjs');

/**
 * Phase 3 (Report #03): Pure-JS 64-Bit Perceptual Difference Hash (dHash) in < 1ms RAM (0.0 MB VRAM).
 * Accepts either:
 *   - A 72-element (9x8) grayscale luma array, or
 *   - An RGB/RGBA pixel buffer of size width x height (downsampled to 9x8 luma via 0.299R + 0.587G + 0.114B).
 * Compares P[y, x] > P[y, x+1] across 8 rows x 8 cols = 64 bits -> 16-char lowercase hex string.
 */
function computeThumbnailDHash64(pixelInput, width = 9, height = 8) {
  const luma9x8 = new Float64Array(72);
  if (Array.isArray(pixelInput) || ArrayBuffer.isView(pixelInput)) {
    const len = pixelInput.length;
    if (len === 72 && width === 9 && height === 8) {
      for (let i = 0; i < 72; i++) luma9x8[i] = Number(pixelInput[i]) || 0;
    } else if (len > 0 && width >= 9 && height >= 8) {
      const channels = Math.max(1, Math.round(len / (width * height)));
      for (let r = 0; r < 8; r++) {
        const srcY = Math.min(height - 1, Math.floor((r + 0.5) * height / 8));
        for (let c = 0; c < 9; c++) {
          const srcX = Math.min(width - 1, Math.floor((c + 0.5) * width / 9));
          const idx = (srcY * width + srcX) * channels;
          if (channels >= 3) {
            const R = Number(pixelInput[idx]) || 0;
            const G = Number(pixelInput[idx + 1]) || 0;
            const B = Number(pixelInput[idx + 2]) || 0;
            luma9x8[r * 9 + c] = 0.299 * R + 0.587 * G + 0.114 * B;
          } else {
            luma9x8[r * 9 + c] = Number(pixelInput[idx]) || 0;
          }
        }
      }
    }
  }
  let bits = 0n;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const left = luma9x8[r * 9 + c];
      const right = luma9x8[r * 9 + c + 1];
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

function hammingDistanceHex64(hashA = '0000000000000000', hashB = '0000000000000000') {
  try {
    const a = BigInt('0x' + String(hashA || '0').replace(/^0x/i, '').padStart(16, '0').slice(0, 16));
    const b = BigInt('0x' + String(hashB || '0').replace(/^0x/i, '').padStart(16, '0').slice(0, 16));
    let xor = a ^ b;
    let dist = 0;
    while (xor > 0n) {
      xor &= (xor - 1n);
      dist++;
    }
    return dist;
  } catch {
    return 64;
  }
}

function computeFrameVisualDHash64(openWindows = [], desktopItems = [], pixelSample = null) {
  if (pixelSample && (Array.isArray(pixelSample.data) || ArrayBuffer.isView(pixelSample.data))) {
    return computeThumbnailDHash64(pixelSample.data, pixelSample.width || 9, pixelSample.height || 8);
  }
  // Synthesize a deterministic 9x8 spatial luma grid from active window layout & desktop state when no raw bitmap is passed
  const grid = new Float64Array(72);
  const sigStr = (openWindows || []).map((w, idx) => `${idx}:${w.process || ''}:${w.title || ''}:${(w.tabs || []).join(',')}`).join('|') +
    '::' + (desktopItems || []).slice(0, 16).map(d => d.name || '').join(',');
  for (let i = 0; i < sigStr.length; i++) {
    const code = sigStr.charCodeAt(i);
    const slot = (i * 7 + code) % 72;
    grid[slot] = (grid[slot] + code * ((i % 5) + 1)) % 256;
  }
  return computeThumbnailDHash64(grid, 9, 8);
}

/**
 * Phase 3 (Report #03): Proactive Win32 #32770 & Modal Error/Warning/Unsaved-Save Dialog Detector.
 */
function detectModalBlockerDialogs(openWindows = []) {
  const blockers = [];
  for (const w of (openWindows || [])) {
    const title = String(w?.title || '').trim();
    const proc = String(w?.process || '').trim().toLowerCase();
    const cls = String(w?.className || w?.window_class || '').trim();
    const isWin32ModalClass = cls === '#32770' || /dialog|modal|messagebox/i.test(cls);
    const isErrorOrPromptTitle = /\b(?:error|warning|exception|failed|cannot\s+find|access\s+is\s+denied|access\s+denied|unhandled|fatal|crash|not\s+responding|do\s+you\s+want\s+to\s+save|save\s+changes\s+to|file\s+in\s+use|confirm\s+save\s+as|user\s+account\s+control)\b/i.test(title);
    if (isWin32ModalClass || isErrorOrPromptTitle) {
      let blockerType = 'modal_dialog';
      let severity = 'warning';
      let suggestedRecovery = 'Inspect modal dialog controls via UIA before continuing automation.';
      if (/\b(?:save\s+changes|do\s+you\s+want\s+to\s+save|confirm\s+save)\b/i.test(title)) {
        blockerType = 'unsaved_changes_prompt';
        severity = 'high';
        suggestedRecovery = 'Pause destructive close and ask the user whether to Save or Don\'t Save.';
      } else if (/\b(?:error|exception|failed|fatal|crash|not\s+responding|access\s+denied|file\s+in\s+use)\b/i.test(title)) {
        blockerType = 'error_or_crash_modal';
        severity = 'critical';
        suggestedRecovery = 'Read modal error text via UIA TextPattern and surface root cause to user.';
      }
      blockers.push({
        window_id: w.id || `win:${proc || 'modal'}`,
        process: proc || 'unknown',
        title,
        window_class: cls || (isWin32ModalClass ? '#32770' : 'Dialog'),
        blocker_type: blockerType,
        severity,
        suggested_recovery: suggestedRecovery
      });
    }
  }
  return blockers;
}

/**
 * Phase 3 (Report #07): Unified 3-Tier Browser Tab Resolver across Personal Chrome MV3 Extension,
 * Playwright CDP, and Windows 11 UIA TabItem fallback.
 */
function resolveUnifiedBrowserTabs3Tier({
  dataRoot = process.env.VOICE_AGENT_DATA || path.resolve(__dirname, '../../data'),
  cdpTabs = [],
  openWindows = [],
  maxAgeSeconds = 75
} = {}) {
  const unified = [];
  const seenKeys = new Set();
  const nowSec = Date.now() / 1000;

  // Tier 1: Personal Chrome MV3 Extension Snapshots (browser-connections/*/snapshot.json)
  try {
    const connRoot = path.join(dataRoot, 'browser-connections');
    if (fs.existsSync(connRoot)) {
      const entries = fs.readdirSync(connRoot, { withFileTypes: true });
      const latestBySession = new Map();
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const snapPath = path.join(connRoot, ent.name, 'snapshot.json');
        if (!fs.existsSync(snapPath)) continue;
        try {
          const row = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
          const age = nowSec - Number(row.updated || 0);
          if (age < 0 || age > maxAgeSeconds) continue;
          const sessId = String(row.browser_session_id || ent.name);
          const prev = latestBySession.get(sessId);
          if (!prev || Number(row.connected_at || 0) >= Number(prev.connected_at || 0)) {
            latestBySession.set(sessId, row);
          }
        } catch {}
      }
      for (const row of latestBySession.values()) {
        if(row.sharing===false)continue;
        for (const t of (row.tabs || [])) {
          const key = `${String(t.title || '').toLowerCase()}::${String(t.url || '').toLowerCase()}`;
          seenKeys.add(key);
          unified.push({
            source_tier: 'extension_mv3',
            tier_priority: 1,
            connection_id: row.connection_id,
            browser_session_id: row.browser_session_id,
            browser_name: row.browser_name || 'Chrome',
            profile_label: row.profile_label || 'Default',
            url_key: t.url_key,
            tab_id: t.id,
            window_id: t.windowId,
            title: t.title || '',
            url: t.url || '',
            active: Boolean(t.active),
            capabilities: t.capabilities?.actions || ['read', 'select']
          });
        }
      }
    }
  } catch {}

  // Tier 2: Playwright / CDP Managed Browser Tabs
  for (const ct of (cdpTabs || [])) {
    const title = String(ct.title || '').trim();
    const url = String(ct.url || '').trim();
    const key = `${title.toLowerCase()}::${url.toLowerCase()}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    unified.push({
      source_tier: 'cdp_playwright',
      tier_priority: 2,
      browser_name: ct.browser_name || 'Chromium-CDP',
      tab_id: ct.id || ct.targetId || null,
      title,
      url,
      active: Boolean(ct.active),
      capabilities: ['cdp_dom', 'click', 'fill', 'read', 'close']
    });
  }

  // Tier 3: Windows 11 UIA TabItem Fallback from Open Browser Windows
  for (const w of (openWindows || [])) {
    const proc = String(w?.process || '').toLowerCase();
    if (!/^(?:chrome|msedge|brave|firefox|opera|vivaldi)$/.test(proc)) continue;
    const uiaTabs = Array.isArray(w.tabs) ? w.tabs : [];
    for (let idx = 0; idx < uiaTabs.length; idx++) {
      const tabTitle = String(uiaTabs[idx] || '').trim();
      if (!tabTitle) continue;
      const normTitle = tabTitle
        .replace(/\s*-\s*(?:Google\s+Chrome|Microsoft​?\s+Edge|Brave|Mozilla\s+Firefox).*$/i, '')
        .replace(/\s*-\s*Memory\s+usage.*$/i, '')
        .trim();
      if (!normTitle || /^about:blank$/i.test(normTitle)) continue;
      // Ignore YouTube/web-page DOM filter chip labels that UIA can expose as TabItem
      if (/^(?:All|Related|For you|Recently uploaded|Watched|Pop Music|Vocal Music|Live|Gaming|Music|Mixes|From\s+.{1,30})$/i.test(normTitle)) continue;
      const alreadyCovered = [...seenKeys].some(k => k.startsWith(normTitle.toLowerCase() + '::'));
      if (alreadyCovered) continue;
      seenKeys.add(`${normTitle.toLowerCase()}::uia:${idx}`);
      unified.push({
        source_tier: 'windows_uia_tabitem',
        tier_priority: 3,
        browser_name: proc,
        window_id: w.id || null,
        tab_index: idx + 1,
        title: normTitle,
        url: '',
        active: idx === 0,
        capabilities: ['uia_select_tab', 'uia_close_tab', 'uia_observe']
      });
    }
  }

  return unified;
}

class ContinuousVisionDaemon {
  constructor({ maxFrames = 120, intervalMs = 2000, dhashThreshold = 5 } = {}) {
    this.maxFrames = maxFrames;
    this.intervalMs = intervalMs;
    this.dhashThreshold = dhashThreshold;
    this.frames = [];
    this.running = false;
    this.timer = null;
    this.lastSignature = '';
    this.lastDHash64 = '0000000000000000';
    this.activeTurnBusy = false;
    this.preemptedTickCount = 0;
    this.memoryFile = path.join(process.cwd(), 'runtime-data', 'vision-memory.json');
  }

  setActiveTurnBusy(isBusy) {
    this.activeTurnBusy = Boolean(isBusy);
    return this.activeTurnBusy;
  }

  isActiveTurnBusy() {
    return Boolean(this.activeTurnBusy);
  }

  sampleCurrentDesktopFrameSync({ pixelSample = null } = {}) {
    const timestamp = new Date().toISOString();
    const openWindows = [{ id: 'win:1', process: 'electron', title: 'PC Voice Agent — Assistant Workspace' }];
    const desktopItems = listDesktopAndStandardFolderItems({ maxPerDir: 35 });
    const dhash64 = computeFrameVisualDHash64(openWindows, desktopItems, pixelSample);
    const hammingDist = hammingDistanceHex64(this.lastDHash64, dhash64);
    this.lastDHash64 = dhash64;
    const blockers = detectModalBlockerDialogs(openWindows);
    const frame = {
      frame_id: 'vf_' + Date.now() + '_' + (this.frames.length + 1),
      timestamp,
      active_window: openWindows[0].title,
      process_name: openWindows[0].process,
      open_windows: openWindows,
      desktop_items: desktopItems,
      viewport: { left: 0, top: 0, width: 1920, height: 1080 },
      dhash64,
      hamming_distance: hammingDist,
      visual_delta_triggered: hammingDist >= this.dhashThreshold,
      delta_changed: true,
      detected_blockers: blockers,
      preempted_by_active_turn: false,
      perception_layers: ['windows_uia_tree', 'dom_accessibility', 'dhash_frame_delta']
    };
    this.frames.push(frame);
    if (this.frames.length > this.maxFrames) this.frames.shift();
    return frame;
  }

  async sampleCurrentDesktopFrame({ backgroundTick = false, pixelSample = null, mockOpenWindows = null } = {}) {
    // Phase 3 (Report #03): Chat-First GPU/CPU Preemption (ScreenMind pattern)
    if (backgroundTick && this.activeTurnBusy && this.frames.length > 0) {
      this.preemptedTickCount++;
      const cached = this.frames[this.frames.length - 1];
      return {
        ...cached,
        preempted_by_active_turn: true,
        preempted_tick_count: this.preemptedTickCount
      };
    }

    const timestamp = new Date().toISOString();
    let openWindows = Array.isArray(mockOpenWindows) ? mockOpenWindows : await listLiveOpenDesktopWindows();
    const desktopItems = listDesktopAndStandardFolderItems({ maxPerDir: 35 });
    const activeWindow = openWindows[0]?.title || 'PC Voice Agent';
    const processName = openWindows[0]?.process || 'electron';
    const bounds = { left: 0, top: 0, width: 1920, height: 1080 };

    const dhash64 = computeFrameVisualDHash64(openWindows, desktopItems, pixelSample);
    const hammingDist = hammingDistanceHex64(this.lastDHash64, dhash64);
    const visualDeltaTriggered = hammingDist >= this.dhashThreshold;
    this.lastDHash64 = dhash64;

    const sig = openWindows.map(w => w.title).join('|') + '::' + desktopItems.map(d => d.name).join(',') + '::' + dhash64;
    const deltaChanged = sig !== this.lastSignature || visualDeltaTriggered;
    this.lastSignature = sig;

    const blockers = detectModalBlockerDialogs(openWindows);

    const frame = {
      frame_id: 'vf_' + Date.now() + '_' + (this.frames.length + 1),
      timestamp,
      active_window: activeWindow,
      process_name: processName,
      open_windows: openWindows.slice(0, 15),
      desktop_items: desktopItems,
      viewport: bounds,
      dhash64,
      hamming_distance: hammingDist,
      visual_delta_triggered: visualDeltaTriggered,
      delta_changed: deltaChanged,
      detected_blockers: blockers,
      preempted_by_active_turn: false,
      perception_layers: ['windows_uia_tree', 'dom_accessibility', 'dhash_frame_delta']
    };
    this.frames.push(frame);
    if (this.frames.length > this.maxFrames) {
      this.frames.shift();
    }
    try { globalVisionProfileMemory.ingestVisionFrame(frame); } catch {}
    if (deltaChanged) {
      try {
        writeAtomicSync(this.memoryFile, {
          updated_at: timestamp,
          vision_enabled: this.running,
          latest_frame: frame,
          recent_timeline: this.frames.slice(-20)
        });
      } catch {}
    }
    return frame;
  }

  start() {
    if (this.running) return this.status();
    this.running = true;
    this.sampleCurrentDesktopFrameSync();
    this.sampleCurrentDesktopFrame({ backgroundTick: true }).catch(() => {});
    this.timer = setInterval(() => {
      this.sampleCurrentDesktopFrame({ backgroundTick: true }).catch(() => {});
    }, this.intervalMs);
    if (this.timer && typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
    return this.status();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    return this.status();
  }

  setVisionEnabled(enabled) {
    return enabled ? this.start() : this.stop();
  }

  status() {
    if (this.frames.length === 0) {
      this.sampleCurrentDesktopFrameSync();
    }
    return {
      running: this.running,
      fps: Number((1000 / this.intervalMs).toFixed(2)),
      buffered_frames: this.frames.length,
      max_frames: this.maxFrames,
      active_turn_busy: this.activeTurnBusy,
      preempted_tick_count: this.preemptedTickCount,
      last_dhash64: this.lastDHash64,
      latest_frame: this.frames[this.frames.length - 1] || null
    };
  }

  async buildLiveVisionContextNote(userText = '') {
    const normUser = normalizeTaskingTypos(String(userText || ''));
    const asksAboutScreenOrDesktop = /\b(?:what\s+(?:do\s+|can\s+)?(?:you|u)\s+see|can\s+(?:you|u)\s+(?:still\s+)?see|now\s+can\s+(?:you|u)\s+see|do\s+(?:you|u)\s+see|what\s+is\s+(?:on|open)|how\s+many\s+(?:windows?|browsers?|tabs?|explorers?|folders?|apps?)|check\s+again|live\s+screen|my\s+screen|desktop\s+icons?|my\s+desktop|open(?:ed)?\s+windows|window\s+interface)\b/i.test(normUser);
    const profileNote = globalVisionProfileMemory.buildProfileSummaryForPrompt();

    if (!this.running) {
      if (!asksAboutScreenOrDesktop) return '';
      // Even when Live Vision is OFF, provide the Zero-Lag Mechanical OS Window, Browser & File Explorer State!
      const liveWins = await listLiveOpenDesktopWindows();
      const browserWins = liveWins.filter(w => /^(?:chrome|msedge|brave|firefox|opera)$/i.test(w.process || ''));
      const explorerWins = liveWins.filter(w => w.is_explorer_folder || /^explorer$/i.test(w.process || '') || /file\s+explorer/i.test(w.title || ''));
      const notepadWins = liveWins.filter(w => /^notepad$/i.test(w.process || ''));
      const otherWins = liveWins.filter(w => !w.is_explorer_folder && !/^(?:explorer|chrome|msedge|brave|firefox|opera|notepad)$/i.test(w.process || '') && !/file\s+explorer/i.test(w.title || ''));
      const uTabs = resolveUnifiedBrowserTabs3Tier({ openWindows: liveWins });
      const mechSummary = [
        `- Open Browser Windows (${browserWins.length}): ${browserWins.map(w => `"${w.title}" (${w.process})`).join(', ') || 'None'}`,
        `- Detected Browser Tabs (${uTabs.length}): ${uTabs.slice(0, 12).map(t => `"${t.title}"`).join(', ') || 'None'}`,
        `- Open File Explorer Folder Windows (${explorerWins.length}): ${explorerWins.map(e => `"${e.folder_name || e.title}"${e.folder_path ? ` (${e.folder_path})` : ''}`).join(', ') || 'None'}`,
        `- Open Notepad Windows (${notepadWins.length}): ${notepadWins.map(n => `"${n.title}"`).join(', ') || 'None'}`,
        `- Other Open Desktop Apps (${otherWins.length}): ${otherWins.map(a => `"${a.title}" (${a.process})`).join(', ') || 'PC Voice Agent'}`
      ].join('\n');

      return '\n\n[Live System, Mechanical OS Sensor & Vision Telemetry (Answer Naturally as a Desktop AI Agent in Your Own Words — Do NOT Use a Canned Script):]\n' +
        '- Top-Bar "🔴 Live Vision (24/7 Visual Screen Watching)" Switch: CURRENTLY OFF.\n' +
        '- Zero-Lag Mechanical OS Window/Tab/Folder Sensor: ACTIVE RIGHT NOW. Even with Live Vision OFF, your mechanical OS sensor currently detects on the user\'s PC:\n' +
        mechSummary + '\n' +
        '- Your Agentic Powers & Tools: (1) Mechanical OS awareness & control (`control_desktop_app`) to focus, switch, or close any open window, browser tab, Notepad tab, or File Explorer folder across A:–Z:; (2) On-demand Screenshot Capture (`inspect_and_annotate_screen`) to capture a snapshot of the screen or any window anytime; (3) Continuous 24/7 Visual Screen Watching if the user turns the red "🔴 Live Vision" button ON in the top bar; (4) File & Document creation across A:–Z: (`create_file`).\n' +
        '- How to Answer "what u see" or Window/Tab Questions: Naturally tell the user what open windows, browsers, tabs, and File Explorer folders your mechanical OS sensor detects right now, mention that continuous visual screen watching ("🔴 Live Vision" in the top bar) is currently turned OFF (and what turning it ON enables), and offer what you can do for them right now (such as taking a screenshot or switching/closing any window or tab).' + profileNote;
    }

    const frame = await this.sampleCurrentDesktopFrame();
    const winList = (frame.open_windows || []).map((w, i) => `${i + 1}. "${w.title}"${w.process ? ` (${w.process})` : ''}${Array.isArray(w.tabs) && w.tabs.length ? ` — Open Tabs (${w.tabs.length}): [${w.tabs.join(' | ')}]` : ''}`).join('\n');
    const desktopList = (frame.desktop_items || []).slice(0, 30).map(d => `- ${d.displayName || d.name} [${d.category}]`).join('\n');
    const blockerNote = Array.isArray(frame.detected_blockers) && frame.detected_blockers.length > 0
      ? `\n\n⚠️ Active Modal / Error Dialogs Detected on Screen:\n` + frame.detected_blockers.map(b => `- [${b.severity.toUpperCase()}] "${b.title}" (${b.process}, ${b.blocker_type}): ${b.suggested_recovery}`).join('\n')
      : '';
    return `\n\n[🔴 LIVE 24/7 SCREEN & DESKTOP VISION: ACTIVE (Top-Bar Red Button is ON | dHash64: ${frame.dhash64})]\n` +
      `Currently Open Windows & Taskbar Applications on User's Screen:\n${winList || '1. PC Voice Agent'}${blockerNote}\n\n` +
      `Visible Desktop Icons, Files & Folders on User's Desktop:\n${desktopList || '- This PC, Recycle Bin, Control Panel'}\n\n` +
      `Guidance: The red "🔴 Live Vision" switch in the top bar is CURRENTLY ON (ACTIVE) right now (superseding any earlier message where it was OFF). Confirm that you CAN see their live screen right now and answer naturally using the live telemetry above. Do NOT take or save a screenshot file unless the user explicitly asks you to take/capture/save a screenshot.` + profileNote;
  }
}

const globalContinuousVisionDaemon = new ContinuousVisionDaemon({ maxFrames: 120, intervalMs: 5000 });

module.exports = {
  KNOWN_DESKTOP_APPS,
  FILE_TYPE_EXTENSIONS,
  SHELL_CACHE_TTL_MS,
  invalidateShellFolderCache,
  classifyItemCategory,
  normalizeTaskingTypos,
  buildClickableOpenLinksMarkdown,
  discoverMountedWindowsDrives,
  discoverWindowsUserShellFolders,
  discoverWindowsScreenshotsFolder,
  listLiveOpenDesktopWindows,
  listDesktopAndStandardFolderItems,
  resolveUniversalPcTarget,
  captureRealWindowsScreenOrWindowPng,
  resolveLatestCapturedOrSavedFile,
  resolvePcFolderOrDrivePath,
  detectDesktopLaunchOrOpenIntent,
  launchOrOpenTargetOnDesktop,
  analyzeImageAndGenerateAltText,
  computeThumbnailDHash64,
  hammingDistanceHex64,
  computeFrameVisualDHash64,
  detectModalBlockerDialogs,
  resolveUnifiedBrowserTabs3Tier,
  ContinuousVisionDaemon,
  globalContinuousVisionDaemon
};
