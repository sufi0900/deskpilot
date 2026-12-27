// Recognition text is evidence, not a licence to guess names, homophones or paths.
// Improve the audio/recognizer upstream; ask about ambiguity rather than silently
// changing the user's instruction based on a different conversation's vocabulary.
function normalizeVoiceTranscript(text=''){
 return {text:typeof text==='string'?text:'',original_text:text,corrected:false,corrections:[]};
}
module.exports={normalizeVoiceTranscript};
