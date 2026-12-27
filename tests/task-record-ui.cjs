const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),esbuild=require('esbuild'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const out=path.join(__dirname,'.task-record-ui.cjs');
try{
 esbuild.buildSync({entryPoints:['ui/TaskRecord.jsx'],outfile:out,bundle:true,platform:'node',external:['react']});const Card=require(out).default;
 const record={schema_version:1,revisions:[{number:2}],state:'uncertain',progress:{verified_steps:0,total_steps:1},outcome:{requested_satisfied:false},reconciliation_required:true,cancellation:{requested:true}};
 let html=renderToStaticMarkup(React.createElement(Card,{record}));assert(html.includes('not verified'));assert(html.includes('not rolled back'));assert(html.includes('Review uncertain effects'));assert(!html.includes('Requested outcome verified.'));
 record.state='running';html=renderToStaticMarkup(React.createElement(Card,{record}));assert(html.includes('Stop requested.'));assert(!html.includes('Task cancelled.'));
 record.outcome.requested_satisfied=true;record.state='succeeded';record.progress.verified_steps=1;record.reconciliation_required=false;record.cancellation.requested=false;
 html=renderToStaticMarkup(React.createElement(Card,{record}));assert(html.includes('Requested outcome verified.'));assert(!html.includes('not rolled back'));
 assert.equal(renderToStaticMarkup(React.createElement(Card,{record:null})), '');
 console.log('Task record UI: verified, uncertain and cancelled outcomes remain distinct; no false success or rollback claim.');
}finally{fs.rmSync(out,{force:true});}
