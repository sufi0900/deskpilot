import socket
import pytest
from agent.tools import public_url

@pytest.mark.asyncio
@pytest.mark.parametrize('url',['http://127.0.0.1','http://192.168.1.1','http://user:pass@example.com','file:///secret','https://chatgpt.com','http://example.com:1234'])
async def test_reject_destinations(url):
    with pytest.raises(ValueError):await public_url(url)

@pytest.mark.asyncio
async def test_hostname_resolving_private_rejected(monkeypatch):
    monkeypatch.setattr(socket,'getaddrinfo',lambda *a:[(2,1,6,'',('10.0.0.1',80))])
    with pytest.raises(ValueError):await public_url('https://public-looking.example')

@pytest.mark.asyncio
@pytest.mark.parametrize('url',['ChatGPT','chatgpt.com','example.com/path'])
async def test_website_names_normalised(monkeypatch,url):
    monkeypatch.setattr(socket,'getaddrinfo',lambda *a:[(2,1,6,'',('8.8.8.8',443))])
    result=await public_url(url,allow_chatgpt=True)
    assert result.startswith('https://')
