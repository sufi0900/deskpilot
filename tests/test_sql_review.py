import json,pytest,httpx
from agent.sql_review import SQLReview

def review(tmp_path):
 p=tmp_path/'040.sql';p.write_text('select 1;')
 s=SQLReview(tmp_path,lambda name:tmp_path/name);s.configure('a'*20,'secret-token-for-test-only');s.prepare('040.sql');return s

@pytest.mark.asyncio
async def test_exact_review_execution_and_duplicate_block(tmp_path,monkeypatch):
 s=review(tmp_path);p=s.pending;seen=[];original=httpx.AsyncClient
 def handler(r):seen.append(r);assert json.loads(r.content)['query']=='select 1;';return httpx.Response(201,json={})
 monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),**kw))
 assert (await s.execute(p['id'],p['sha256'],p['project']))['status']=='completed'
 with pytest.raises(ValueError):await s.execute(p['id'],p['sha256'],p['project'])
 with pytest.raises(ValueError,match='already attempted'):s.prepare('040.sql')
 assert len(seen)==1 and 'secret-token' not in json.dumps(s.status())

@pytest.mark.asyncio
async def test_file_change_and_project_change_reject(tmp_path):
 s=review(tmp_path);p=s.pending;(tmp_path/'040.sql').write_text('select 2;')
 with pytest.raises(ValueError,match='changed since'):await s.execute(p['id'],p['sha256'],p['project'])
 with pytest.raises(ValueError,match='review changed'):await s.execute(p['id'],p['sha256'],'b'*20)

@pytest.mark.asyncio
async def test_uncertain_response_never_replayed(tmp_path,monkeypatch):
 s=review(tmp_path);p=s.pending;original=httpx.AsyncClient
 def handler(r):raise httpx.ReadTimeout('timeout')
 monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),**kw))
 with pytest.raises(ValueError,match='uncertain'):await s.execute(p['id'],p['sha256'],p['project'])
 with pytest.raises(ValueError,match='already attempted'):s.prepare('040.sql')
