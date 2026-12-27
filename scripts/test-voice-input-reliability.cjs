const {spawnSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const local=path.join('.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python'),python=fs.existsSync(local)?local:process.platform==='win32'?'python':'python3';
const r=spawnSync(python,['tests/voice_activity_probe.py'],{stdio:'inherit'});if(r.error)throw r.error;process.exitCode=r.status??1;
