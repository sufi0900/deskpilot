"""Disposable desktop-to-Python test bridge. Browser I/O is isolated and recorded."""
import asyncio
import json
import sqlite3
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from contextlib import AsyncExitStack
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.browser_control import BrowserControl
from agent.task_controller import TaskController


class Field:
    def __init__(self, page):
        self.page, self.value = page, ''
    def as_element(self):return self
    async def evaluate_handle(self,script):return SimpleNamespace(as_element=lambda:None)
    async def wait_for(self, **kwargs): pass
    async def element_handles(self): return [self]
    @property
    def first(self): return self
    async def fill(self, text):
        self.value = text
        self.page.fills.append(text)
    async def input_value(self): return self.value
    async def evaluate(self, script):
        return True if '!e.disabled' in script else self.value
    async def press(self, key, **kwargs):
        if self.page.host=='www.google.com':
            if getattr(self.page,'next_results',False):
                from urllib.parse import quote_plus
                self.page.url='https://www.google.com/search?q='+quote_plus(self.value)+'&manual=1'
                self.page.search_results=[{'title':'Field measurement network','url':'https://example.org/field'}]
                return
            self.page.url='https://www.google.com/sorry/index?continue=secret-fixture-token'
            raise TimeoutError('Navigation interrupted the wait')
        self.page.sent.append(self.value)
        self.value=''
        self.page.url='https://chatgpt.com/uc/fixture'
        if self.page.interrupt:
            raise TimeoutError('Dispatch navigated before the browser acknowledged it')
    async def all_text_contents(self): return list(self.page.sent)


class Page:
    def __init__(self,url):
        from urllib.parse import urlsplit
        self.url=url
        self.host=urlsplit(url).hostname
        self.field=Field(self)
        self.sent=[]
        self.fills=[]
        self.show_turn=True
        self.reply='Hello from the fixture.'
        self.interrupt=False
    def is_closed(self):return False
    async def title(self):return self.host
    def locator(self,selector):return self.field
    async def evaluate(self,*args):
        if args[0]=='() => performance.timeOrigin':return id(self)
        if len(args)>1 and args[1] is True:return {'top':0}
        if len(args)>1 and isinstance(args[1],dict) and 'text' in args[1]:
            from urllib.parse import urlsplit
            req=args[1]; count=self.sent.count(req['text']) if self.show_turn else 0
            return {'count':count,'path':urlsplit(self.url).path,'document_id':'fixture-doc',
                    'matched':count>=req.get('occurrence',0)>0,'message_id':'matching-turn',
                    'reply':self.reply,'complete':bool(self.reply),'streaming':False}
    async def bring_to_front(self):pass
    async def wait_for_function(self,script,*,timeout,polling=None,arg=None):
        if arg is None:
            if getattr(self,'no_composer',False):raise TimeoutError('No field')
            return self.field
        if self.sent.count(arg['text'])<=arg['before']:raise TimeoutError()



class FixtureBrowser(BrowserControl):
    def __init__(self,root):
        super().__init__(root)
        self.context=SimpleNamespace(pages=[])
    async def start(self,visible=True):
        return await self.list_tabs()
    async def open(self,url,visible=True):
        pg=Page(url)
        if '/search?' in url:pg.url='https://www.google.com/sorry/index?continue=secret-fixture-token'
        self.context.pages.append(pg)
        self.sync()
        self.current=next(k for k,p in self.tabs.items() if p is pg)
        return await self.observe()
    async def observe(self):
        p=self.page()
        rows=[{'rank':n,'title':'Headline '+str(n),'id':str(n),'url':'https://example.org/'+str(n)} for n in range(1,31)]
        return {'url':p.url,'title':p.host,'tab_id':self.current,'search_results':getattr(p,'search_results',[]),'ranked_stories':rows if p.host=='news.ycombinator.com' else [],'text':'Verification required' if '/sorry/' in p.url else ''}


async def local_browser(root, stack):
    """Exercise production Playwright interactions against isolated HTML served in memory."""
    from playwright.async_api import async_playwright
    from urllib.parse import urlsplit
    pw = await stack.enter_async_context(async_playwright())
    chrome = await pw.chromium.launch(channel='chrome',headless=True)
    stack.push_async_callback(chrome.close)
    context = await chrome.new_context(service_workers='block')
    allowed = {'chatgpt.com','news.ycombinator.com','www.google.com'}
    async def only_fixture(url,**kwargs):
        if urlsplit(url).hostname not in allowed: raise ValueError('Outside fixture')
        return url
    stack.enter_context(patch('agent.tools.public_url',only_fixture))
    async def serve(route):
        parts = urlsplit(route.request.url)
        if parts.hostname not in allowed: return await route.abort()
        if parts.hostname=='news.ycombinator.com':
            rows = ''.join(f'<tr class="athing" id="post{i}"><td class="rank">{i}.</td><td class="titleline"><a href="/item?id={i}">Headline {i}</a></td></tr>' for i in range(1,31))
            body = '<table>'+rows+'</table>'
        elif parts.hostname=='chatgpt.com':
            body = """<textarea aria-label="Ask ChatGPT" placeholder="Ask ChatGPT"></textarea><script>
            document.querySelector('textarea').addEventListener('keydown',e=>{
             if(e.key!=='Enter')return;
             e.preventDefault();history.replaceState({},'', '/uc/fixture');
             const m=document.createElement('article');m.dataset.turn='user';
             m.dataset.messageId=String(document.querySelectorAll('[data-turn=user]').length+1);
             m.textContent=e.target.value;document.body.append(m);e.target.value='';
             const a=document.createElement('article');a.dataset.turn='assistant';a.innerHTML='<div class="markdown"></div><button aria-label="Copy response"></button>';document.body.append(a);
             setTimeout(()=>a.querySelector('.markdown').textContent=window.fixtureReply||'Hello from the fixture.',450);
             if(window.hideTurns){m.hidden=true;a.hidden=true;}
            });</script>"""
        elif parts.path=='/search' and 'manual=1' in parts.query:
            body = '<main id="search"><a href="https://example.org/field"><h3>Field measurement network</h3></a></main>'
        elif parts.path=='/search':
            return await route.fulfill(status=302,headers={'location':'https://www.google.com/sorry/index?continue=secret-fixture-token'})
        elif parts.path.startswith('/sorry/'):
            body = '<p>Please verify you are human</p>'
        else:
            body = '<form action="/sorry/index"><input name="q"></form>'
        await route.fulfill(status=200,content_type='text/html',body=body)
    await context.route('**/*',serve)
    browser = BrowserControl(root)
    browser.context=context
    browser.visible=True
    return browser


async def main():
    with tempfile.TemporaryDirectory() as tmp, sqlite3.connect(':memory:') as db:
        async with AsyncExitStack() as stack:
            if '--chrome' not in sys.argv:
                stack.enter_context(patch('agent.chat_outcome.WAIT_SECONDS',0.55))
            browser=await local_browser(tmp,stack) if '--chrome' in sys.argv else FixtureBrowser(tmp)
            await dispatch(db,browser)


async def dispatch(db,browser):
    c=TaskController(SimpleNamespace(db=db,tools=SimpleNamespace(control=browser)))
    for line in sys.stdin:
        try:
            route,b=json.loads(line)
            if route=='/controller/start':r=c.start(b['chat_id'],b['goal'],b['request_id'])
            elif route=='/controller/context':r=c.context(b['chat_id'],b.get('query',''))
            elif route=='/controller/action':r=await c.act(b['id'],b['chat_id'],b['action_id'],b['kind'],b['args'])
            elif route=='/controller/finish':r=c.finish(b['id'],b['chat_id'],b['status'],b.get('reason',''),b.get('points'),b.get('summary'))
            elif route=='/controller/phase':r=c.phase(b['id'],b['chat_id'],b['stage'])
            elif route=='/manual':
                from urllib.parse import urlsplit,quote_plus
                page=[pg for pg in browser.context.pages if urlsplit(pg.url).hostname==b['host']][b.get('index',0)]
                if 'duplicate' in b:
                    await browser.open(page.url)
                elif 'close' in b:
                    if isinstance(browser,FixtureBrowser):
                        page.is_closed=lambda:True
                        browser.context.pages.remove(page)
                    else:await page.close()
                elif 'navigate' in b:
                    if isinstance(browser,FixtureBrowser):page.url=b['navigate']
                    else:await page.goto(b['navigate'])
                elif 'outcome' in b:
                    settings=b['outcome']
                    if isinstance(browser,FixtureBrowser):
                        page.show_turn=settings['visible']
                        page.reply=settings['reply']
                        page.interrupt=settings.get('interrupt',False)
                    else:
                        await page.evaluate("(s)=>{window.hideTurns=!s.visible;window.fixtureReply=s.reply; for(const n of document.querySelectorAll('[data-turn]'))n.hidden=!s.visible;for(const n of document.querySelectorAll('.markdown'))n.textContent=s.reply;}",settings)
                elif 'focus' in b:
                    browser.current=next(k for k,p in browser.tabs.items() if p is page)
                    if not isinstance(browser,FixtureBrowser):
                        await page.bring_to_front()
                elif 'next_results' in b:
                    if isinstance(browser,FixtureBrowser):
                        page.next_results=b['next_results']
                    else:
                        await page.locator('form').evaluate('f=>{f.action="/search";const h=document.createElement("input");h.type="hidden";h.name="manual";h.value="1";f.append(h);}')
                elif 'draft' in b:
                    await page.locator('textarea' if b['host']=='chatgpt.com' else 'input[name=q],textarea[name=q]').fill(b['draft'])
                elif b['host']=='chatgpt.com':
                    if isinstance(browser,FixtureBrowser):page.no_composer=b['hide']
                    else:await page.locator('textarea').evaluate('(e,hide)=>{e.hidden=hide}',b['hide'])
                else:
                    url='https://www.google.com/search?q='+quote_plus(b['query'])+'&manual=1&sca_esv=fixture-tracker&sxsrf=secret-fixture-token'+('x'*650)
                    if isinstance(browser,FixtureBrowser):
                        page.url=url
                        page.search_results=[{'title':'Field measurement network','url':'https://example.org/field'}]
                    else:
                        await page.goto(url)
                r={}
            elif route=='/inspect':
                if isinstance(browser,FixtureBrowser):
                    r=[{'host':p.host,'url':p.url,'value':p.field.value,'sent':p.sent,'fills':p.fills} for p in browser.context.pages]
                else:
                    from urllib.parse import urlsplit
                    r=[]
                    for page in browser.context.pages:
                        field=page.get_by_role('textbox',name='Ask ChatGPT')
                        r.append({'host':urlsplit(page.url).hostname,'url':page.url,'value':await field.input_value() if await field.count() else '',
                                  'sent':await page.locator('[data-turn="user"]').all_text_contents()})

            else:raise ValueError(route)
            print(json.dumps({'ok':r}),flush=True)
        except Exception as e:
            print(json.dumps({'error':str(e)}),flush=True)

if __name__=='__main__':asyncio.run(main())
