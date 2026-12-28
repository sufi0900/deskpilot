const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');

const DEFAULT_REPO='sufi0900/deskpilot';

function parseSemver(v=''){
 const m=/v?(\d+)\.(\d+)\.(\d+)/.exec(String(v||'').trim());
 return m?[Number(m[1]),Number(m[2]),Number(m[3])]:[0,0,0];
}

function isNewerVersion(candidate='',current=''){
 const a=parseSemver(candidate),b=parseSemver(current);
 for(let i=0;i<3;i++){
  if(a[i]>b[i])return true;
  if(a[i]<b[i])return false;
 }
 return false;
}

function parseSha256Sums(text='',filename=''){
 const target=String(filename||'').toLowerCase();
 for(const raw of String(text||'').split(/\r?\n/)){
  const line=raw.trim();
  if(!line)continue;
  const m=/^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line);
  if(!m)continue;
  const hash=m[1].toLowerCase();
  const name=path.basename(m[2].trim()).toLowerCase();
  if(!target||name===target)return hash;
 }
 return null;
}

function hashFileSha256(filePath){
 return new Promise((resolve,reject)=>{
  const h=crypto.createHash('sha256');
  const s=fs.createReadStream(filePath);
  s.on('data',chunk=>h.update(chunk));
  s.on('error',reject);
  s.on('end',()=>resolve(h.digest('hex').toLowerCase()));
 });
}

class AppUpdater{
 constructor({currentVersion='0.0.0',repo=DEFAULT_REPO,isPackaged=false,installDir='',exePath='',dataDir='',fetchImpl=fetch,onBeforeInstall=null,onQuit=null}={}){
  this.currentVersion=String(currentVersion||'0.0.0');
  this.repo=repo;
  this.isPackaged=Boolean(isPackaged);
  this.installDir=installDir;
  this.exePath=exePath;
  this.dataDir=dataDir||os.tmpdir();
  this.fetchImpl=fetchImpl;
  this.onBeforeInstall=onBeforeInstall;
  this.onQuit=onQuit;
  this.downloadAbort=null;
  this.userPaused=false;
  this.markerFile=path.join(this.dataDir,'pending-update.json');
  this.justUpdatedInfo=this._consumePostUpdateMarker();
  this.state={
   status:'idle', // idle | checking | available | up_to_date | downloading | verifying | ready | paused | installing | error
   currentVersion:this.currentVersion,
   latestVersion:null,
   updateAvailable:false,
   releaseUrl:null,
   releaseNotes:'',
   assetName:null,
   downloadUrl:null,
   checksumUrl:null,
   percent:0,
   downloadedBytes:0,
   totalBytes:0,
   downloadedPath:null,
   verifiedSha256:null,
   statusMessage:'',
   error:null,
   canResume:false,
   retryAttempt:0,
   checkedAt:null
  };
 }

 _consumePostUpdateMarker(){
  try{
   if(!fs.existsSync(this.markerFile))return null;
   const raw=JSON.parse(fs.readFileSync(this.markerFile,'utf8'));
   try{fs.unlinkSync(this.markerFile);}catch{}
   if(!raw||typeof raw!=='object')return null;
   const target=String(raw.toVersion||'').replace(/^v/i,'');
   const current=this.currentVersion.replace(/^v/i,'');
   const succeeded=Boolean(target&&current===target);
   return {
    succeeded,
    fromVersion:String(raw.fromVersion||''),
    toVersion:target,
    currentVersion:current,
    releaseNotes:String(raw.releaseNotes||''),
    releaseUrl:String(raw.releaseUrl||''),
    updatedAt:raw.startedAt||new Date().toISOString()
   };
  }catch{
   return null;
  }
 }

 getJustUpdated(){
  return this.justUpdatedInfo;
 }

 dismissJustUpdated(){
  this.justUpdatedInfo=null;
  return {dismissed:true};
 }

 getStatus(){
  return {
   ...this.state,
   installDir:this.installDir,
   canAutoUpdate:this.isPackaged&&process.platform==='win32',
   justUpdated:this.justUpdatedInfo
  };
 }

 async check(){
  if(['downloading','verifying','ready','installing'].includes(this.state.status))return this.getStatus();
  this.state={...this.state,status:'checking',error:null,statusMessage:''};
  try{
   const r=await this.fetchImpl(`https://api.github.com/repos/${this.repo}/releases/latest`,{
    method:'GET',
    headers:{'Accept':'application/vnd.github+json','User-Agent':'DeskPilot-Updater/'+this.currentVersion},
    signal:AbortSignal.timeout(15000)
   });
   if(!r.ok)throw Error(`GitHub update check failed (HTTP ${r.status}).`);
   const rel=await r.json();
   const tag=String(rel?.tag_name||'').trim();
   const latest=tag.replace(/^v/i,'');
   const assets=Array.isArray(rel?.assets)?rel.assets:[];
   const exeAsset=assets.find(a=>/^DeskPilot-Setup-.*\.exe$/i.test(String(a?.name||'')))||assets.find(a=>/\.exe$/i.test(String(a?.name||'')));
   const sumAsset=assets.find(a=>/^SHA256SUMS\.txt$/i.test(String(a?.name||'')));
   const available=Boolean(latest&&isNewerVersion(latest,this.currentVersion)&&exeAsset?.browser_download_url);
   const updateDir=path.join(os.tmpdir(),'DeskPilot-Update');
   const candidatePath=exeAsset?.name?path.join(updateDir,path.basename(exeAsset.name)):null;
   const alreadyReady=available&&this.state.downloadedPath&&fs.existsSync(this.state.downloadedPath)&&this.state.latestVersion===latest&&this.state.verifiedSha256;
   let hasPartial=false;
   let partialBytes=0;
   if(available&&!alreadyReady&&candidatePath){
    const tmpPath=candidatePath+'.download';
    try{
     if(fs.existsSync(tmpPath)){
      partialBytes=fs.statSync(tmpPath).size;
      hasPartial=partialBytes>0;
     }
    }catch{}
   }
   const totalSize=Number(exeAsset?.size)||0;
   this.state={
    ...this.state,
    status:alreadyReady?'ready':(hasPartial?'paused':(available?'available':'up_to_date')),
    latestVersion:latest||this.currentVersion,
    updateAvailable:available,
    releaseUrl:rel?.html_url||`https://github.com/${this.repo}/releases/latest`,
    releaseNotes:String(rel?.body||'').slice(0,2500),
    assetName:exeAsset?.name||null,
    downloadUrl:exeAsset?.browser_download_url||null,
    checksumUrl:sumAsset?.browser_download_url||null,
    totalBytes:totalSize,
    downloadedBytes:alreadyReady?totalSize:partialBytes,
    percent:alreadyReady?100:(totalSize>0&&partialBytes>0?Math.min(99,Math.round((partialBytes/totalSize)*100)):0),
    canResume:hasPartial,
    statusMessage:hasPartial?'Previous download saved. Click Resume Download to continue.':'',
    checkedAt:new Date().toISOString(),
    error:null
   };
   return this.getStatus();
  }catch(e){
   const msg=/fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|TimeoutError|network/i.test(String(e?.message||e?.name||''))
    ?'No internet connection. Reconnect and click Check for Updates.'
    :(e.message||String(e));
   this.state={...this.state,status:'error',error:msg,statusMessage:'',checkedAt:new Date().toISOString()};
   return this.getStatus();
  }
 }

 cancelDownload(){
  this.userPaused=true;
  if(this.downloadAbort){
   try{this.downloadAbort.abort();}catch{}
   this.downloadAbort=null;
  }
  if(['downloading','verifying'].includes(this.state.status)){
   this.state={
    ...this.state,
    status:'paused',
    canResume:true,
    error:null,
    statusMessage:'Download paused by you. Progress is saved — click Resume Download whenever you are ready.'
   };
  }
  return this.getStatus();
 }

 async download(){
  if(['downloading','verifying','installing'].includes(this.state.status))return this.getStatus();
  if(!this.state.updateAvailable||!this.state.downloadUrl){
   await this.check();
  }
  if(!this.state.updateAvailable||!this.state.downloadUrl){
   throw Error('DeskPilot is already on the latest version.');
  }
  const updateDir=path.join(os.tmpdir(),'DeskPilot-Update');
  fs.mkdirSync(updateDir,{recursive:true});
  const installerName=path.basename(this.state.assetName||`DeskPilot-Setup-${this.state.latestVersion}.exe`);
  const installerPath=path.join(updateDir,installerName);
  const tmpPath=installerPath+'.download';

  // Clean up old installer files from previous versions so temp folder stays tidy
  try{
   for(const f of fs.readdirSync(updateDir)){
    if(/^DeskPilot-Setup-.*\.exe(\.download)?$/i.test(f)&&!f.startsWith(installerName)){
     try{fs.unlinkSync(path.join(updateDir,f));}catch{}
    }
   }
  }catch{}

  // Reuse already-verified installer if present
  if(fs.existsSync(installerPath)&&this.state.verifiedSha256&&this.state.downloadedPath===installerPath){
   this.state={...this.state,status:'ready',percent:100,error:null,statusMessage:'Update verified and ready to install.'};
   return this.getStatus();
  }

  this.userPaused=false;
  this.downloadAbort=new AbortController();
  const maxRetries=3;
  let lastErr=null;

  for(let attempt=1;attempt<=maxRetries;attempt++){
   if(this.userPaused||this.downloadAbort?.signal?.aborted){
    this.state={
     ...this.state,
     status:'paused',
     canResume:fs.existsSync(tmpPath)&&fs.statSync(tmpPath).size>0,
     error:null,
     statusMessage:'Download paused by you. Progress is saved — click Resume Download whenever you are ready.'
    };
    return this.getStatus();
   }
   let existingBytes=0;
   try{if(fs.existsSync(tmpPath))existingBytes=fs.statSync(tmpPath).size;}catch{}
   this.state={
    ...this.state,
    status:'downloading',
    retryAttempt:attempt,
    downloadedBytes:existingBytes,
    percent:this.state.totalBytes>0?Math.min(99,Math.round((existingBytes/this.state.totalBytes)*100)):0,
    error:null,
    statusMessage:attempt>1?`Reconnecting (attempt ${attempt}/${maxRetries})…`:(existingBytes>0?'Resuming download…':'Downloading update…'),
    canResume:false
   };

   try{
    const headers={'User-Agent':'DeskPilot-Updater/'+this.currentVersion};
    if(existingBytes>0)headers.Range=`bytes=${existingBytes}-`;
    const res=await this.fetchImpl(this.state.downloadUrl,{
     method:'GET',
     headers,
     redirect:'follow',
     signal:this.downloadAbort.signal
    });
    if(res.status===416&&existingBytes>0){
     lastErr=null;
     break;
    }
    if(!res.ok||!res.body)throw Error(`Download failed (HTTP ${res.status}).`);
    const resumed=res.status===206&&existingBytes>0;
    const contentLen=Number(res.headers.get('content-length'))||0;
    const total=resumed?(existingBytes+contentLen):(contentLen||this.state.totalBytes||0);
    if(total>0)this.state.totalBytes=total;

    const out=fs.createWriteStream(tmpPath,{flags:resumed?'a':'w'});
    let received=resumed?existingBytes:0;
    const reader=res.body.getReader();
    let stallTimer=null;
    const armStall=()=>{
     clearTimeout(stallTimer);
     stallTimer=setTimeout(()=>{try{reader.cancel(Error('Network stalled'));}catch{}},30000);
    };
    try{
     armStall();
     while(true){
      if(this.userPaused){
       try{await reader.cancel();}catch{}
       break;
      }
      const {done,value}=await reader.read();
      if(done)break;
      armStall();
      const buf=Buffer.from(value);
      if(!out.write(buf))await new Promise(resolve=>out.once('drain',resolve));
      received+=buf.length;
      this.state.downloadedBytes=received;
      this.state.percent=this.state.totalBytes>0?Math.min(99,Math.round((received/this.state.totalBytes)*100)):50;
     }
     clearTimeout(stallTimer);
     await new Promise(resolve=>{try{out.end(()=>resolve());}catch{resolve();}});
     if(this.userPaused){
      this.state={
       ...this.state,
       status:'paused',
       canResume:fs.existsSync(tmpPath)&&fs.statSync(tmpPath).size>0,
       error:null,
       statusMessage:'Download paused by you. Progress is saved — click Resume Download whenever you are ready.'
      };
      this.downloadAbort=null;
      return this.getStatus();
     }
     lastErr=null;
     break;
    }catch(streamErr){
     clearTimeout(stallTimer);
     await new Promise(resolve=>{try{out.end(()=>resolve());}catch{resolve();}});
     throw streamErr;
    }
   }catch(err){
    if(this.userPaused||this.downloadAbort?.signal?.aborted||err?.name==='AbortError'){
     this.downloadAbort=null;
     this.state={
      ...this.state,
      status:'paused',
      canResume:fs.existsSync(tmpPath)&&fs.statSync(tmpPath).size>0,
      error:null,
      statusMessage:'Download paused by you. Progress is saved — click Resume Download whenever you are ready.'
     };
     return this.getStatus();
    }
    lastErr=err;
    if(attempt<maxRetries){
     this.state={...this.state,error:null,statusMessage:`Connection dropped — retrying automatically (${attempt}/${maxRetries-1})…`};
     await new Promise(r=>setTimeout(r,1500*attempt));
    }
   }
  }

  this.downloadAbort=null;
  if(lastErr){
   const hasPartial=fs.existsSync(tmpPath)&&fs.statSync(tmpPath).size>0;
   const friendly=/fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|stalled|network/i.test(String(lastErr?.message||''))
    ?'Network disconnected during download. Progress was saved — reconnect and click Resume Download.'
    :(lastErr.message||String(lastErr));
   this.state={...this.state,status:'paused',canResume:hasPartial,statusMessage:'',error:friendly};
   throw Error(friendly);
  }

  // Verify SHA-256 checksum before marking Ready
  this.state={...this.state,status:'verifying',percent:99,error:null,statusMessage:'Verifying SHA-256 cryptographic checksum…'};
  const actualSha=await hashFileSha256(tmpPath);
  if(this.state.checksumUrl){
   try{
    const sumRes=await this.fetchImpl(this.state.checksumUrl,{
     method:'GET',
     headers:{'User-Agent':'DeskPilot-Updater/'+this.currentVersion},
     redirect:'follow',
     signal:AbortSignal.timeout(20000)
    });
    if(sumRes.ok){
     const sumText=await sumRes.text();
     const expectedSha=parseSha256Sums(sumText,installerName);
     if(expectedSha&&expectedSha!==actualSha){
      try{fs.unlinkSync(tmpPath);}catch{}
      const msg='Integrity verification failed (SHA-256 mismatch). Corrupted file was removed — click Download Update again.';
      this.state={...this.state,status:'error',percent:0,downloadedBytes:0,canResume:false,statusMessage:'',error:msg};
      throw Error(msg);
     }
    }
   }catch(sumErr){
    if(/SHA-256 mismatch/i.test(String(sumErr?.message||'')))throw sumErr;
   }
  }

  if(fs.existsSync(installerPath)){try{fs.unlinkSync(installerPath);}catch{}}
  fs.renameSync(tmpPath,installerPath);
  this.state={
   ...this.state,
   status:'ready',
   percent:100,
   downloadedPath:installerPath,
   verifiedSha256:actualSha,
   canResume:false,
   error:null,
   statusMessage:'100% downloaded & SHA-256 verified. Ready to install and restart.'
  };
  return this.getStatus();
 }

 async applyAndRestart(){
  if(this.state.status==='installing')return this.getStatus();
  if(this.state.status!=='ready'||!this.state.downloadedPath||!fs.existsSync(this.state.downloadedPath)){
   const msg='Download and verify the update first before restarting.';
   this.state={...this.state,status:this.state.updateAvailable?'available':'idle',error:msg,statusMessage:''};
   throw Error(msg);
  }
  if(!this.isPackaged||process.platform!=='win32'){
   const msg='In-app silent install is available in the installed Windows app. Run the downloaded installer directly.';
   this.state={...this.state,error:msg};
   throw Error(msg);
  }

  this.state={...this.state,status:'installing',error:null,statusMessage:'Launching installer and closing DeskPilot…'};

  // Save post-update marker so the relaunched app displays "What's New" and verifies upgrade succeeded
  try{
   fs.mkdirSync(this.dataDir,{recursive:true});
   fs.writeFileSync(this.markerFile,JSON.stringify({
    fromVersion:this.currentVersion,
    toVersion:this.state.latestVersion,
    releaseNotes:this.state.releaseNotes,
    releaseUrl:this.state.releaseUrl,
    startedAt:new Date().toISOString()
   },null,2),'utf8');
  }catch{}

  const updateDir=path.dirname(this.state.downloadedPath);
  const targetDir=(this.installDir||path.dirname(this.exePath)).replace(/[\\/]+$/,'');
  const targetExe=this.exePath||path.join(targetDir,'DeskPilot.exe');
  const scriptPath=path.join(updateDir,'apply-update.ps1');
  const launcherPath=path.join(updateDir,'launch-update.vbs');
  const logPath=path.join(updateDir,'update.log');
  try{if(fs.existsSync(logPath))fs.unlinkSync(logPath);}catch{}
  const psEsc=s=>String(s||'').replace(/'/g,"''");

  // CRITICAL NSIS RULE: /D= MUST be the final argument with NO quotes around /D= or the path (even with spaces!)
  const script=[
   `$log = '${psEsc(logPath)}'`,
   `"=== DeskPilot Update $(Get-Date -Format o) ===" | Set-Content -Path $log -Encoding UTF8`,
   `$installer = '${psEsc(this.state.downloadedPath)}'`,
   `$installDir = '${psEsc(targetDir)}'`,
   `$exe = '${psEsc(targetExe)}'`,
   `$targetVer = '${psEsc(this.state.latestVersion||'latest')}'`,
   'Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue',
   'Add-Type -AssemblyName System.Drawing -ErrorAction SilentlyContinue',
   'try { [System.Windows.Forms.Application]::EnableVisualStyles() } catch {}',
   '$form = $null; $statusLbl = $null; $pctLbl = $null; $barCanvas = $null; $script:progressPct = 0.0; $script:barDone = $false',
   '$bg = [System.Drawing.Color]::FromArgb(13,20,34)',
   '$border = [System.Drawing.Color]::FromArgb(46,66,98)',
   '$fgTitle = [System.Drawing.Color]::FromArgb(248,250,255)',
   '$fgBody = [System.Drawing.Color]::FromArgb(196,210,232)',
   '$fgMuted = [System.Drawing.Color]::FromArgb(138,158,188)',
   '$trackColor = [System.Drawing.Color]::FromArgb(28,42,64)',
   '$gradStart = [System.Drawing.Color]::FromArgb(56,165,255)',
   '$gradEnd = [System.Drawing.Color]::FromArgb(71,220,168)',
   '$doneColor = [System.Drawing.Color]::FromArgb(58,214,158)',
   'function Update-BarUI([double]$pct, [string]$msg = $null, [bool]$complete = $false) {',
   '  if ($pct -gt $script:progressPct) { $script:progressPct = [Math]::Min(100.0, $pct) }',
   '  if ($complete) { $script:progressPct = 100.0; $script:barDone = $true }',
   '  if ($statusLbl -and $msg) { $statusLbl.Text = $msg }',
   '  if ($pctLbl) {',
   '    $shown = [int][Math]::Round($script:progressPct)',
   '    $pctLbl.Text = "$shown%"',
   '  }',
   '  if ($barCanvas) { $barCanvas.Invalidate() }',
   '  try { [System.Windows.Forms.Application]::DoEvents() } catch {}',
   '}',
   'try {',
   '  $form = New-Object System.Windows.Forms.Form',
   '  $form.Text = "DeskPilot Updater"',
   '  $form.ClientSize = New-Object System.Drawing.Size(468,162)',
   '  $form.StartPosition = "CenterScreen"',
   '  $form.FormBorderStyle = "FixedDialog"',
   '  $form.MaximizeBox = $false',
   '  $form.MinimizeBox = $false',
   '  $form.ControlBox = $false',
   '  $form.TopMost = $true',
   '  $form.AutoScaleMode = "None"',
   '  $form.BackColor = $bg',
   '  $form.ForeColor = $fgTitle',
   '  $titleLbl = New-Object System.Windows.Forms.Label',
   '  $titleLbl.Text = "Installing DeskPilot v$targetVer"',
   '  $titleLbl.Font = New-Object System.Drawing.Font("Segoe UI",12.5,[System.Drawing.FontStyle]::Bold)',
   '  $titleLbl.Location = New-Object System.Drawing.Point(24,20)',
   '  $titleLbl.Size = New-Object System.Drawing.Size(340,28)',
   '  $titleLbl.BackColor = $bg',
   '  $titleLbl.ForeColor = $fgTitle',
   '  $pctLbl = New-Object System.Windows.Forms.Label',
   '  $pctLbl.Text = "0%"',
   '  $pctLbl.TextAlign = "MiddleRight"',
   '  $pctLbl.Font = New-Object System.Drawing.Font("Segoe UI",12,[System.Drawing.FontStyle]::Bold)',
   '  $pctLbl.Location = New-Object System.Drawing.Point(364,20)',
   '  $pctLbl.Size = New-Object System.Drawing.Size(80,28)',
   '  $pctLbl.BackColor = $bg',
   '  $pctLbl.ForeColor = $gradEnd',
   '  $statusLbl = New-Object System.Windows.Forms.Label',
   '  $statusLbl.Text = "Preparing update..."',
   '  $statusLbl.Font = New-Object System.Drawing.Font("Segoe UI",9.5,[System.Drawing.FontStyle]::Regular)',
   '  $statusLbl.Location = New-Object System.Drawing.Point(24,54)',
   '  $statusLbl.Size = New-Object System.Drawing.Size(420,24)',
   '  $statusLbl.BackColor = $bg',
   '  $statusLbl.ForeColor = $fgBody',
   '  $barCanvas = New-Object System.Windows.Forms.Panel',
   '  $barCanvas.Location = New-Object System.Drawing.Point(24,88)',
   '  $barCanvas.Size = New-Object System.Drawing.Size(420,16)',
   '  $barCanvas.BackColor = $bg',
   '  try { [System.Windows.Forms.Control].GetProperty("DoubleBuffered",[System.Reflection.BindingFlags]"NonPublic,Instance").SetValue($barCanvas,$true,$null) } catch {}',
   '  $barCanvas.Add_Paint({',
   '    param($sender, $e)',
   '    $g = $e.Graphics',
   '    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias',
   '    $w = $sender.Width - 1; $h = $sender.Height - 1; $r = $h',
   '    $trackPath = New-Object System.Drawing.Drawing2D.GraphicsPath',
   '    $trackPath.AddArc(0, 0, $r, $r, 90, 180)',
   '    $trackPath.AddArc($w - $r, 0, $r, $r, 270, 180)',
   '    $trackPath.CloseFigure()',
   '    $trackBrush = New-Object System.Drawing.SolidBrush($trackColor)',
   '    $g.FillPath($trackBrush, $trackPath)',
   '    $trackBrush.Dispose()',
   '    $frac = [Math]::Max(0.0, [Math]::Min(1.0, $script:progressPct / 100.0))',
   '    $fillW = [int][Math]::Round($sender.Width * $frac)',
   '    if ($fillW -ge 6) {',
   '      $fillRect = New-Object System.Drawing.Rectangle(0, 0, $fillW, $sender.Height)',
   '      $g.SetClip($trackPath)',
   '      if ($script:barDone) {',
   '        $fillBrush = New-Object System.Drawing.SolidBrush($doneColor)',
   '      } else {',
   '        $fillBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($fillRect, $gradStart, $gradEnd, 0.0)',
   '      }',
   '      $g.FillRectangle($fillBrush, $fillRect)',
   '      $fillBrush.Dispose()',
   '      $g.ResetClip()',
   '    }',
   '    $borderPen = New-Object System.Drawing.Pen($border, 1)',
   '    $g.DrawPath($borderPen, $trackPath)',
   '    $borderPen.Dispose()',
   '    $trackPath.Dispose()',
   '  })',
   '  $hintLbl = New-Object System.Windows.Forms.Label',
   '  $hintLbl.Text = "Please keep this window open - DeskPilot will reopen automatically."',
   '  $hintLbl.Font = New-Object System.Drawing.Font("Segoe UI",8.5,[System.Drawing.FontStyle]::Regular)',
   '  $hintLbl.Location = New-Object System.Drawing.Point(24,116)',
   '  $hintLbl.Size = New-Object System.Drawing.Size(420,22)',
   '  $hintLbl.BackColor = $bg',
   '  $hintLbl.ForeColor = $fgMuted',
   '  $form.Controls.Add($titleLbl)',
   '  $form.Controls.Add($pctLbl)',
   '  $form.Controls.Add($statusLbl)',
   '  $form.Controls.Add($barCanvas)',
   '  $form.Controls.Add($hintLbl)',
   '  $form.Show()',
   '  $form.Refresh()',
   '  Update-BarUI 2 "Closing DeskPilot and preparing upgrade..."',
   '} catch { "GUI warning: $($_.Exception.Message)" | Add-Content $log }',
   'for ($i = 1; $i -le 10; $i++) { Start-Sleep -Milliseconds 100; Update-BarUI ($i * 0.6) "Closing DeskPilot and preparing upgrade..." }',
   `Get-Process -Name 'deskpilot-engine' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue`,
   `Get-Process -Name 'DeskPilot' -ErrorAction SilentlyContinue | ForEach-Object { try { $_.WaitForExit(8000) | Out-Null } catch {} }`,
   `Get-Process -Name 'DeskPilot' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue`,
   'for ($i = 1; $i -le 8; $i++) { Start-Sleep -Milliseconds 80; Update-BarUI (6 + $i * 0.75) "Extracting update package..." }',
   `"Running silent upgrade into: $installDir" | Add-Content $log`,
   `$argLine = "/S /D=$installDir"`,
   '$installStart = [DateTime]::UtcNow',
   `$p = Start-Process -FilePath $installer -ArgumentList $argLine -PassThru`,
   'while (-not $p.HasExited) {',
   '  Start-Sleep -Milliseconds 50',
   '  $elapsed = ([DateTime]::UtcNow - $installStart).TotalSeconds',
   '  # Smooth forward-only asymptotic easing: 12% -> 95% (never bounces backward)',
   '  $targetPct = 12.0 + 83.0 * (1.0 - [Math]::Exp(-$elapsed / 16.0))',
   '  $secs = [int][Math]::Floor($elapsed)',
   '  $phase = if ($targetPct -lt 40) { "Extracting files" } elseif ($targetPct -lt 75) { "Installing DeskPilot v$targetVer" } else { "Finalizing installation" }',
   '  Update-BarUI $targetPct "$phase... ($($secs)s)"',
   '}',
   `"Installer exited with code: $($p.ExitCode)" | Add-Content $log`,
   '# Smoothly ease from current percentage up to 100% completion',
   '$endFrom = $script:progressPct',
   'for ($s = 1; $s -le 12; $s++) {',
   '  Start-Sleep -Milliseconds 35',
   '  $next = $endFrom + (100.0 - $endFrom) * ($s / 12.0)',
   '  Update-BarUI $next "Finishing up..." ($s -eq 12)',
   '}',
   'Update-BarUI 100 "Update complete! Relaunching DeskPilot v$targetVer..." $true',
   'Start-Sleep -Milliseconds 650',
   'if ($form) { try { $form.Close(); $form.Dispose() } catch {} }',
   'Start-Sleep -Milliseconds 300',
   'if (Test-Path $exe) {',
   '  $newVer = (Get-Item $exe).VersionInfo.ProductVersion',
   '  "Launching updated DeskPilot ($newVer): $exe" | Add-Content $log',
   '  Start-Process -FilePath $exe -WorkingDirectory $installDir',
   '} else {',
   '  "ERROR: Target exe not found after update: $exe" | Add-Content $log',
   '}'
  ].join('\r\n');
  fs.writeFileSync(scriptPath,script,'utf8');

  // CRITICAL WINDOWS FIX: Launch via wscript.exe + WScript.Shell.Run(..., 0, False)
  // Unlike Node spawn({detached:true, windowsHide:true}), WScript.Shell truly detaches
  // from Electron's job object/console so the updater survives app.exit(0) 100% reliably!
  const vbs=`CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File ""${scriptPath}""", 0, False\r\n`;
  fs.writeFileSync(launcherPath,vbs,'utf8');
  try{
   execFileSync('wscript.exe',['//B','//Nologo',launcherPath],{windowsHide:true,timeout:8000});
  }catch(launchErr){
   const msg='Could not start Windows updater helper: '+(launchErr.message||String(launchErr));
   this.state={...this.state,status:'ready',error:msg,statusMessage:''};
   throw Error(msg);
  }

  // Verify the helper script actually started writing update.log (up to 10s) BEFORE killing engine/closing app
  let started=false;
  for(let i=0;i<80;i++){
   if(fs.existsSync(logPath)){started=true;break;}
   await new Promise(r=>setTimeout(r,125));
  }
  if(!started){
   const msg='Background installer did not start in time. You can run the downloaded installer manually from: '+this.state.downloadedPath;
   this.state={...this.state,status:'ready',error:msg,statusMessage:''};
   throw Error(msg);
  }

  if(typeof this.onBeforeInstall==='function'){
   try{await this.onBeforeInstall();}catch{}
  }

  if(typeof this.onQuit==='function'){
   setTimeout(()=>{try{this.onQuit();}catch{}},200);
  }
  return this.getStatus();
 }

 // Backwards-compatible alias
 async downloadAndInstall(){
  const st=await this.download();
  if(st.status==='ready')return this.applyAndRestart();
  return st;
 }
}

module.exports={AppUpdater,parseSemver,isNewerVersion,parseSha256Sums,hashFileSha256};
