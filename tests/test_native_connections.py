import json,struct,subprocess,sys,shutil
from pathlib import Path
from agent.browser_registry import BrowserRegistry
from agent.chrome_control import ChromeControl

def test_real_native_hosts_persist_independent_profiles(tmp_path):
 agent=tmp_path/'agent';agent.mkdir();data=tmp_path/'data';data.mkdir()
 for name in ('tab_host.py','chrome_control.py'):shutil.copy(Path('agent')/name,agent/name)
 origin='chrome-extension://'+'a'*32+'/'
 (data/'tab-host.json').write_text(json.dumps({'allowed_origins':[origin]}))
 for n in (1,2):
  profile=str(n)*8+'-'+str(n)*4+'-'+str(n)*4+'-'+str(n)*4+'-'+str(n)*12;conn=('a' if n==1 else 'b')*8+'-'+('a' if n==1 else 'b')*4+'-'+('a' if n==1 else 'b')*4+'-'+('a' if n==1 else 'b')*4+'-'+('a' if n==1 else 'b')*12
  packet={'tabs':[{'id':1,'windowId':1,'title':'Gmail '+str(n),'url':'https://mail.google.com/mail/u/'+str(n),'active':True}],'control':True,'browser_session_id':profile,'connection_id':conn,'browser_name':'Chrome','profile_label':'Profile '+str(n),'result':{'id':str(n)*24,'ok':True,'verified':True}}
  raw=json.dumps(packet).encode();run=subprocess.run([sys.executable,str(agent/'tab_host.py'),origin],input=struct.pack('=I',len(raw))+raw,capture_output=True,timeout=10)
  assert run.returncode==0 and json.loads(run.stdout[4:])['ok']
  assert json.loads((data/'browser-connections'/conn/'chrome-result.json').read_text())['id']==str(n)*24
 registry=BrowserRegistry(data);rows=registry.connections();assert len(rows)==2;assert {r['tabs'][0]['title'] for r in rows}=={'Gmail 1','Gmail 2'}
 assert not (data/'browser-tabs.json').exists()

def test_switch_connection_invalidates_old_snapshots(tmp_path):
 state={'connection_id':'first','browser_session_id':'profile'};chrome=ChromeControl(tmp_path,lambda:state);chrome.check_connection();chrome.forms['old']={'tab_id':'1','at':0};chrome.refs['ref']={'tab':{'id':1}};chrome.editors['editor']={}
 state['connection_id']='second';chrome.check_connection();assert not chrome.forms and not chrome.refs and not chrome.editors

def test_native_stream_forwards_reading_with_control_off_but_not_mutation(tmp_path):
 import select,time
 from agent.chrome_control import atomic_write
 agent=tmp_path/'agent';agent.mkdir();data=tmp_path/'data';data.mkdir()
 for name in ('tab_host.py','chrome_control.py'):shutil.copy(Path('agent')/name,agent/name)
 origin='chrome-extension://'+'a'*32+'/';(data/'tab-host.json').write_text(json.dumps({'allowed_origins':[origin]}))
 cid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';profile='11111111-1111-1111-1111-111111111111'
 packet={'tabs':[],'control':False,'stream':True,'connection_id':cid,'browser_session_id':profile}
 proc=subprocess.Popen([sys.executable,str(agent/'tab_host.py'),origin],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 def receive():
  assert select.select([proc.stdout],[],[],3)[0],'native host did not return a packet'
  size=struct.unpack('=I',proc.stdout.read(4))[0];return json.loads(proc.stdout.read(size))
 try:
  raw=json.dumps(packet).encode();proc.stdin.write(struct.pack('=I',len(raw))+raw);proc.stdin.flush();assert receive()['ok']
  folder=data/'browser-connections'/cid;cmd={'id':'a'*24,'kind':'read','connection_id':cid,'browser_session_id':profile,'expires':time.time()+20}
  atomic_write(folder/'chrome-command.json',cmd);assert receive()['command']['kind']=='read'
  cmd.update(id='b'*24,kind='act');atomic_write(folder/'chrome-command.json',cmd)
  assert not select.select([proc.stdout],[],[],.5)[0],'mutation forwarded with global control off'
 finally:
  proc.terminate();proc.communicate(timeout=5)
