"""Inspect a shipped baseline without reading owner data or importing the agent."""
import argparse, ast, hashlib, json, re, sqlite3, zipfile
from pathlib import Path, PurePosixPath

def digest(data): return hashlib.sha256(data).hexdigest()
def entries(archive):
    with zipfile.ZipFile(archive) as z:
        result={}
        for info in z.infolist():
            n=PurePosixPath(info.filename)
            if info.is_dir(): continue
            if n.is_absolute() or '..' in n.parts or '\\' in info.filename: raise ValueError('Unsafe archive path')
            if n.parts[0] in {'data','models','.venv','node_modules'}: raise ValueError('Private/runtime directory in baseline')
            if info.filename in result: raise ValueError('Duplicate archive path')
            result[info.filename]=z.read(info)
        return result

def literal(node, env):
    if isinstance(node,ast.Constant) and isinstance(node.value,str): return node.value
    if isinstance(node,ast.Name) and node.id in env:return env[node.id]
    if isinstance(node,ast.BinOp) and isinstance(node.op,ast.Add): return literal(node.left,env)+literal(node.right,env)
    raise ValueError('Nonliteral SQL')

def schema(files):
    sql={};unresolved=[]
    def walk(node,env,source):
        if isinstance(node,ast.For) and isinstance(node.target,ast.Name) and isinstance(node.iter,(ast.Tuple,ast.List)):
            try: values=[literal(x,env) for x in node.iter.elts]
            except ValueError: values=[]
            if values:
                for value in values:
                    for child in node.body:walk(child,{**env,node.target.id:value},source)
                return
        if isinstance(node,ast.Call) and isinstance(node.func,ast.Attribute) and node.func.attr=='execute' and node.args:
            try:
                text=literal(node.args[0],env)
                if text.upper().startswith('CREATE TABLE'):sql[text]=source
            except ValueError:
                text=ast.get_source_segment(files[source].decode(),node.args[0]) or ''
                if 'CREATE TABLE' in text:unresolved.append({'source':source,'line':node.lineno})
        for child in ast.iter_child_nodes(node):walk(child,env,source)
    for source,data in files.items():
        if source.startswith('agent/') and source.endswith('.py'):walk(ast.parse(data),{},source)
    db=sqlite3.connect(':memory:')
    for statement in sorted(sql):db.execute(re.sub(r'^CREATE TABLE (?!IF NOT EXISTS)', 'CREATE TABLE IF NOT EXISTS ', statement, flags=re.I))
    tables=[{'name':name,'sql':text,'columns':[dict(zip(['cid','name','type','notnull','default','pk'],row)) for row in db.execute('PRAGMA table_info("'+name+'")')]} for name,text in db.execute("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name")]
    db.close();return {'basis':'Static literal CREATE TABLE declarations executed only in temporary memory; not an owner database dump or full migration audit.','tables':tables,'unresolved':unresolved,'declarations':[{'sql':s,'source':src} for s,src in sorted(sql.items())]}

def capture(archive,out):
    out=Path(out)
    if out.exists() and any((out/n).exists() for n in ['manifest.json','schema.json','inventory.json']):raise ValueError('Baseline records already exist; use a new output directory')
    files=entries(archive);package=json.loads(files['package.json']);ledger=json.loads(files['project-docs/project-ledger.json']);out=Path(out);out.mkdir(parents=True,exist_ok=True)
    manifest={'release':package['version'],'archive_sha256':digest(Path(archive).read_bytes()),'files':{n:{'sha256':digest(b),'bytes':len(b)} for n,b in sorted(files.items())}}
    (out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    (out/'schema.json').write_text(json.dumps(schema(files),indent=2)+'\n')
    inventory={'baseline_release':package['version'],'embedded_release_manifest':{'declared_release':json.loads(files.get('RELEASE-MANIFEST.json',b'{}')).get('release'),'matches_package':json.loads(files.get('RELEASE-MANIFEST.json',b'{}')).get('release')==package['version'],'authority':'Fresh baseline manifest hashes actual archive bytes; embedded legacy manifest is not trusted'},'dependencies':package.get('dependencies',{}),'devDependencies':package.get('devDependencies',{}),'python_requirements':files['requirements.txt'].decode().splitlines(),'voice_requirements':files['requirements-voice.txt'].decode().splitlines(),'configuration':{'declared_defaults_source':'ui/voice-policy.js','declared_defaults_literal':re.search(r'export const DEFAULT_CONFIG=(.*);',files['ui/voice-policy.js'].decode().splitlines()[1]).group(1),'declared_defaults_sha256':digest(files['ui/voice-policy.js']),'owner_saved_selection':'not_observed','effective_provider_model':'not_observed','credentials':'never collected','runtime_data':'excluded; preserve owner data separately before rollback'},'issues':[{'id':i['id'],'title':i['title'],'phase':i['phase'],'severity':i['severity'],'status':i['status'],'evidence':i.get('evidence','')} for i in ledger['issues']],'legacy_phases':ledger['phases'],'next_at_capture':ledger['next'],'qualification':'Source/build baseline only; not Windows/audio/browser/model acceptance'}
    (out/'inventory.json').write_text(json.dumps(inventory,indent=2)+'\n');return manifest

def verify(archive,manifest):
    files=entries(archive);m=json.loads(Path(manifest).read_text())
    if digest(Path(archive).read_bytes())!=m['archive_sha256']:raise ValueError('Archive digest mismatch')
    if set(files)!=set(m['files']):raise ValueError('File inventory mismatch')
    if any(digest(b)!=m['files'][n]['sha256'] or len(b)!=m['files'][n]['bytes'] for n,b in files.items()):raise ValueError('File digest mismatch')

def restore(archive,manifest,destination):
    verify(archive,manifest);dest=Path(destination)
    if dest.is_symlink() or dest.exists() and (not dest.is_dir() or any(dest.iterdir())):raise ValueError('Restore requires a new or empty directory; never overwrite a live installation')
    dest.mkdir(parents=True,exist_ok=True)
    for name,data in entries(archive).items():
        p=dest/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data)

def main():
    p=argparse.ArgumentParser();p.add_argument('operation',choices=['capture','verify','restore']);p.add_argument('--archive',required=True);p.add_argument('--output');p.add_argument('--manifest');p.add_argument('--destination');a=p.parse_args()
    if a.operation=='capture':
        if not a.output:p.error('--output required')
        m=capture(a.archive,a.output);print('Captured',m['release'],len(m['files']),'package files')
    elif a.operation=='verify':
        if not a.manifest:p.error('--manifest required')
        verify(a.archive,a.manifest);print('Baseline integrity verified')
    else:
        if not a.manifest or not a.destination:p.error('--manifest and --destination required')
        restore(a.archive,a.manifest,a.destination);print('Restored source into empty destination; owner runtime data is not included')
if __name__=='__main__':main()
