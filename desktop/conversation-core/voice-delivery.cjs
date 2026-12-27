const { refineVoiceTranscript, chunkTextForStreamingTTS, VoiceBargeInController } = require('../transcript-refiner.cjs');
// Voice Delivery & Dual-Mode Voice Engine (Async Voice Notes + Live Interactive Voice Call)
// Ensures any reply from ChatGPT, Gemini, or Local Ollama can be spoken naturally by TTS
// without reading raw URLs, markdown tables, code fences, or citation brackets aloud.

let buildVoiceCallFollowupCue;
try{
 ({buildVoiceCallFollowupCue}=require('./unified-umbrella.cjs'));
}catch{
 buildVoiceCallFollowupCue=({stage='',details='',isInitialAck=false}={})=>isInitialAck?"Okay, let me think about that for a moment...":`Working on ${stage||details||'your request'}...`;
}

const VOICE_CALL_DELIVERY_POLICY=`\n\nLive Voice Call Delivery Policy:
- This turn is in an active real-time voice conversation. Write your reply so it sounds natural, warm, and clear when spoken aloud.
- Lead directly with the answer in 1–3 concise, conversational sentences (unless the user explicitly asks for a deep or step-by-step walkthrough).
- Preserve all facts, constraints, and corrections from the user's instruction (whether short or long/multi-part), and state clearly what was found or completed.
- Do not include raw URLs, markdown pipe tables, or long bullet lists in voice-call replies; summarize key facts in natural spoken English.`;

const VOICE_NOTE_DELIVERY_POLICY=`\n\nVoice Note Delivery Policy:
- The user sent a recorded voice message (Category 1: Text Chat & Voice Note). Provide a clear, detailed, well-structured, and connected written reply in chat (with headings, lists, or tables where helpful); automatic speech is off for voice notes.`;

const PRE_THINKING_CUES={
 search:[
  'Good question—let me search and check the latest details for you.',
  'Okay, let me look that up online and get you the exact answer.',
  'Let me search the latest information on that right now.',
  'Hold on a second, let me check the latest sources for you.'
 ],
 brainstorm:[
  'Nice idea—let me think through how we can make that work.',
  'That sounds like a great concept. Let me think about the best approach.',
  'Interesting idea! Let me think that through for you now.'
 ],
 project:[
  'Okay, let me check our conversation and project details for you.',
  'Got it, let me review our current plan and give you an update.',
  'Let me check what we have on record for your project right now.'
 ],
 general:[
  'Okay, let me think about that for a moment.',
  'Good question, let me put that together for you now.',
  'Alright, let me think that through and tell you now.',
  'Got it—let me check on that for you.'
 ]
};

function selectVoicePreCue(text='',{willSearch=false,turnIndex=0}={}){
 const clean=String(text||'').trim();
 if(!clean)return PRE_THINKING_CUES.general[0];
 const hash=clean.split('').reduce((acc,ch)=>((acc*31)+ch.charCodeAt(0))>>>0,turnIndex||0);
 if(willSearch||/\b(search|online|latest|newest|2026|release|news|current)\b/i.test(clean)){
  const list=PRE_THINKING_CUES.search;
  return list[hash%list.length];
 }
 if(/\b(what\s+if\s+we|what\s+about\s+if\s+we|making\s+a|make\s+a|build\s+a|design\s+a|idea|possible)\b/i.test(clean)){
  const list=PRE_THINKING_CUES.brainstorm;
  return list[hash%list.length];
 }
 if(/\b(my\s+project|our\s+project|willow\s+notes|budget|deadline|our\s+plan|progress)\b/i.test(clean)){
  const list=PRE_THINKING_CUES.project;
  return list[hash%list.length];
 }
 const list=PRE_THINKING_CUES.general;
 return list[hash%list.length];
}

function stripMarkdownForSpeech(text=''){
 let s=String(text||'');
 s=s.replace(/```[\s\S]*?```/g,' Here is the code example shown on your screen. ');
 s=s.replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:)[^)]+\)/gi,'$1');
 s=s.replace(/https?:\/\/[^\s)>\]]+/gi,'');
 s=s.replace(/\(\s*(?:[a-z0-9-]+\.)+[a-z]{2,}\s*\)/gi,'');
 s=s.replace(/\[\d+\]/g,'');
 s=s.replace(/^\s*\|[\s|:-]*$/gm,'');
 s=s.replace(/\|/g,', ');
 s=s.replace(/^\s*#{1,6}\s+([^\n]+)/gm,'$1.');
 s=s.replace(/^\s*>\s+/gm,'');
 s=s.replace(/\*\*([^*]+)\*\*/g,'$1');
 s=s.replace(/\*([^*]+)\*/g,'$1');
 s=s.replace(/`([^`]+)`/g,'$1');
 s=s.replace(/^\s*[-*•]\s+/gm,'');
 s=s.replace(/\.\.+/g,'.').replace(/\s+,/g,',').replace(/,{2,}/g,',').replace(/\n{2,}/g,' ').replace(/\n/g,' ').replace(/\s{2,}/g,' ').trim();
 return s;
}

function toSpokenSummary(text='',{maxSentences=4,maxChars=520}={}){
 const cleaned=stripMarkdownForSpeech(text);
 if(!cleaned)return '';
 const sentences=cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
 const picked=[];
 let total=0;
 for(const raw of sentences){
  const seg=raw.trim();
  if(!seg)continue;
  if(picked.length>=maxSentences||(total+seg.length>maxChars&&picked.length>0))break;
  picked.push(seg);
  total+=seg.length+1;
 }
 const joined=(picked.length?picked.join(' '):cleaned).trim();
 return joined.length>maxChars?joined.slice(0,maxChars-1).trimEnd()+'.':joined;
}

function voiceSearchProgressCue(query=''){
 const clean=String(query||'').replace(/\b(2025|2026|official|release|documentation|docs|announcement)\b/gi,'').replace(/\s{2,}/g,' ').trim();
 if(!clean)return 'Checking the latest verified details online for you...';
 return `Checking the latest verified details on ${clean.slice(0,70)}...`;
}

module.exports={
 VOICE_CALL_DELIVERY_POLICY,
 VOICE_NOTE_DELIVERY_POLICY,
 PRE_THINKING_CUES,
 selectVoicePreCue,
 stripMarkdownForSpeech,
 toSpokenSummary,
 voiceSearchProgressCue,
 buildVoiceCallFollowupCue,
 refineVoiceTranscript,
 chunkTextForStreamingTTS,
 VoiceBargeInController
};
