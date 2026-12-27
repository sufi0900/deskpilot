const crypto=require('crypto');
function validVoiceURL(value){try{const u=new URL(value);return u.protocol==='wss:'&&u.hostname==='generativelanguage.googleapis.com'&&!u.port&&!u.username&&!u.password&&!u.hash&&u.pathname==='/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'&&[...u.searchParams.keys()].length===1&&u.searchParams.has('key')&&/^[^\s]{20,300}$/.test(u.searchParams.get('key'));}catch{return false;}}
function chromiumSocket({net,ipcMain,webContents}){
 if(typeof net?.WebSocket==='function')return class ChromiumMainSocket extends net.WebSocket{static transportName='chromium-main';constructor(url){if(!validVoiceURL(url))throw Error('Invalid voice destination.');super(url);this.binaryType='blob';}};
 const sockets=new Map();
 ipcMain.on('voice-socket-event',(event,packet)=>{
  if(event.sender!==webContents||event.senderFrame!==webContents.mainFrame||!packet||typeof packet.id!=='string')return;
  const socket=sockets.get(packet.id);if(!socket)return;
  if(Number.isFinite(packet.bufferedAmount)&&packet.bufferedAmount>=0)socket.bufferedAmount=packet.bufferedAmount;
  if(packet.type==='open'){socket.readyState=1;socket.emit('open',{});}
  else if(packet.type==='message'&&typeof packet.data==='string'&&packet.data.length<=4000000)socket.emit('message',{data:packet.data});
  else if(packet.type==='error')socket.emit('error',{error:{name:'ChromiumNetworkError'}});
  else if(packet.type==='close'){socket.readyState=3;sockets.delete(packet.id);socket.emit('close',{code:Number.isInteger(packet.code)?packet.code:1006,reason:''});}
 });
 webContents.on?.('destroyed',()=>{for(const socket of sockets.values()){socket.readyState=3;socket.emit('error',{error:{name:'RendererClosed'}});}sockets.clear();});
 return class ChromiumRendererSocket{
  static transportName='chromium-renderer';
  constructor(url){if(!validVoiceURL(url))throw Error('Invalid voice destination.');if(sockets.size>=3)throw Error('Voice connection limit reached.');this.id=crypto.randomBytes(16).toString('hex');this.readyState=0;this.bufferedAmount=0;this.listeners=new Map();sockets.set(this.id,this);webContents.send('voice-socket-command',{id:this.id,action:'open',url});}
  addEventListener(name,callback){const list=this.listeners.get(name)||[];list.push(callback);this.listeners.set(name,list);}
  emit(name,event){for(const callback of this.listeners.get(name)||[])callback(event);}
  send(data){if(this.readyState!==1)throw Error('Voice socket is not open.');if(typeof data!=='string'||data.length>3000000)throw Error('Invalid voice frame.');this.bufferedAmount+=Buffer.byteLength(data);webContents.send('voice-socket-command',{id:this.id,action:'send',data});}
  close(){if(this.readyState===3)return;this.readyState=3;sockets.delete(this.id);if(!webContents.isDestroyed?.())webContents.send('voice-socket-command',{id:this.id,action:'close'});this.emit('close',{code:1000,reason:''});}
 };
}
module.exports={chromiumSocket,validVoiceURL};
