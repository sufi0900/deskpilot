const fs=require('node:fs'),path=require('node:path');
function backendLog(data,{maxBytes=5*1024*1024,emit=line=>process.stdout.write(line+'\n')}={}){
 const file=path.join(data,'backend.log');let fd,size,pending='';
 function open(){fd=fs.openSync(file,'a');size=fs.fstatSync(fd).size;}
 function rotate(){if(fd!==undefined)fs.closeSync(fd);const previous=file+'.1';if(fs.existsSync(previous))fs.unlinkSync(previous);if(fs.existsSync(file))fs.renameSync(file,previous);open();}
 open();if(size>=maxBytes)rotate();
 return {write(chunk){const bytes=Buffer.from(chunk);for(let start=0;start<bytes.length;){if(size>=maxBytes)rotate();const count=Math.min(bytes.length-start,maxBytes-size);fs.writeSync(fd,bytes.subarray(start,start+count));size+=count;start+=count;}
  pending=(pending+bytes.toString('utf8')).slice(-65536);const lines=pending.split(/\r?\n/);pending=lines.pop();for(const line of lines)if(line.startsWith('[PC Voice Agent] {'))emit(line);
 },close(){if(fd!==undefined){fs.closeSync(fd);fd=undefined;}}};
}
module.exports={backendLog};
