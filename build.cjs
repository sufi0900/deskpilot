const version=require('./package.json').version;
const bundleStamp=require('node:path').join(__dirname,'dist','build-version.txt');
if(process.argv.includes('--if-needed') && require('node:fs').existsSync(bundleStamp) &&
   require('node:fs').existsSync(require('node:path').join(__dirname,'dist','app.js')) &&
   require('node:fs').readFileSync(bundleStamp,'utf8').trim()===version)process.exit(0);
const ledger=require('./project-docs/project-ledger.json');if(ledger.release!==require('./package.json').version)throw Error('Update project ledger for this release before building');
require('./write-project-history.cjs')();
if(!ledger.snapshots?.some(x=>x.release===ledger.release))throw Error('Record this release with npm run docs:snapshot before building');
const docs=require('./documentation.cjs');require('fs').writeFileSync('ui/documentation.generated.json',JSON.stringify(docs.catalog()));
const esbuild=require('esbuild'),fs=require('fs');fs.mkdirSync('dist',{recursive:true});esbuild.buildSync({entryPoints:['ui/app.jsx'],bundle:true,outfile:'dist/app.js',minify:true,define:{'process.env.NODE_ENV':'"production"'}});for(const f of ['index.html','style.css','pcm-worklet.js'])fs.copyFileSync('ui/'+f,'dist/'+f);

fs.writeFileSync(bundleStamp,version+'\n');
