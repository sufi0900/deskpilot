import React from 'react';
export default function RecognitionBusy({label='Transcribing your recording…'}){
 return <div className="recognition-busy" role="status" aria-live="polite"><span className="recognition-spinner" aria-hidden="true"/>{label}</div>;
}
