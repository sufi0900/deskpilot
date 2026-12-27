import pytest
from agent.tools import Tools
from agent.contracts import Step
class Function:
 def __init__(self,fn):self.fn=fn
 def __call__(self,*a):return self.fn(*a)
class User:
 def __init__(self,rows):
  self.rows=rows;self.sent=[];self.PostMessageW=Function(self.close)
 def close(self,hwnd,msg,*a):
  self.sent.append((hwnd,msg));self.rows[:]=[r for r in self.rows if r['handle']!=hwnd];return True
@pytest.mark.asyncio
async def test_close_explorers_without_touching_other_windows(tmp_path):
 rows=[{'handle':1,'pid':10,'class_name':'CabinetWClass'},{'handle':2,'pid':20,'class_name':'CabinetWClass'},{'handle':3,'pid':30,'class_name':'Chrome_WidgetWin_1'}]
 t=Tools(tmp_path);u=User(rows);t.windows=lambda:(u,list(rows))
 result=await t.close_explorers()
 assert result['closed']==2 and result['verified'] and u.sent==[(1,16),(2,16)]
 assert rows==[{'handle':3,'pid':30,'class_name':'Chrome_WidgetWin_1'}]

@pytest.mark.asyncio
async def test_close_exact_window_without_foreground(tmp_path):
 rows=[{'handle':1,'pid':10,'class_name':'CabinetWClass'},{'handle':2,'pid':20,'class_name':'Chrome_WidgetWin_1'}]
 t=Tools(tmp_path);u=User(rows);t.windows=lambda:(u,list(rows))
 result=await t.run(Step(tool='window.close',target='hwnd:2:20'))
 assert result['closed']==1 and result['verified']
 assert u.sent==[(2,16)] and rows[0]['handle']==1
 with pytest.raises(ValueError):await t.run(Step(tool='window.close',target='hwnd:2:21'))
