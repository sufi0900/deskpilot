import {useEffect,useRef,useState} from 'react';
export function useChatHistory(call,chatId){
 const [messages,setMessages]=useState([]),[loaded,setLoaded]=useState(false),[error,setError]=useState('');const rows=useRef(messages),ready=useRef(false);rows.current=messages;
 useEffect(()=>{let alive=true;call('GET','/chat-history',{chat_id:chatId}).then(r=>{if(alive){setMessages(r.messages||[]);setLoaded(true);ready.current=true;}}).catch(e=>alive&&setError(e.message));return()=>{alive=false;if(ready.current)call('POST','/chat-history',{chat_id:chatId,messages:rows.current.slice(-100)}).catch(()=>{});};},[chatId]);
 useEffect(()=>{if(!loaded)return;const timer=setTimeout(()=>call('POST','/chat-history',{chat_id:chatId,messages:messages.slice(-100)}).then(()=>setError('')).catch(e=>setError('Chat history was not saved: '+e.message)),250);return()=>clearTimeout(timer);},[messages,loaded,chatId]);
 return {messages,setMessages,historyLoaded:loaded,historyError:error};
}
