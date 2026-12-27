import React from 'react';
export default function TaskRecord({record}){
 if(!record||record.schema_version!==1)return null;
 return <section aria-label="Durable task record" className="task-record"><h3>Recorded task state</h3>
 <p>Goal revision {record.revisions.at(-1)?.number} · {record.state}</p>
 <p>{record.progress.verified_steps} of {record.progress.total_steps} steps have recorded verification for this revision.</p>
 <p>{record.outcome.requested_satisfied?'Requested outcome verified.':'Requested outcome is not verified.'}{record.reconciliation_required?' Review uncertain effects before continuing.':''}</p>
 {record.cancellation.requested&&<p>{record.state==='cancelled'?'Task cancelled.':'Stop requested.'} Previous effects were not rolled back.</p>}
 </section>;
}
