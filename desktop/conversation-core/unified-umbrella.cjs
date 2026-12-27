// Unified Three-Input Conversation & Task Umbrella (CP5f — Release 0.35.92)
// Defines shared policy for Text Chat ('text'), Voice Note ('voice_note' via Mic icon), and Live Voice Call ('voice_call' via Call icon)
// under a common policy contract; this module does not unify storage or execution pipelines, while separating ONLY
// the output delivery format into Two Categories:
//   Category 1 ('written_structured'): Text Chat + Voice Note -> Detailed, structured, connected written replies (silent).
//   Category 2 ('spoken_conversational'): Live 1-to-1 Voice Call -> Vocal-friendly, natural spoken replies + live progress follow-ups.

const INPUT_CATEGORIES={
 text:'written_structured',
 voice_note:'written_structured',
 voice_call:'spoken_conversational'
};

function normalizeModality(modality='text',responseMode=''){
 if(responseMode==='voice_call'||modality==='voice_call')return 'voice_call';
 if(modality==='voice_note'||responseMode==='voice_note')return 'voice_note';
 return 'text';
}

function classifyInputCategory(modality='text',responseMode=''){
 const m=normalizeModality(modality,responseMode);
 return INPUT_CATEGORIES[m]||'written_structured';
}

const UNIFIED_UMBRELLA_CORE=`\n\nUnified Three-Input Intelligence & Task Umbrella:
- Input Parity (Text Chat, Voice Note, and Live Voice Call): Whether the user's message arrives via typed Text Chat, a recorded Voice Note (short or long multi-part), or a live 1-to-1 Voice Call (short question or long, detailed instruction), apply the same requirements for reasoning quality, factual accuracy, verified research and preservation of user constraints. Use only context and tools actually supplied; the input category does not create capabilities or permissions.
- Long & Detailed Instruction Comprehension: When the user provides a long, multi-part, or detailed instruction in any of the three inputs, preserve every constraint, negation ("do not..."), file path, budget, deadline, and later correction within the instruction. If the user revises a detail later in the same instruction or conversation (e.g., changing a deadline from Friday to Monday), always honor the latest correction.
- Mid-Conversation & Cross-Mode Continuity: Users can switch freely between Text Chat, Voice Notes, and a Live Voice Call within an ongoing project conversation. Use the earlier messages actually provided as context. If older project details are unavailable, ask rather than invent them. A transferred copy is not proof that complete archives or pending tasks were restored.`;

const WRITTEN_CATEGORY_DELIVERY_POLICY=`\n\nCategory 1 Delivery Policy (Text Chat & Voice Note — Written Structured Response):
- This turn comes from Text Chat or a transcribed Voice Note (the user is viewing the screen, with automatic speech off).
- Provide a clear, connected, well-structured written response matched to the complexity of the request—using headings, bullet points, compact comparison tables, code blocks, and clickable source links when helpful, while keeping simple social turns brief and natural.`;

const SPOKEN_CALL_CATEGORY_DELIVERY_POLICY=`\n\nCategory 2 Delivery Policy (Live 1-to-1 Voice Call — Vocal-Friendly Spoken Response):
- This turn is inside an active 1-to-1 Voice Call. Keep full reasoning, research, and task-execution power, but format your reply so it sounds natural, warm, and effortless when spoken aloud to the listener.
- Speak in clear, conversational sentences and paragraphs. Do NOT use Markdown headings (#), bold/italic markers (**), pipe tables (|), emoji, or raw URLs in the spoken flow; explain comparisons, steps, or code verbally in plain spoken English.
- Preserve every requested fact, constraint, and correction accurately, and state clearly what you have completed or found.`;

function buildUnifiedUmbrellaInstructions({
 modality='text',
 responseMode='',
 includeCore=true
}={}){
 const effectiveModality=normalizeModality(modality,responseMode);
 const category=classifyInputCategory(effectiveModality,responseMode);
 const core=includeCore?UNIFIED_UMBRELLA_CORE:'';
 const delivery=category==='spoken_conversational'
  ?SPOKEN_CALL_CATEGORY_DELIVERY_POLICY
  :WRITTEN_CATEGORY_DELIVERY_POLICY;
 return {
  modality:effectiveModality,
  category,
  instructions:core+delivery
 };
}

function normalizeSessionHistoryMessages(messages=[],maxTurns=40){
 if(!Array.isArray(messages))return [];
 const out=[];
 for(const m of messages.slice(-maxTurns)){
  if(!m||!['user','assistant'].includes(m.role))continue;
  const content=typeof m.content==='string'?m.content:typeof m.text==='string'?m.text:'';
  if(!content.trim())continue;
  if(content.length>16000)throw Error('HISTORY_MESSAGE_TOO_LARGE: A history message exceeds the input limit.');out.push({role:m.role,content});
 }
 const firstUser=out.findIndex(x=>x.role==='user');
 return firstUser>0?out.slice(firstUser):firstUser===0?out:[];
}

function formatRecentHistoryForSession(messages=[],maxChars=11500){
 const rows=normalizeSessionHistoryMessages(messages,40);const selected=[];let size=0;
 for(let i=rows.length-1;i>=0;i--){const line=`${rows[i].role==='user'?'User':'Assistant'}: ${rows[i].content}`;if(size+line.length+1>maxChars)break;selected.unshift(line);size+=line.length+1;}
 return selected.join('\n');
}
function buildVoiceCallFollowupCue({stage='',isInitialAck=false}={}){
 if(isInitialAck)return 'Your request is still processing. I will let you know when there is a result.';
 const s=String(stage).toLowerCase();
 if(s.includes('search'))return 'The search stage is in progress. I do not have a verified answer yet.';
 if(s.includes('tool')||s.includes('task'))return 'A tool step is being processed. I will report its result when available.';
 if(s.includes('prepar')||s.includes('final'))return 'The system is preparing a reply.';
 return 'Your request is still processing.';
}

module.exports={
 INPUT_CATEGORIES,
 UNIFIED_UMBRELLA_CORE,
 WRITTEN_CATEGORY_DELIVERY_POLICY,
 SPOKEN_CALL_CATEGORY_DELIVERY_POLICY,
 normalizeModality,
 classifyInputCategory,
 buildUnifiedUmbrellaInstructions,
 normalizeSessionHistoryMessages,
 formatRecentHistoryForSession,
 buildVoiceCallFollowupCue
};
