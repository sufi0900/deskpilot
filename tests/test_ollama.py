import httpx,pytest
from agent.core import Engine

@pytest.mark.asyncio
@pytest.mark.parametrize('failure,expected', [('connect','Cannot connect'),('timeout','timed out'),('missing','HTTP 404'),('schema','HTTP 400'),('empty','empty or malformed')])
async def test_ollama_errors_are_actionable(tmp_path,monkeypatch,failure,expected):
    real_client=httpx.AsyncClient
    def handler(request):
        if failure=='connect':raise httpx.ConnectError('refused',request=request)
        if failure=='timeout':raise httpx.ReadTimeout('slow',request=request)
        if failure=='missing':return httpx.Response(404,json={'error':'model qwen3:8b not found'})
        if failure=='schema':return httpx.Response(400,json={'error':'unsupported schema'})
        return httpx.Response(200,json={'message':{'content':''}})
    monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:real_client(transport=httpx.MockTransport(handler),**kw))
    e=Engine(tmp_path)
    try:
        with pytest.raises(ValueError,match=expected):await e.ollama([{'role':'user','content':'hello'}],'qwen3:8b',{'type':'object'})
        assert e.history()==[]
    finally:await e.close()

@pytest.mark.asyncio
async def test_ollama_preserves_structured_request(tmp_path,monkeypatch):
    import json
    real_client=httpx.AsyncClient
    def handler(request):
        body=json.loads(request.content)
        assert body['format']=={'type':'object'}
        assert body['keep_alive']=='15m'
        assert body['think'] is False and body['stream'] is False
        assert body['model']=='qwen3:8b'
        return httpx.Response(200,json={'message':{'content':'{"reply":"Hello","steps":[]}'}})
    monkeypatch.setattr(httpx,'AsyncClient',lambda **kw:real_client(transport=httpx.MockTransport(handler),**kw))
    e=Engine(tmp_path)
    try:assert 'Hello' in await e.ollama([], 'qwen3:8b',{'type':'object'})
    finally:await e.close()
