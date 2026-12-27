const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {backendLog}=require('../desktop/backend-log.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'p1-log-'));const events=[];
try {const log=backendLog(dir,{maxBytes:100,emit:x=>events.push(x)});
 log.write('raw traceback excluded from terminal\n');log.write('[PC Voice Agent] {"stage":"tool.started"}\n');
 log.write('x'.repeat(250)+'\n');log.close();
 assert.equal(events.length,1);for(const file of ['backend.log','backend.log.1'])assert(fs.statSync(path.join(dir,file)).size<=100);
 console.log('Bounded backend log rotation and structured terminal forwarding passed.');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
