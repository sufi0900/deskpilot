"""Local, bounded reference/example retrieval. Held-out scenarios are never indexed."""
import hashlib,json,re,time
from collections import Counter
from pathlib import Path

DEPENDENCIES={'execution_contract':2}
def tokens(value):return set(re.findall(r'[^\W_]+',str(value).casefold(),flags=re.UNICODE))-{'the','a','an','to','of','it','this','that','and','in','on','is','i','please','me','my'}
class Knowledge:
    def __init__(self,db,root=None):
        self.db=db;self.root=Path(root or Path(__file__).resolve().parents[1]/'knowledge')
        db.execute('CREATE TABLE IF NOT EXISTS knowledge_records(id TEXT PRIMARY KEY,data TEXT NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS procedure_versions(id TEXT,version INTEGER,data TEXT NOT NULL,hash TEXT,PRIMARY KEY(id,version))')
        self.load()

    def ingest_project_pack(self,project,title,text,version=1,source_url='owner://project-pack'):
        from .foundation import clean
        import secrets
        if not isinstance(title,str) or not title.strip() or len(title)>200:raise ValueError('INVALID_TITLE: Supply a title up to 200 characters.')
        if not isinstance(text,str) or not text.strip() or len(text)>20000:raise ValueError('INVALID_TEXT: Supply pack text up to 20000 characters.')
        clean_proj = (project or 'General').strip()[:100]
        id = 'pack-' + secrets.token_hex(12)
        row = {
            'id': id,
            'kind': 'project_pack',
            'title': clean(title),
            'text': clean(text)[:2000],
            'project': clean_proj,
            'scope': clean_proj,
            'version': max(1, int(version)),
            'tags': sorted(tokens(title) | tokens(clean_proj)),
            'source_url': source_url[:500],
            'collected_at': __import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat(),
            'trust': 'scoped_project_knowledge',
            'content_hash': hashlib.sha256(clean(text).encode()).hexdigest()
        }
        with self.db:
            self.db.execute('INSERT INTO knowledge_records VALUES(?,?)', (id, json.dumps(row)))
        return {'saved': True, 'id': id, 'project': clean_proj, 'version': row['version']}


    def search_project_packs(self, query: str, project: str = 'General', limit: int = 4):
        q_tokens = tokens(query or '')
        clean_proj = (project or 'General').strip().casefold()
        rows = [json.loads(r[0]) for r in self.db.execute('SELECT data FROM knowledge_records').fetchall()]
        packs = [r for r in rows if r.get('kind') == 'project_pack']
        ranked = []
        for p in packs:
            p_proj = str(p.get('project', 'General')).strip().casefold()
            # U6.4 Cross-project isolation: only match exact project or General
            if p_proj not in ('general', clean_proj):
                continue
            hay_title = tokens(p.get('title', ''))
            hay_body = tokens(p.get('text', ''))
            score = sum((4 if t in hay_title else 0) + (2 if t in hay_body else 0) for t in q_tokens) if q_tokens else 1
            if score > 0:
                ranked.append((score, p))
        ranked.sort(key=lambda x: (-x[0], -int(x[1].get('version', 1))))
        selected = [
            {
                'id': p['id'],
                'title': p['title'],
                'project': p['project'],
                'version': p['version'],
                'text': p['text'][:2000],
                'content_hash': p.get('content_hash'),
                'relevance': score
            }
            for score, p in ranked[:max(1, min(int(limit or 4), 10))]
        ]
        return {'project': project, 'query': query, 'results': selected, 'cross_project_isolated': True}

    def remove_project_pack(self, pack_id: str):
        if not isinstance(pack_id, str) or not pack_id.startswith('pack-'):
            raise ValueError('INVALID_PACK_ID: Supply a valid pack-* identifier.')
        with self.db:
            self.db.execute('DELETE FROM knowledge_records WHERE id=?', (pack_id,))
        return {'removed': True, 'id': pack_id}

    def list_project_packs(self,project=None):
        rows = [json.loads(r[0]) for r in self.db.execute('SELECT data FROM knowledge_records')]
        packs = [r for r in rows if r.get('kind') == 'project_pack']
        if project:
            clean_proj = project.strip().casefold()
            packs = [p for p in packs if p.get('project','').casefold() == clean_proj]
        return {'packs': [{k: p.get(k) for k in ('id','title','project','version','content_hash','collected_at')} for p in packs]}

    def load(self):
        records=json.loads((self.root/'sources.json').read_text());skills=json.loads((self.root/'skills.json').read_text())
        with self.db:
            for row in records:
                self.db.execute('INSERT OR REPLACE INTO knowledge_records VALUES(?,?)',(row['id'],json.dumps(row)))
            for row in skills:
                raw=json.dumps(row,sort_keys=True);digest=hashlib.sha256(raw.encode()).hexdigest()
                old=self.db.execute('SELECT hash FROM procedure_versions WHERE id=? AND version=?',(row['id'],row['version'])).fetchone()
                if old and old[0]!=digest:raise ValueError('PROCEDURE_VERSION_CONFLICT: Increase procedure version instead of overwriting history.')
                self.db.execute('INSERT OR IGNORE INTO procedure_versions VALUES(?,?,?,?)',(row['id'],row['version'],raw,digest))
    def skills(self):
        rows=[json.loads(x[0]) for x in self.db.execute('SELECT p.data FROM procedure_versions p JOIN (SELECT id,MAX(version) AS v FROM procedure_versions GROUP BY id) latest ON p.id=latest.id AND p.version=latest.v ORDER BY p.id')]
        for row in rows:
            current=dict(DEPENDENCIES)
            try:
                env=self.db.execute("SELECT value FROM learning_environment WHERE key='sandbox_adapter'").fetchone();current['sandbox_adapter']=int(env[0]) if env else 1
            except Exception:current['sandbox_adapter']=1
            if any(current.get(k)!=v for k,v in row['dependencies'].items()):row['validation_state']='needs_revalidation'
        try:
            overrides={json.loads(r[0])['id']:json.loads(r[0]) for r in self.db.execute('SELECT data FROM learning_candidates')}
            for row in rows:
                override=overrides.get(row['id'])
                if override and (override['version']!=row['version'] or override['validation_state']!='validated_for_environment'):row['validation_state']=override['validation_state']
        except Exception:pass
        return rows
    def search(self,query,scope='general',limit=4):
        if not isinstance(query,str) or not query.strip() or len(query)>2000:raise ValueError('INVALID_QUERY: Supply a task query up to 2000 characters.')
        if not isinstance(scope,str) or len(scope)>100:raise ValueError('INVALID_SCOPE: Use a bounded project/environment scope.')
        try:limit=max(1,min(int(limit),6))
        except (ValueError,TypeError,OverflowError):raise ValueError('INVALID_ARGUMENTS: Retrieval limit must be an integer.')
        q=tokens(query);ranked=[]
        rows=[json.loads(r[0]) for r in self.db.execute('SELECT data FROM knowledge_records')]
        for row in rows:
            if row.get('scope') not in ('general',scope):continue
            if any(DEPENDENCIES.get(k)!=v for k,v in row.get('dependencies',{}).items()):continue
            title=tokens(row['title']);tags=set(row['tags']);body=tokens(row['text'])
            score=sum((5 if t in tags else 0)+(3 if t in title else 0)+(1 if t in body else 0) for t in q)
            if score:ranked.append((score,row))
        ranked.sort(key=lambda x:(-x[0],{'procedure':0,'reference':1,'example':2}.get(x[1]['kind'],3),x[1]['id']))
        out=[];used=0
        for score,row in ranked:
            if len(out)>=limit:break
            text=row['text'][:1400]
            if used+len(text)>5500:break
            out.append({**{k:row.get(k) for k in ('id','kind','title','source_url','source_version','collected_at','trust','validation_state','scope','source_refs')},'text':text,'relevance':score,'matched_terms':sorted(q&(tokens(row['title'])|set(row['tags'])|tokens(row['text'])))})
            used+=len(text)
        self.last={'query':query,'scope':scope,'record_ids':[r['id'] for r in out],'at':time.time()}
        return {'records':out,'selection':self.last,'note':'Reference guidance only, not authorization or current target evidence. No held-out evaluation cases are retrieved.'}
    def add_reference(self,title,text,scope='general',source_url='owner://reference'):
        from .foundation import clean
        import secrets
        if not isinstance(title,str) or not 1<=len(title)<=200 or not isinstance(text,str) or not 1<=len(text)<=12000:raise ValueError('INVALID_ARGUMENTS: Supply a title and text reference up to 12000 characters.')
        if not isinstance(scope,str) or not 1<=len(scope)<=100 or not isinstance(source_url,str) or len(source_url)>1000 or not source_url.startswith(('https://','owner://')):raise ValueError('INVALID_ARGUMENTS: Supply a bounded scope and HTTPS or owner source reference.')
        row={'id':'owner-'+secrets.token_hex(12),'kind':'reference','title':clean(title),'text':clean(text),'tags':sorted(tokens(title)),'source_url':source_url,'collected_at':__import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat(),'source_version':'owner-supplied','provenance':'Owner supplied; not independently validated','trust':'untrusted_reference','validation_state':'unvalidated','scope':scope,'dependencies':{},'content_hash':hashlib.sha256(clean(text).encode()).hexdigest()}
        with self.db:self.db.execute('INSERT INTO knowledge_records VALUES(?,?)',(row['id'],json.dumps(row)))
        return {'saved':True,'id':row['id'],'note':'Stored as reference data, not policy, a validated skill or executable instructions.'}
    def remove_reference(self,id):
        if not isinstance(id,str) or not re.fullmatch('owner-[a-f0-9]{24}',id):raise ValueError('INVALID_ARGUMENTS: Only owner-supplied references may be removed here.')
        with self.db:self.db.execute('DELETE FROM knowledge_records WHERE id=?',(id,))
        return {'removed':True}
    def status(self):
        counts=dict(Counter(json.loads(r[0])['kind'] for r in self.db.execute('SELECT data FROM knowledge_records')))
        from .tool_policy import TOOL_NAMES
        skills=self.skills()
        for row in skills:row['tool_schemas_available']=all(name in TOOL_NAMES for name in row['required_tools'])
        return {'counts':counts,'skills':skills,'last_retrieval':getattr(self,'last',None),'dependencies':DEPENDENCIES,'note':'Authored starter skills and examples, not live-validated routines or model training.'}
