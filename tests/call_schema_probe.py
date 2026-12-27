"""Execute the shipped Turn schema and start method in isolation, without provider/network dependencies."""
import ast,asyncio
from typing import Literal
from pydantic import BaseModel,ConfigDict,Field,ValidationError
schema_tree=ast.parse(open('agent/conversation.py').read())
node=next(n for n in schema_tree.body if isinstance(n,ast.ClassDef) and n.name=='Turn')
space=dict(BaseModel=BaseModel,ConfigDict=ConfigDict,Field=Field,Literal=Literal)
exec(compile(ast.Module(body=[node],type_ignores=[]),'agent/conversation.py','exec'),space)
Turn=space['Turn'];assert Turn(text='A voice note',modality='voice_note').modality=='voice_note'
assert Turn(text='Call',response_mode='voice_call').response_mode=='voice_call'
try:Turn(text='invalid',modality='unrecognized')
except ValidationError:pass
else:raise AssertionError('Unknown modality accepted')
tree=ast.parse(open('agent/chatgpt_provider.py').read());provider=next(n for n in tree.body if isinstance(n,ast.ClassDef) and n.name=='ChatGPTProvider');start=next(n for n in provider.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='start')
methods={};exec(compile(ast.Module(body=[start],type_ignores=[]),'agent/chatgpt_provider.py','exec'),methods)
class Tools:
 def __init__(self):self.started=0
 def start(self,**kwargs):self.started+=1;return {'id':'fixture'}
class Provider:
 start=methods['start']
 def __init__(self):self.session=None;self.tools=Tools()
 async def models(self):return {'models':[{'slug':'fixed'}]}
async def check():
 p=Provider();text='  '+('Detailed context. '*400)+' Keep R:\\final\\notes.txt unchanged. Monday.  '
 await p.start('fixed',history=[{'role':'user','content':text}]);assert p.session['messages'][0]['content']==text
 empty=Provider();await empty.start('fixed',history=[],chat_memory={'recent_messages':[{'role':'user','content':'OTHER CHAT'}]});assert empty.session['messages']==[]
 q=Provider()
 try:await q.start('fixed',history=[{'role':'user','content':'x'*16001}])
 except ValueError:pass
 else:raise AssertionError('Oversized history accepted')
 assert q.tools.started==0
asyncio.run(check())
print('Isolated Python contract: voice-note/call modality validation and exact long-history seed; oversized seed rejected before tool-session creation. Full HTTP/provider runtime not exercised.')
