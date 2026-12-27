"""Explicit, session-only ChatGPT-plan OAuth connection probe. No API key fallback."""
import base64,hashlib,json,secrets,time,webbrowser,uuid
from pathlib import Path
from http.server import HTTPServer,BaseHTTPRequestHandler
from urllib.parse import urlencode,urlparse,parse_qs
import httpx
try:
    import jwt
except ImportError:
    jwt = None

ISSUER='https://auth.openai.com'
RESOURCE='https://api.openai.com/v1'
SCOPES='openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'

def validate_callback(query,state,expected_client=None):
    def single(key):
        values=query.get(key,[])
        if len(values)!=1 or not values[0]:raise ValueError('Incomplete authorization callback.')
        return values[0]
    if not secrets.compare_digest(single('state'),state):raise ValueError('Authorization state mismatch.')
    if 'error' in query:raise ValueError('Authorization was declined or unavailable. No model request made.')
    client=single('client_id') if 'client_id' in query else expected_client
    if not client:raise ValueError('Registration callback did not include a client ID.')
    if expected_client and client!=expected_client:raise ValueError('Authorization client mismatch.')
    if client=='dynamic_agent_client':raise ValueError('Registration did not issue a client ID.')
    return single('code'),client

def verify_identity(tokens,client,nonce):
    key=jwt.PyJWKClient(ISSUER+'/.well-known/jwks.json').get_signing_key_from_jwt(tokens['id_token'])
    identity=jwt.decode(tokens['id_token'],key.key,algorithms=['RS256'],audience=client,issuer=ISSUER,leeway=5,options={'require':['sub','exp','iat','nonce']})
    if not secrets.compare_digest(identity['nonce'],nonce):raise ValueError('Identity nonce mismatch.')
    if 'chatgpt.tokens.use.direct' not in tokens.get('scope','').split():raise ValueError('ChatGPT plan usage permission was not granted.')
    if not tokens.get('access_token'):raise ValueError('No authorized inference credential returned.')
    return identity

def response_body(model,prompt):
    return {'model':model,'store':False,'stream':True,'input':[{'role':'user','content':prompt}]}

def run():
    hostfile=Path(__file__).resolve().parent.parent/'data'/'ChatGPTTestHost.json'
    hostfile.parent.mkdir(parents=True,exist_ok=True)
    if hostfile.exists():host=json.loads(hostfile.read_text())['host_id']
    else:
        host='urn:uuid:'+str(uuid.uuid4());hostfile.write_text(json.dumps({'host_id':host}))
    if not host.startswith(('urn:uuid:','urn:ietf:params:oauth:jwk-thumbprint:','did:key:')):
        host='urn:uuid:'+str(uuid.uuid4());hostfile.write_text(json.dumps({'host_id':host}))
    state=secrets.token_urlsafe(32);nonce=secrets.token_urlsafe(32);verifier=secrets.token_urlsafe(64)
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
    result={}
    class Callback(BaseHTTPRequestHandler):
        def log_message(self,*args):pass # Authorization codes must never enter logs.
        def do_GET(self):
            parsed=urlparse(self.path)
            if parsed.path!='/auth/callback':self.send_error(404);return
            try:
                code,client=validate_callback(parse_qs(parsed.query),state)
                result.update(code=code,client=client)
                message=b'Authorization received. Return to PowerShell for validation and the model test.'
            except ValueError:
                result['error']='Authorization callback rejected. Restart this test.'
                message=b'Authorization failed. Return to PowerShell.'
            self.send_response(200);self.send_header('Content-Type','text/plain');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(message)
    with HTTPServer(('127.0.0.1',0),Callback) as server:
        server.timeout=1;redirect=f'http://127.0.0.1:{server.server_port}/auth/callback'
        url=ISSUER+'/api/accounts/authorize?'+urlencode({'client_id':'dynamic_agent_client','agent_name_hint':'PC Voice Agent Connection Test','ext_agent_host_id':host,'response_type':'code','redirect_uri':redirect,'scope':SCOPES,'resource':RESOURCE,'state':state,'nonce':nonce,'code_challenge_method':'S256','code_challenge':challenge})
        print('Opening official OpenAI sign-in. Authorize ChatGPT plan usage if offered. No API key is used.')
        if not webbrowser.open(url):raise ValueError('Could not open the browser. Set your default browser and retry.')
        deadline=time.monotonic()+300
        while not result and time.monotonic()<deadline:server.handle_request()
    if not result:raise ValueError('Sign-in timed out. Run the test again.')
    if result.get('error'):raise ValueError(result['error'])
    with httpx.Client(timeout=30,follow_redirects=False) as http:
        response=http.post(ISSUER+'/api/accounts/oauth/token',data={'grant_type':'authorization_code','client_id':result['client'],'code':result['code'],'code_verifier':verifier,'redirect_uri':redirect,'resource':RESOURCE})
        if response.status_code!=200:raise ValueError(f'Authorization exchange failed (HTTP {response.status_code}). No credentials printed or saved.')
        tokens=response.json();verify_identity(tokens,result['client'],nonce)
        headers={'Authorization':'Bearer '+tokens['access_token']}
        response=http.get(RESOURCE+'/models',headers=headers)
        if response.status_code!=200:raise ValueError(f'Model access failed (HTTP {response.status_code}). Your account access is not confirmed.')
        models=[x for x in response.json().get('models',[]) if x.get('visibility')=='list' and isinstance(x.get('slug'),str)]
        if not models:raise ValueError('No eligible models were returned. Do not substitute a guessed model.')
        for n,m in enumerate(models,1):print(f"{n}. {m.get('display_name',m['slug'])}")
        choice=input('Choose the model number: ').strip()
        if not choice.isdecimal() or not 1<=int(choice)<=len(models):raise ValueError('Invalid model selection.')
        model=models[int(choice)-1]['slug'];prompt=input('Type a text test (Enter for a greeting): ').strip() or 'Say hello briefly in English.'
        completed=False
        with http.stream('POST',RESOURCE+'/responses',headers=headers,json=response_body(model,prompt),timeout=120) as response:
            if response.status_code!=200:raise ValueError(f'Inference failed (HTTP {response.status_code}). Access/limits need checking; no paid API fallback attempted.')
            for line in response.iter_lines():
                if not line.startswith('data: '):continue
                payload=line[6:]
                if payload=='[DONE]':continue
                event=json.loads(payload)
                if event.get('type')=='response.output_text.delta':print(event.get('delta',''),end='',flush=True)
                if event.get('type')=='response.completed':completed=event.get('response',{}).get('status')=='completed'
                if event.get('type') in ('error','response.failed','response.incomplete'):raise ValueError('Model response did not complete. No PC action performed.')
        if not completed:raise ValueError('Connection ended without verified response completion.')
        print('\nPASS: validated sign-in and completed ChatGPT-plan inference. No PC actions performed.')
    tokens.clear()
    print('Credentials were held in memory for this test only. Sign-in will be required next time.')

if __name__=='__main__':
    try:run()
    except KeyboardInterrupt:print('\nTest cancelled.')
    except Exception as e:
        # Never dump upstream payloads, JWTs, callback URLs or a traceback.
        message=str(e) if isinstance(e,ValueError) else 'Connection/identity validation failed. Check internet and account permissions, then retry.'
        print('TEST FAILED: '+message);raise SystemExit(1)
