const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process');const root=path.resolve(__dirname,'..');
const local=process.platform==='win32'?path.join(root,'.venv','Scripts','python.exe'):path.join(root,'.venv','bin','python');const python=fs.existsSync(local)?local:process.platform==='win32'?'python':'python3';
for(const args of [['-m','unittest','discover','-s','tests','-p','test_capability_contracts_unit.py'],['scripts/sync-tool-registry.py','--check']]){
 const r=spawnSync(python,args,{cwd:root,stdio:'inherit',env:{...process.env,PYTHONUTF8:'1'}});
 if(r.error){console.error('Project Python could not start. Use the existing Setup.ps1 environment.');process.exit(1);}if(r.status!==0)process.exit(r.status||1);
}
