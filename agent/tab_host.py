"""One-shot Chrome native host. No commands, shell, keys or app API token."""
import json, os, struct, sys, tempfile, time, threading, queue
from pathlib import Path

def snapshot(message):
    if not isinstance(message,dict) or not {'tabs'}<=set(message) or set(message)-{'tabs','normal_tab_count','normal_window_count','sharing','control','stream','result','browser_session_id','inventory_total','inventory_truncated','connection_id','browser_name','profile_label'} or not isinstance(message['tabs'],list) or len(message['tabs'])>500:raise ValueError('Invalid snapshot')
    rows=[]
    from urllib.parse import urlsplit,urlunsplit
    for row in message['tabs']:
        if not isinstance(row,dict) or set(row)-{'id','windowId','title','url','active','pinned','discarded','capabilities','index','window_tab_count','windowFocused','url_key'} or not {'id','windowId','title','url','active'}<=set(row):raise ValueError('Invalid tab')
        if type(row['id']) is not int or type(row['windowId']) is not int or type(row['active']) is not bool:raise ValueError('Invalid identity')
        if not isinstance(row['title'],str) or not isinstance(row['url'],str) or len(row['title'])>500 or len(row['url'])>2000:raise ValueError('Oversized tab')
        u=urlsplit(row['url'])
        if u.scheme not in ('http','https') or not u.hostname or u.username or u.password:raise ValueError('Invalid URL')
        if 'index' in row and (type(row['index']) is not int or row['index']<0 or type(row.get('window_tab_count')) is not int or row['window_tab_count']<=row['index']):raise ValueError('Invalid tab position')
        if 'windowFocused' in row and type(row['windowFocused']) is not bool:raise ValueError('Invalid focus')
        if 'url_key' in row and not __import__('re').fullmatch('[a-f0-9]{64}',row['url_key']):raise ValueError('Invalid URL identity')
        cap=row.get('capabilities')
        if cap is not None and (not isinstance(cap,dict) or len(json.dumps(cap))>2000):raise ValueError('Invalid capabilities')
        rows.append({**row,'url':urlunsplit((u.scheme,u.netloc,u.path,'',''))})
    if type(message.get('sharing',True)) is not bool:raise ValueError('Invalid sharing flag')
    if type(message.get('control',False)) is not bool:raise ValueError('Invalid control setting')
    if message.get('browser_session_id') is not None and not __import__('re').fullmatch('[a-f0-9-]{36}',str(message['browser_session_id'])):raise ValueError('Invalid browser session')
    if type(message.get('inventory_total',len(rows))) is not int or message.get('inventory_total',len(rows))<len(rows) or type(message.get('inventory_truncated',False)) is not bool:raise ValueError('Invalid inventory metadata')
    extra={}
    if message.get('connection_id'):
        if not __import__('re').fullmatch('[a-f0-9-]{36}',message['connection_id']) or not message.get('browser_session_id'):raise ValueError('Invalid connection')
        if message.get('browser_name','Chrome') not in ('Chrome','Edge','Brave'):raise ValueError('Invalid browser name')
        label=message.get('profile_label','')
        if not isinstance(label,str) or len(label)>80:raise ValueError('Invalid profile label')
        extra={'connection_id':message['connection_id'],'browser_name':message.get('browser_name','Chrome'),'profile_label':label}
    for field in ('normal_tab_count','normal_window_count'):
        if field in message:
            value=message[field]
            if type(value) is not int or value<0:raise ValueError('Invalid tab/window count')
            extra[field]=value
    return {**extra,'sharing':message.get('sharing',True),'inventory_total':message.get('inventory_total',len(rows)),'inventory_truncated':message.get('inventory_truncated',False),'browser_session_id':message.get('browser_session_id'),'updated':time.time(),'tabs':rows,'control':message.get('control',False)}

def main():
    root=Path(__file__).resolve().parents[1]/'data'
    manifest=root/'tab-host.json'
    root=Path(os.getenv('VOICE_AGENT_DATA',str(root)))
    allowed=json.loads(manifest.read_text(encoding='utf-8-sig'))['allowed_origins']
    if len(sys.argv)<2 or sys.argv[1] not in allowed:return
    if os.name=='nt':
        import msvcrt
        msvcrt.setmode(sys.stdin.fileno(),os.O_BINARY);msvcrt.setmode(sys.stdout.fileno(),os.O_BINARY)
    from chrome_control import atomic_write
    def receive():
        header=sys.stdin.buffer.read(4)
        if len(header)!=4:return None
        size=struct.unpack('=I',header)[0]
        if size>1048576:return None
        raw=sys.stdin.buffer.read(size)
        if len(raw)!=size:return None
        return json.loads(raw)
    def send(response):
        raw=json.dumps(response).encode();sys.stdout.buffer.write(struct.pack('=I',len(raw))+raw);sys.stdout.buffer.flush()
    connected_at=time.time()
    def save(message):
        data=snapshot(message)
        folder=root/'browser-connections'/data['connection_id'] if data.get('connection_id') else root
        data['connected_at']=connected_at
        atomic_write(folder/('snapshot.json' if data.get('connection_id') else 'browser-tabs.json'),data)
        result=message.get('result')
        if result is not None:
            if not isinstance(result,dict) or set(result)-{'id','ok','error','tab_id','window_id','verified','content'} or not __import__('re').fullmatch('[a-f0-9]{24}',str(result.get('id',''))) or type(result.get('ok')) is not bool:raise ValueError('Invalid result')
            if len(json.dumps(result))>260000:raise ValueError('Oversized result')
            atomic_write(folder/'chrome-result.json',result)
        return data
    try:
        first=receive()
        if first is None:return
        data=save(first);send({'ok':True})
        if not first.get('stream'):return
        inbox=queue.Queue()
        def reader():
            try:
                while True:
                    message=receive();inbox.put(message)
                    if message is None:return
            except Exception:inbox.put(None)
        threading.Thread(target=reader,daemon=True).start();sent=set()
        while True:
            try:
                message=inbox.get(timeout=.2)
                if message is None:return
                data=save(message);send({'ok':True})
            except queue.Empty:pass
            # Sharing permits bounded reads even when navigation/mutation is off.
            if first.get('stream'):
                try:
                    folder=root/'browser-connections'/data['connection_id'] if data.get('connection_id') else root
                    command=json.loads((folder/'chrome-command.json').read_text())
                    permitted=data.get('control') or command.get('kind') in ('read','observe','draft','forms','form_read','ready','discover')
                    if permitted and (not command.get('connection_id') or command['connection_id']==data.get('connection_id')) and (not command.get('browser_session_id') or command['browser_session_id']==data.get('browser_session_id')) and command.get('expires',0)>time.time() and command.get('id') not in sent:
                        sent.add(command['id']);send({'command':command})
                        if len(sent)>1000:sent={command['id']}
                except (ValueError,OSError,KeyError):pass
    except (ValueError,OSError,KeyError,TypeError):send({'ok':False})
if __name__=='__main__':main()
