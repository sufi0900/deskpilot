// Use the system-aware Chromium stack for Gemini; keep loopback Ollama on Node.
// v1.0.0 Phase 4: Includes resilient retry & normalization for ECONNRESET (-4077) and DOMException TimeoutError (code 23 / REQUEST_TIMEOUT).

function normalizeTransportError(err) {
 const code = String(err?.code ?? err?.cause?.code ?? "");
 const name = String(err?.name ?? "");
 const msg = String(err?.message ?? "");
 if (code === "23" || name === "TimeoutError" || /REQUEST_TIMEOUT|timed?\s*out|aborted\s+due\s+to\s+timeout/i.test(code + " " + name + " " + msg)) {
  return { normalizedCode: "REQUEST_TIMEOUT", retryable: true, originalCode: code || "23", message: msg || "Request timed out" };
 }
 if (code === "ECONNRESET" || /ECONNRESET|socket\s+hang\s+up|fetch\s+failed/i.test(code + " " + msg)) {
  return { normalizedCode: "ECONNRESET", retryable: true, originalCode: code || "ECONNRESET", message: msg || "Connection reset by peer" };
 }
 return { normalizedCode: code || "TRANSPORT_ERROR", retryable: false, originalCode: code, message: msg };
}

async function executeResilientTransportCall(fn, { maxRetries = 2, retryDelayMs = 15 } = {}) {
 let attempts = 0;
 let lastError = null;
 let recoveredFrom = null;
 while (attempts <= maxRetries) {
  attempts++;
  try {
   const response = await fn(attempts);
   return { ok: true, response, attempts, recoveredFromError: recoveredFrom };
  } catch (err) {
   lastError = err;
   const info = normalizeTransportError(err);
   if (!info.retryable || attempts > maxRetries) {
    const wrapped = new Error(`${info.normalizedCode}: ${info.message}`);
    wrapped.code = info.normalizedCode;
    wrapped.originalCode = info.originalCode;
    wrapped.attempts = attempts;
    throw wrapped;
   }
   recoveredFrom = info.normalizedCode;
   if (retryDelayMs > 0) {
    await new Promise(r => setTimeout(r, retryDelayMs));
   }
  }
 }
 throw lastError;
}

function textTransport({nodeFetch=fetch,chromiumFetch,maxRetries=2}){
 return async (input,options)=>{
  const url=new URL(String(input));
  if(url.protocol==='https:'&&url.hostname==='generativelanguage.googleapis.com'&&url.port===''){
   if(typeof chromiumFetch!=='function')throw Error('Chromium transport unavailable');
   return chromiumFetch(input,{...options,credentials:'omit',redirect:'error'});
  }
  const res = await executeResilientTransportCall(()=>nodeFetch(input,options),{maxRetries,retryDelayMs:5});
  return res.response;
 };
}
module.exports={textTransport,normalizeTransportError,executeResilientTransportCall};
