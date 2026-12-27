class PCMCapture extends AudioWorkletProcessor{
 constructor(){super();this.phase=0;this.sum=0;this.count=0;this.offset=0;this.buffer=new ArrayBuffer(3200);this.view=new DataView(this.buffer);this.energy=0;this.port.onmessage=e=>{if(e.data?.flush){if(this.offset){this.port.postMessage({pcm:this.buffer,level:0},[this.buffer]);this.buffer=new ArrayBuffer(3200);this.view=new DataView(this.buffer);this.offset=0;this.energy=0;}this.port.postMessage({flushed:true});}};} 
 process(inputs){const samples=inputs[0]?.[0];if(!samples)return true;
  for(const x of samples){this.sum+=x;this.count++;this.phase+=16000;
   if(this.phase>=sampleRate){this.phase-=sampleRate;const v=Math.max(-1,Math.min(1,this.sum/this.count));this.view.setInt16(this.offset,v<0?v*32768:v*32767,true);this.offset+=2;this.energy+=v*v;this.sum=0;this.count=0;
    if(this.offset===3200){this.port.postMessage({pcm:this.buffer,level:Math.min(1,Math.sqrt(this.energy/1600)*8)},[this.buffer]);this.buffer=new ArrayBuffer(3200);this.view=new DataView(this.buffer);this.offset=0;this.energy=0;}
   }
  }return true;
 }
}
registerProcessor('pcm-capture',PCMCapture);
