import React,{useEffect,useRef,useState} from 'react';
import {LocalVoiceCapture,checkLocalRecognition} from './local-voice-capture';
export default function LocalRecognitionCheck({call,device,language='en',stopSignal=0,onBusy=()=>{}}){
 const [state,setState]=useState(''),[text,setText]=useState(''),[busy,setBusy]=useState(false),[level,setLevel]=useState(0);
 const capture=useRef(null),epoch=useRef(0);
 function stop(){epoch.current++;capture.current?.cancel();capture.current=null;setBusy(false);setLevel(0);setState('Check stopped. No instruction was submitted.');onBusy(false);}
 useEffect(()=>()=>{epoch.current++;capture.current?.cancel();onBusy(false);},[]);
 useEffect(()=>{if(capture.current)stop();},[stopSignal,device,language]);
 async function check(){
  if(capture.current)return;const turn=++epoch.current;const current=()=>turn===epoch.current;
  setText('');setState('Checking local recognition');setBusy(true);onBusy(true);
  const mic=capture.current=new LocalVoiceCapture({onState:s=>{if(current())setState(s);},onLevel:v=>{if(current())setLevel(v);}});
  try{
   const result=await checkLocalRecognition({call,capture:mic,device,language,isCurrent:current,onState:s=>{if(current())setState(s);}});if(!current())return;
   if(result.status!=='recognized'){setState(result.message||'Check stopped.');return;}
   setText(result.text);setState('Recognition returned text. Check that it matches what you said.');
  }catch(e){if(current())setState(e.message||'Local recognition failed.');}
  finally{mic.cancel();if(current()){capture.current=null;setBusy(false);setLevel(0);onBusy(false);}}
 }
 return <section aria-label="Local microphone recognition check"><p>Test local recognition with one short sentence. The result appears here only; it is not sent as a chat message or task.</p><button type="button" disabled={busy} onClick={check}>Test local microphone</button>{busy&&<button type="button" className="secondary" onClick={stop}>Stop microphone check</button>}<meter min="0" max="1" value={level} aria-label="Microphone input level"/>{state&&<p role="status">{state}</p>}{text&&<label>Recognized text<textarea readOnly value={text}/></label>}</section>;
}
