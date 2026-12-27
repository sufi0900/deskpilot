import pytest
from agent import web_research

class Provider:
    async def access(self): return 'fixture-token'

@pytest.mark.asyncio
async def test_research_is_stateless_and_collects_sources(monkeypatch):
    class Response:
        status_code=200
        def json(self): return {'status':'completed','output':[{'type':'web_search_call'},{'type':'message','content':[{'type':'output_text','text':'A sourced answer','annotations':[{'type':'url_citation','url':'https://example.com','title':'Example'}]}]}]}
    class Client:
        def __init__(self,**kw): pass
        async def __aenter__(self): return self
        async def __aexit__(self,*args): pass
        async def post(self,url,headers,json):
            assert json['store'] is False
            assert json['tools'][0]['type']=='web_search'
            return Response()
    monkeypatch.setattr(web_research.httpx,'AsyncClient',Client)
    result=await web_research.gather(Provider(),'fixture-model','What changed?')
    assert result['web_search_calls']==1
    assert result['citations'][0]['url']=='https://example.com'

@pytest.mark.asyncio
async def test_research_rejects_missing_configuration():
    with pytest.raises(ValueError,match='RESEARCH_MODEL_REQUIRED'):
        await web_research.gather(Provider(),None,'Question')
