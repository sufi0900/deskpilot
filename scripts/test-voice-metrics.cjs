const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process');
const candidates=[path.join('.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python')];const python=candidates.find(p=>fs.existsSync(p))||(process.platform==='win32'?'python':'python3');
const r=spawnSync(python,['tests/test_voice_metrics_unit.py'],{stdio:'inherit'});if(r.error)throw r.error;process.exit(r.status??1);
