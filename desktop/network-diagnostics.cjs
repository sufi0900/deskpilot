// Expose structural network details only: no URL, credentials or raw server body.
function networkDiagnostic(event){
 const root=event?.error||event;const chain=[];let e=root;
 for(let i=0;e&&i<4;i++,e=e.cause){
  const row={};if(/^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(e.name||''))row.type=e.name;
  if(/^[A-Z][A-Z0-9_]{0,80}$/.test(e.code||''))row.code=e.code;
  if(Number.isInteger(e.statusCode))row.httpStatus=e.statusCode;
  if(Object.keys(row).length)chain.push(row);
 }
 return {errors:chain.length?chain:[{type:'WebSocketError'}]};
}
async function decodeResponse(response){
 const raw=await response.text();let data;
 try{data=JSON.parse(raw);}catch{throw Error('Backend returned HTTP '+response.status+' with a non-JSON response. See data/backend.log for the server exception.');}
 if(!response.ok){const error=Error(typeof data.detail==='string'?data.detail:'Backend request failed (HTTP '+response.status+').');error.code=data.error_code||'REQUEST_FAILED';error.requestId=data.request_id;error.fields=data.fields;throw error;}return data;
}
module.exports={networkDiagnostic,decodeResponse};
