export function pcmWave(chunks,total){
 if(!Number.isInteger(total)||total<1||total>880000)throw Error('Preview audio limit reached.');
 const bytes=new Uint8Array(44+total*2),view=new DataView(bytes.buffer);
 const ascii=(n,s)=>{for(let i=0;i<s.length;i++)bytes[n+i]=s.charCodeAt(i);};
 ascii(0,'RIFF');view.setUint32(4,36+total*2,true);ascii(8,'WAVE');ascii(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);ascii(36,'data');view.setUint32(40,total*2,true);
 let offset=44;for(const chunk of chunks){bytes.set(new Uint8Array(chunk),offset);offset+=chunk.byteLength;}if(offset!==bytes.length)throw Error('Incomplete preview audio.');return Array.from(bytes);
}
