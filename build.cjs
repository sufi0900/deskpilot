const fs=require('node:fs');
const path=require('node:path');
const version=require('./package.json').version;
const bundleStamp=path.join(__dirname,'dist','build-version.txt');
if(process.argv.includes('--if-needed') && fs.existsSync(bundleStamp) &&
   fs.existsSync(path.join(__dirname,'dist','app.js')) &&
   fs.readFileSync(bundleStamp,'utf8').trim()===version)process.exit(0);
const ledgerPath=path.join(__dirname,'project-docs','project-ledger.json');
if(fs.existsSync(ledgerPath)){
  const ledger=require(ledgerPath);
  if(ledger.release!==version)throw Error('Update project ledger for this release before building');
  require('./write-project-history.cjs')();
  if(!ledger.snapshots?.some(x=>x.release===ledger.release))throw Error('Record this release with npm run docs:snapshot before building');
}
try{
  const docs=require('./documentation.cjs');
  fs.writeFileSync('ui/documentation.generated.json',JSON.stringify(docs.catalog()));
}catch{
  if(!fs.existsSync('ui/documentation.generated.json'))fs.writeFileSync('ui/documentation.generated.json','{"items":[],"categories":[]}');
}
const esbuild=require('esbuild');fs.mkdirSync('dist',{recursive:true});esbuild.buildSync({entryPoints:['ui/app.jsx'],bundle:true,outfile:'dist/app.js',minify:true,define:{'process.env.NODE_ENV':'"production"'}});for(const f of ['index.html','style.css','pcm-worklet.js'])fs.copyFileSync('ui/'+f,'dist/'+f);

fs.writeFileSync(bundleStamp,version+'\n');
