import unittest
from evaluation.web_search_chatgpt import normalize, probe
class SearchEvidence(unittest.TestCase):
    def test_requires_actual_search(self):
        r=normalize({'status':'completed','output':[{'type':'message','content':[{'type':'output_text','text':'I searched'}]}]})
        self.assertFalse(r['search_observed'])
    def test_citations_and_search(self):
        r=normalize({'status':'completed','output':[{'type':'web_search_call','status':'completed'},{'type':'message','content':[{'type':'output_text','text':'MCP tools','annotations':[{'type':'url_citation','url':'https://modelcontextprotocol.io/','start_index':0,'end_index':9}]}]}]})
        self.assertTrue(r['search_observed']);self.assertEqual(len(r['citations']),1)
    def test_reject_pc_tools(self):
        with self.assertRaisesRegex(ValueError,'UNEXPECTED_TOOL_OUTPUT'):normalize({'output':[{'type':'function_call'}]})
    def test_invalid_citation(self):
        r=normalize({'output':[{'type':'message','content':[{'type':'output_text','text':'MCP','annotations':[{'type':'url_citation','url':'javascript:bad','start_index':0,'end_index':3}]}]}]})
        self.assertEqual(r['citations'],[])
class StreamFailures(unittest.IsolatedAsyncioTestCase):
    async def test_no_terminal_is_not_success(self):
        class Provider:
            def status(self):return {'connected':True}
            async def models(self):return {'models':[{'slug':'test-model'}]}
            async def access(self):return 'synthetic-secret'
        class Response:
            status_code=200
            async def __aenter__(self):return self
            async def __aexit__(self,*args):pass
            async def aiter_lines(self):
                yield 'data: {"type":"response.output_text.delta","delta":"Partial answer"}'
        calls=[]
        class Client:
            def __init__(self,**kwargs):pass
            async def __aenter__(self):return self
            async def __aexit__(self,*args):pass
            def stream(self,*args,**kwargs):calls.append(kwargs['json']);return Response()
        report=await probe(Provider(),lambda _:None,Client)
        self.assertEqual(report['error_code'],'CHATGPT_MISSING_COMPLETION')
        self.assertEqual(report['partial_reply'],'Partial answer')
        self.assertEqual(len(calls),1)
        self.assertEqual(calls[0]['tools'],[{'type':'web_search'}])
        self.assertEqual(calls[0]['tool_choice'],'required')
        self.assertNotIn('synthetic-secret',str(report))
    async def test_http_error_is_redacted(self):
        class Provider:
            def status(self):return {'connected':True}
            async def models(self):return {'models':[{'slug':'test-model'}]}
            async def access(self):return 'synthetic-secret'
        class Response:
            status_code=400
            async def __aenter__(self):return self
            async def __aexit__(self,*args):pass
            async def aiter_bytes(self):
                yield b'{"error":{"code":"unsupported_tool","param":"tools","message":"unsupported tool synthetic-secret","private":"discard this"}}'
        class Client:
            def __init__(self,**kwargs):pass
            async def __aenter__(self):return self
            async def __aexit__(self,*args):pass
            def stream(self,*args,**kwargs):return Response()
        report=await probe(Provider(),lambda _:None,Client)
        self.assertEqual(report['error_code'],'CHATGPT_HTTP_400')
        self.assertEqual(report['provider_error']['code'],'unsupported_tool')
        self.assertEqual(report['provider_error']['param'],'tools')
        self.assertNotIn('synthetic-secret',str(report))
        self.assertNotIn('private',report['provider_error'])
if __name__=='__main__':unittest.main()
