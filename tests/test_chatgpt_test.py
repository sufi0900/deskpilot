import pytest
from agent.chatgpt_test import validate_callback,response_body

def test_callback_binds_state_and_issued_client():
    assert validate_callback({'state':['s'],'code':['c'],'client_id':['issued']},'s')==('c','issued')
    for q in ({'state':['other'],'code':['c'],'client_id':['issued']},{'state':['s'],'code':['c'],'client_id':['dynamic_agent_client']},{'state':['s'],'error':['access_denied']},{'state':['s','s'],'code':['c'],'client_id':['issued']}):
        with pytest.raises(ValueError):validate_callback(q,'s')

def test_requests_use_subscription_streaming_contract():
    body=response_body('available-model','Hello')
    assert body['store'] is False and body['stream'] is True
    assert body['input']==[{'role':'user','content':'Hello'}]
    assert set(body)=={'model','store','stream','input'}

def test_returning_callback_can_omit_client():
    assert validate_callback({'state':['s'],'code':['c']},'s','issued')==('c','issued')
    for q in ({'state':['wrong'],'code':['c']},{'state':['s'],'code':['c'],'client_id':['other']},{'state':['s'],'code':['c'],'client_id':['issued','issued']}):
        with pytest.raises(ValueError):validate_callback(q,'s','issued')
    with pytest.raises(ValueError):validate_callback({'state':['s'],'code':['c']},'s')
