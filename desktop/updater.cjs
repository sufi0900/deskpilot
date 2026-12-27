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

class AppUpdater{
 constructor({currentVersion='0.0.0',repo=DEFAULT_REPO,isPackaged=false,installDir='',exePath='',fetchImpl=fetch,onBeforeInstall=null,onQuit=null}={}){
  this.currentVersion=String(currentVersion||'0.0.0');
  this.repo=repo;
  this.isPackaged=Boolean(isPackaged);
  this.installDir=installDir;
  this.exePath=exePath;
  this.fetchImpl=fetchImpl;
  this.onBeforeInstall=onBeforeInstall;
  this.onQuit=onQuit;
  this.state={
   status:'idle',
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
   error:null,
   checkedAt:null
  };
 }

 getStatus(){
  return {...this.state,canAutoUpdate:this.isPackaged&&process.platform==='win32'};
 }

 async check(){
  if(this.state.status==='downloading'||this.state.status==='installing')return this.getStatus();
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
   this.state={
    ...this.state,
    status:available?'available':'up_to_date',
    latestVersion:latest||this.currentVersion,
    updateAvailable:available,
    releaseUrl:rel?.html_url||`https://github.com/${this.repo}/releases/latest`,
    releaseNotes:String(rel?.body||'').slice(0,2000),
    assetName:exeAsset?.name||null,
    downloadUrl:exeAsset?.browser_download_url||null,
    checksumUrl:sumAsset?.browser_download_url||null,
    totalBytes:Number(exeAsset?.size)||0,
    checkedAt:new Date().toISOString(),
    error:null
   };
   return this.getStatus();
  }catch(e){
   this.state={...this.state,status:'error',error:e.message||String(e),checkedAt:new Date().toISOString()};
   return this.getStatus();
  }
 }

 async downloadAndInstall(){
  if(this.state.status==='downloading'||this.state.status==='installing')return this.getStatus();
  if(!this.state.updateAvailable||!this.state.downloadUrl){
   await this.check();
  }
  if(!this.state.updateAvailable||!this.state.downloadUrl){
   throw Error('DeskPilot is already on the latest version.');
  }
  if(!this.isPackaged||process.platform!=='win32'){
   throw Error('In-app auto-update is available in the installed Windows app. Download the latest release from GitHub.');
  }
  const updateDir=path.join(os.tmpdir(),'DeskPilot-Update');
  fs.mkdirSync(updateDir,{recursive:true});
  const installerName=path.basename(this.state.assetName||`DeskPilot-Setup-${this.state.latestVersion}.exe`);
  const installerPath=path.join(updateDir,installerName);
  const tmpPath=installerPath+'.download';
  this.state={...this.state,status:'downloading',percent:0,downloadedBytes:0,error:null};
  try{
   const res=await this.fetchImpl(this.state.downloadUrl,{
    method:'GET',
    headers:{'User-Agent':'DeskPilot-Updater/'+this.currentVersion},
    redirect:'follow',
    signal:AbortSignal.timeout(600000)
   });
   if(!res.ok||!res.body)throw Error(`Failed to download update (HTTP ${res.status}).`);
   const total=Number(res.headers.get('content-length'))||this.state.totalBytes||0;
   this.state.totalBytes=total;
   const hash=crypto.createHash('sha256');
   const out=fs.createWriteStream(tmpPath);
   const reader=res.body.getReader();
   let received=0;
   try{
    while(true){
     const {done,value}=await reader.read();
     if(done)break;
     const buf=Buffer.from(value);
     hash.update(buf);
     if(!out.write(buf))await new Promise(resolve=>out.once('drain',resolve));
     received+=buf.length;
     this.state.downloadedBytes=received;
     this.state.percent=total>0?Math.min(99,Math.round((received/total)*100)):50;
    }
    await new Promise((resolve,reject)=>{out.end(err=>err?reject(err):resolve());});
   }catch(err){
    out.destroy();
    try{fs.unlinkSync(tmpPath);}catch{}
    throw err;
   }
   const actualSha=hash.digest('hex').toLowerCase();

   // Verify SHA-256 checksum against official release SHA256SUMS.txt
   if(this.state.checksumUrl){
    this.state={...this.state,status:'verifying',percent:99};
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
      throw Error('Update integrity check failed (SHA-256 mismatch). Download aborted for safety.');
     }
    }
   }

   fs.renameSync(tmpPath,installerPath);
   this.state={...this.state,status:'installing',percent:100,downloadedPath:installerPath};

   // Cleanly stop backend engine before upgrading files in-place
   if(typeof this.onBeforeInstall==='function'){
    try{await this.onBeforeInstall();}catch{}
   }

   // Spawn detached helper script that waits for DeskPilot to exit, silently upgrades into
   // the exact current install directory (/S /D=...), and relaunches DeskPilot automatically.
   const targetDir=this.installDir||path.dirname(this.exePath);
   const targetExe=this.exePath||path.join(targetDir,'DeskPilot.exe');
   const scriptPath=path.join(updateDir,'apply-update.ps1');
   const psEsc=s=>String(s||'').replace(/'/g,"''");
   const script=[
    'Start-Sleep -Milliseconds 1200',
    `Get-Process -Name 'deskpilot-engine' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue`,
    `Get-Process -Name 'DeskPilot' -ErrorAction SilentlyContinue | ForEach-Object { try { $_.WaitForExit(5000) | Out-Null } catch {} }`,
    `$installer = '${psEsc(installerPath)}'`,
    `$installDir = '${psEsc(targetDir)}'`,
    `$exe = '${psEsc(targetExe)}'`,
    `$p = Start-Process -FilePath $installer -ArgumentList @('/S', ('/D=' + $installDir)) -PassThru -Wait`,
    'Start-Sleep -Milliseconds 900',
    'if (Test-Path $exe) { Start-Process -FilePath $exe -WorkingDirectory $installDir }'
   ].join('\r\n');
   fs.writeFileSync(scriptPath,script,'utf8');

   const helper=spawn('powershell.exe',['-NoProfile','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',scriptPath],{
    detached:true,
    stdio:'ignore',
    windowsHide:true
   });
   helper.unref();

   if(typeof this.onQuit==='function'){
    setTimeout(()=>{try{this.onQuit();}catch{}},250);
   }
   return this.getStatus();
  }catch(e){
   this.state={...this.state,status:'error',error:e.message||String(e)};
   throw e;
  }
 }
}

module.exports={AppUpdater,parseSemver,isNewerVersion,parseSha256Sums};
