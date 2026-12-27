const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');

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
  if(['downloading','verifying','installing'].includes(this.state.status))return this.getStatus();
  this.state={...this.state,status:'checking',error:null};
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
   const alreadyReady=available&&this.state.downloadedPath&&fs.existsSync(this.state.downloadedPath)&&this.state.latestVersion===latest&&this.state.verifiedSha256;
   this.state={
    ...this.state,
    status:alreadyReady?'ready':(available?'available':'up_to_date'),
    latestVersion:latest||this.currentVersion,
    updateAvailable:available,
    releaseUrl:rel?.html_url||`https://github.com/${this.repo}/releases/latest`,
    releaseNotes:String(rel?.body||'').slice(0,2500),
    assetName:exeAsset?.name||null,
    downloadUrl:exeAsset?.browser_download_url||null,
    checksumUrl:sumAsset?.browser_download_url||null,
    totalBytes:Number(exeAsset?.size)||0,
    checkedAt:new Date().toISOString(),
    error:null
   };
   return this.getStatus();
  }catch(e){
   const msg=/fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|TimeoutError|network/i.test(String(e?.message||e?.name||''))
    ?'No internet connection. Reconnect and click Check for Updates.'
    :(e.message||String(e));
   this.state={...this.state,status:'error',error:msg,checkedAt:new Date().toISOString()};
   return this.getStatus();
  }
 }

 cancelDownload(){
  if(this.downloadAbort){
   try{this.downloadAbort.abort();}catch{}
   this.downloadAbort=null;
  }
  if(['downloading','verifying'].includes(this.state.status)){
   this.state={...this.state,status:'paused',canResume:true,error:'Download paused. Click Resume Download to continue.'};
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

  // Reuse already-verified installer if present
  if(fs.existsSync(installerPath)&&this.state.verifiedSha256&&this.state.downloadedPath===installerPath){
   this.state={...this.state,status:'ready',percent:100,error:null};
   return this.getStatus();
  }

  this.downloadAbort=new AbortController();
  const maxRetries=3;
  let lastErr=null;

  for(let attempt=1;attempt<=maxRetries;attempt++){
   if(this.downloadAbort.signal.aborted){
    this.state={...this.state,status:'paused',canResume:true,error:'Download paused.'};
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
     // Already fully downloaded in tmpPath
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
     await new Promise((resolve,reject)=>{out.end(err=>err?reject(err):resolve());});
     lastErr=null;
     break;
    }catch(streamErr){
     clearTimeout(stallTimer);
     await new Promise(resolve=>{try{out.end(()=>resolve());}catch{resolve();}});
     throw streamErr;
    }
   }catch(err){
    if(this.downloadAbort?.signal?.aborted){
     this.state={...this.state,status:'paused',canResume:true,error:'Download paused. Click Resume Download to continue.'};
     return this.getStatus();
    }
    lastErr=err;
    if(attempt<maxRetries){
     this.state={...this.state,error:`Network interrupted (retry ${attempt}/${maxRetries-1})…`};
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
   this.state={...this.state,status:'paused',canResume:hasPartial,error:friendly};
   throw Error(friendly);
  }

  // Verify SHA-256 checksum before marking Ready
  this.state={...this.state,status:'verifying',percent:99,error:null};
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
      const msg='Integrity verification failed (SHA-256 mismatch). Corrupted file was removed — click Retry Download.';
      this.state={...this.state,status:'error',percent:0,downloadedBytes:0,canResume:false,error:msg};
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
   error:null
  };
  return this.getStatus();
 }

 async applyAndRestart(){
  if(this.state.status!=='ready'||!this.state.downloadedPath||!fs.existsSync(this.state.downloadedPath)){
   throw Error('Download and verify the update first before restarting.');
  }
  if(!this.isPackaged||process.platform!=='win32'){
   throw Error('In-app silent install is available in the installed Windows app. Run the downloaded installer directly.');
  }

  this.state={...this.state,status:'installing',error:null};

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

  if(typeof this.onBeforeInstall==='function'){
   try{await this.onBeforeInstall();}catch{}
  }

  const updateDir=path.dirname(this.state.downloadedPath);
  const targetDir=(this.installDir||path.dirname(this.exePath)).replace(/[\\/]+$/,'');
  const targetExe=this.exePath||path.join(targetDir,'DeskPilot.exe');
  const scriptPath=path.join(updateDir,'apply-update.ps1');
  const logPath=path.join(updateDir,'update.log');
  const psEsc=s=>String(s||'').replace(/'/g,"''");

  // CRITICAL NSIS RULE: /D= MUST be the final argument with NO quotes around /D= or the path (even with spaces!)
  // Passing a single string "/S /D=$installDir" to Start-Process preserves NSIS's exact unquoted /D= syntax.
  const script=[
   `$log = '${psEsc(logPath)}'`,
   `"=== DeskPilot Update $(Get-Date -Format o) ===" | Set-Content -Path $log -Encoding UTF8`,
   `$installer = '${psEsc(this.state.downloadedPath)}'`,
   `$installDir = '${psEsc(targetDir)}'`,
   `$exe = '${psEsc(targetExe)}'`,
   `$targetVer = '${psEsc(this.state.latestVersion||'latest')}'`,
   'Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue',
   '$form = $null',
   'try {',
   '  $form = New-Object System.Windows.Forms.Form',
   '  $form.Text = "Updating DeskPilot"',
   '  $form.Size = New-Object System.Drawing.Size(420,140)',
   '  $form.StartPosition = "CenterScreen"',
   '  $form.FormBorderStyle = "FixedDialog"',
   '  $form.ControlBox = $false',
   '  $form.TopMost = $true',
   '  $form.BackColor = [System.Drawing.Color]::FromArgb(16,24,39)',
   '  $form.ForeColor = [System.Drawing.Color]::FromArgb(232,238,249)',
   '  $lbl = New-Object System.Windows.Forms.Label',
   '  $lbl.Text = "Installing DeskPilot v$targetVer...`r`nPlease wait ~30-60 seconds. DeskPilot will reopen automatically."',
   '  $lbl.Location = New-Object System.Drawing.Point(20,20)',
   '  $lbl.Size = New-Object System.Drawing.Size(370,45)',
   '  $bar = New-Object System.Windows.Forms.ProgressBar',
   '  $bar.Style = "Marquee"',
   '  $bar.MarqueeAnimationSpeed = 25',
   '  $bar.Location = New-Object System.Drawing.Point(20,75)',
   '  $bar.Size = New-Object System.Drawing.Size(365,18)',
   '  $form.Controls.Add($lbl)',
   '  $form.Controls.Add($bar)',
   '  $form.Show()',
   '  [System.Windows.Forms.Application]::DoEvents()',
   '} catch {}',
   'Start-Sleep -Milliseconds 1200',
   `Get-Process -Name 'deskpilot-engine' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue`,
   `Get-Process -Name 'DeskPilot' -ErrorAction SilentlyContinue | ForEach-Object { try { $_.WaitForExit(8000) | Out-Null } catch {} }`,
   `Get-Process -Name 'DeskPilot' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue`,
   'Start-Sleep -Milliseconds 600',
   `"Running silent upgrade into: $installDir" | Add-Content $log`,
   `$argLine = "/S /D=$installDir"`,
   `$p = Start-Process -FilePath $installer -ArgumentList $argLine -PassThru`,
   'while (-not $p.HasExited) { Start-Sleep -Milliseconds 250; try { [System.Windows.Forms.Application]::DoEvents() } catch {} }',
   `"Installer exited with code: $($p.ExitCode)" | Add-Content $log`,
   'if ($form) { try { $form.Close(); $form.Dispose() } catch {} }',
   'Start-Sleep -Milliseconds 800',
   'if (Test-Path $exe) {',
   '  $newVer = (Get-Item $exe).VersionInfo.ProductVersion',
   '  "Launching updated DeskPilot ($newVer): $exe" | Add-Content $log',
   '  Start-Process -FilePath $exe -WorkingDirectory $installDir',
   '} else {',
   '  "ERROR: Target exe not found after update: $exe" | Add-Content $log',
   '}'
  ].join('\r\n');
  fs.writeFileSync(scriptPath,script,'utf8');

  const helper=spawn('powershell.exe',['-NoProfile','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-STA','-File',scriptPath],{
   detached:true,
   stdio:'ignore',
   windowsHide:true
  });
  helper.unref();

  if(typeof this.onQuit==='function'){
   setTimeout(()=>{try{this.onQuit();}catch{}},250);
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
