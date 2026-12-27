// Interpret bounded local error diagnostics without publishing server-echoed input.
function isContextOverflow(diagnostic){
 const text=String(diagnostic?.message||'').slice(0,800);
 return /exceed_context_size_error|(?:input|prompt|request)[\s\S]{0,120}(?:exceeds?|too long|larger than)[\s\S]{0,120}(?:context|window)|context (?:length|size) (?:exceeded|overflow)/i.test(text);
}
function guardStatus(numCtx){return {strategy:'server_no_truncation_requested',truncate:false,shift:false,requested_context_tokens:numCtx,enforcement_verified:false,note:'Installed Ollama support is not probed; successful output does not prove complete context retention.'};}
module.exports={isContextOverflow,guardStatus};
