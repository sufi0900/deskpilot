import asyncio, json, unittest
from evaluation.answer_chatgpt import completion, run, FIXTURE, RESOURCE, safe_details
class Provider:
    def status(self):return {'connected':True,'account':'PRIVATE_ACCOUNT','tokens':'PRIVATE_TOKEN'}
    async def access(self):return 'PRIVATE_TOKEN'
    async def models(self):return {'models':[{'slug':'account-model'},{'slug':'other-model'}]}
class Response:
    status_code=200
    def __init__(self,events):self.events=events
    async def __aenter__(self):return self
    async def __aexit__(self,*a):pass
    async def aiter_lines(self):
        for event in self.events:yield 'data: '+json.dumps(event)
class Client:
    calls=[];events=None
    def __init__(self,**kw):assert kw['follow_redirects'] is False
    async def __aenter__(self):return self
    async def __aexit__(self,*a):pass
    def stream(self,method,url,**kw):
        assert method=='POST' and url==RESOURCE+'/responses'
        self.calls.append(kw['json']);assert kw['headers']['Authorization']=='Bearer PRIVATE_TOKEN'
        return Response(self.events if self.events is not None else [{'type':'response.output_text.delta','delta':'Synthetic '},{'type':'response.output_text.delta','delta':'answer.'},{'type':'response.completed','response':{'status':'completed','model':'reported-model','output':[]}}])
class DiagnosticTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):Client.calls=[];Client.events=None
    async def test_exact_messages_pinned_budget_no_credentials(self):
        checkpoints=[];report=await run(Provider(),lambda r:checkpoints.append(json.loads(json.dumps(r))),lambda _:None,client_factory=Client,all_cases=True)
        self.assertEqual(report['status'],'completed');self.assertEqual(len(Client.calls),3);self.assertEqual(report['generation_requests'],3)
        fixture=json.loads(FIXTURE.read_text())
        for body,case,row in zip(Client.calls,fixture['cases'],report['rows']):
            self.assertEqual(body['model'],'account-model');self.assertNotIn('tools',body);self.assertEqual(body['instructions'],case['messages'][0]['content']);self.assertEqual(body['input'],case['messages'][1:]);self.assertEqual(row['result']['reported_model'],'reported-model');self.assertIsNone(row['semantic_grade']);self.assertFalse(row['executed'])
        saved=json.dumps(checkpoints);self.assertNotIn('PRIVATE_TOKEN',saved);self.assertNotIn('PRIVATE_ACCOUNT',saved)
    async def test_missing_terminal_retains_partial_and_stops(self):
        Client.events=[{'type':'response.output_text.delta','delta':'Partial answer'}]
        report=await run(Provider(),lambda _:None,lambda _:None,client_factory=Client)
        self.assertEqual(report['status'],'partial');self.assertEqual(report['error_code'],'CHATGPT_MISSING_COMPLETION');self.assertEqual(len(Client.calls),1);self.assertEqual(report['rows'][0]['partial_reply'],'Partial answer')
    async def test_tool_rejected(self):
        Client.events=[{'type':'response.output_item.done','item':{'type':'function_call'}}]
        with self.assertRaisesRegex(ValueError,'UNEXPECTED_TOOL_OUTPUT'):await completion(Provider(),'account-model',[{'content':'policy'},{'role':'user','content':'question'}],lambda _:None,Client)
    async def test_missing_reported_identity_not_fabricated(self):
        Client.events=[{'type':'response.output_text.delta','delta':'Answer'},{'type':'response.completed','response':{'status':'completed'}}]
        result=await completion(Provider(),'account-model',[{'content':'p'},{'role':'user','content':'q'}],lambda _:None,Client)
        self.assertIsNone(result['reported_model']);self.assertEqual(result['identity_source'],'request_only')
    async def test_disconnected_no_inference(self):
        p=Provider();p.status=lambda:{'connected':False}
        r=await run(p,lambda _:None,lambda _:None,client_factory=Client);self.assertEqual(r['error_code'],'CHATGPT_NOT_CONNECTED');self.assertEqual(Client.calls,[])
    async def test_reply_timeout_stops(self):
        class SlowClient(Client):
            def stream(self,*a,**kw):
                class SlowResponse(Response):
                    async def aiter_lines(self):
                        await asyncio.sleep(1)
                        yield ''
                return SlowResponse([])
        r=await run(Provider(),lambda _:None,lambda _:None,reply_seconds=.001,client_factory=SlowClient)
        self.assertEqual(r['error_code'],'TIMEOUT');self.assertEqual(len(r['rows']),1)
    async def test_default_probe_is_one_request(self):
        report=await run(Provider(),lambda _:None,lambda _:None,client_factory=Client)
        self.assertEqual(report['status'],'completed');self.assertEqual(report['plan']['questions'],1);self.assertEqual(len(Client.calls),1);self.assertEqual(report['experiment'],'chatgpt-inference-probe')
    async def test_failure_evidence_is_allowlisted_and_redacted(self):
        for kind,expected in [('error','CHATGPT_PROVIDER_ERROR'),('response.failed','CHATGPT_RESPONSE_FAILED'),('response.incomplete','CHATGPT_RESPONSE_INCOMPLETE')]:
            Client.calls=[]
            error={'code':'unsupported_parameter','param':'store','type':'invalid_request_error','message':'Rejected store for owner@example.com Bearer PRIVATE_TOKEN https://private.example/path','access_token':'PRIVATE_TOKEN'}
            Client.events=[{'type':kind,'error':error,'response':{'incomplete_details':{'reason':'max_output_tokens'}},'headers':{'Authorization':'PRIVATE_TOKEN'}}]
            report=await run(Provider(),lambda _:None,lambda _:None,client_factory=Client)
            self.assertEqual(report['error_code'],expected);self.assertEqual(len(Client.calls),1)
            d=report['rows'][0]['provider_diagnostic'];self.assertEqual(d['event_type'],kind);self.assertEqual(d['provider_error']['code'],'unsupported_parameter');self.assertEqual(d['provider_error']['param'],'store');self.assertEqual(d['incomplete_details']['reason'],'max_output_tokens')
            saved=json.dumps(report);self.assertNotIn('PRIVATE_TOKEN',saved);self.assertNotIn('owner@example.com',saved);self.assertNotIn('private.example',saved);self.assertNotIn('access_token',saved)
    async def test_http_rejection_details(self):
        class HttpClient(Client):
            def stream(self,*a,**kw):
                class Rejected(Response):
                    status_code=400
                    async def aiter_bytes(self):yield b'{"error":{"code":"model_not_supported","message":"Not supported","param":"model"}}'
                return Rejected([])
        report=await run(Provider(),lambda _:None,lambda _:None,client_factory=HttpClient)
        self.assertEqual(report['error_code'],'CHATGPT_HTTP_400');self.assertEqual(report['rows'][0]['provider_diagnostic']['provider_error']['code'],'model_not_supported')
    async def test_credential_patterns_are_removed(self):
        d=safe_details({'message':'access_token=secret refresh_token="other" api_key=sk-secret email=a@b.com '+('x'*50),'unlisted':'secret'},'token')
        self.assertEqual(set(d),{'message'});self.assertNotIn('secret',d['message']);self.assertNotIn('other',d['message']);self.assertNotIn('a@b.com',d['message']);self.assertNotIn('x'*50,d['message'])
if __name__=='__main__':unittest.main()
