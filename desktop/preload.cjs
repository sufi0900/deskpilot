const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('agent',{call:(method,path,body)=>ipcRenderer.invoke('agent-call',method,path,body).catch(err=>{const raw=String(err?.message||err||'Request failed');const cleaned=raw.replace(/^Error invoking remote method '[^']+':\s*(?:[A-Za-z]+Error:\s*)?/i,'').trim();throw Error(cleaned||raw);}),geminiAudio:bytes=>ipcRenderer.send('gemini-audio',bytes),onGemini:callback=>{const listener=(_event,value)=>callback(value);ipcRenderer.on('gemini-event',listener);return ()=>ipcRenderer.removeListener('gemini-event',listener);}});

// Isolated preload only. No socket API or API key is exposed to page JavaScript.
const voiceSockets=new Map();
function allowedVoiceURL(value){try{const u=new URL(value);return u.protocol==='wss:'&&u.hostname==='generativelanguage.googleapis.com'&&!u.port&&!u.username&&!u.password&&!u.hash&&u.pathname==='/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'&&[...u.searchParams.keys()].length===1&&u.searchParams.has('key')&&/^[^\s]{20,300}$/.test(u.searchParams.get('key'));}catch{return false;}}
ipcRenderer.on('voice-socket-command',(_event,p)=>{
 if(!p||!/^[a-f0-9]{32}$/.test(p.id||''))return;
 const report=(type,extra={})=>ipcRenderer.send('voice-socket-event',{id:p.id,type,...extra});
 if(p.action==='open'){
  if(voiceSockets.size>=3||voiceSockets.has(p.id)||!allowedVoiceURL(p.url)){report('error');return;}
  try{const socket=new WebSocket(p.url);const row={socket,timer:null};voiceSockets.set(p.id,row);
   socket.addEventListener('open',()=>report('open',{bufferedAmount:socket.bufferedAmount}));
   socket.addEventListener('message',async e=>{try{const data=typeof e.data==='string'?e.data:await e.data.text();if(data.length>4000000){socket.close();report('error');return;}report('message',{data,bufferedAmount:socket.bufferedAmount});}catch{report('error');}});
   socket.addEventListener('error',()=>report('error'));
   socket.addEventListener('close',e=>{clearInterval(row.timer);voiceSockets.delete(p.id);report('close',{code:e.code});});
   row.timer=setInterval(()=>{if(socket.bufferedAmount)report('buffer',{bufferedAmount:socket.bufferedAmount});},100);
  }catch{report('error');}
 }else{
  const row=voiceSockets.get(p.id);if(!row)return;
  if(p.action==='close'){clearInterval(row.timer);voiceSockets.delete(p.id);row.socket.close();}
  else if(p.action==='send'&&typeof p.data==='string'&&p.data.length<=3000000){try{row.socket.send(p.data);report('buffer',{bufferedAmount:row.socket.bufferedAmount});}catch{report('error');}}
 }
});
