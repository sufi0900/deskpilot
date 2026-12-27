'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { listLiveOpenDesktopWindows } = require('./continuous-vision-engine.cjs');
const sessions = new Map();

async function recordWindows(cmd, dir, chatId) {
  const action = cmd.record_action || 'record';
  const active = sessions.get(chatId);
  const fail = summary => ({ok:false, action_performed:'record_screen',summary});
  if (process.platform !== 'win32') return fail('Windows screen recording requires a Windows desktop.');
  if (action === 'stop') {
    if (!active?.child) return fail('There is no active recording for this chat.');
    if (!active.child.stdin.destroyed) active.child.stdin.end('q\n');
    const timeout = setTimeout(() => active.child.kill(),10000);
    try { return await active.finished; } finally { clearTimeout(timeout); }
  }
  if (active) return fail('This chat already has a recording in progress.');
  const session = {};
  sessions.set(chatId, session);
  try {
    let input = 'desktop';
    if (cmd.target && cmd.target !== 'screen') {
      const hint = String(cmd.window_title || '').toLowerCase();
      const windows = await listLiveOpenDesktopWindows();
      const hits = windows.filter(w => hint && (String(w.process || '').toLowerCase() === hint || String(w.title || '').toLowerCase().includes(hint)));
      if (hits.length !== 1) return fail('A unique recording window could not be identified.');
      input = 'title='+hits[0].title;
    }
    const filename = path.basename(cmd.file_path || 'recording-'+crypto.randomUUID()+'.mp4');
    const file = path.join(dir,filename);
    const fps = Number(cmd.fps || 20);
    const args = ['-hide_banner','-loglevel','error','-n','-f','gdigrab','-framerate',String(fps),'-i',input];
    if (action !== 'start') args.push('-t',String(cmd.duration_sec || 5));
    args.push('-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-pix_fmt','yuv420p',file);
    const child = spawn('ffmpeg',args,{windowsHide:true,stdio:['pipe','ignore','pipe']});
    let diagnostic = '';
    child.stderr.on('data', chunk => { diagnostic = (diagnostic+chunk).slice(-700); });
    child.stdin.on('error',()=>{});
    session.child = child;
    session.finished = once(child,'close').then(async ([code]) => {
      if (code !== 0) return fail(diagnostic.trim() || 'FFmpeg capture failed.');
      const stat = await fs.promises.stat(file);
      if (!stat.size) return fail('Recording file is empty.');
      const hash = crypto.createHash('sha256');
      for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
      return {ok:true,action_performed:'record_screen',recording_state:action === 'start'?'stopped':'completed',
        saved_file:file,artifact:{kind:'video_mp4',format:'mp4',verified:true,path:file,filename,bytes:stat.size,sha256:hash.digest('hex')},
        summary:'Saved the recording to '+file};
    }).catch(e=>fail(e.message)).finally(()=>sessions.delete(chatId));
    if (action === 'start') {
      await once(child,'spawn');
      return await Promise.race([session.finished,new Promise(resolve=>setTimeout(()=>resolve({ok:true,action_performed:'record_screen',recording_state:'recording',summary:'FFmpeg is recording. Say “stop recording” to finalize the video.'}),600))]);
    }
    return await session.finished;
  } catch (e) { return fail(e.message); }
  finally { if (!session.finished) sessions.delete(chatId); }
}
module.exports = { recordWindows };
