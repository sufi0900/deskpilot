import asyncio,re,secrets
from html.parser import HTMLParser
from pydantic import BaseModel,ConfigDict,Field
from .contracts import Plan

class Website(BaseModel):
    model_config=ConfigDict(extra='forbid')
    title:str=Field(min_length=1,max_length=200)
    html:str=Field(min_length=100,max_length=120000)
class Check(HTMLParser):
    def __init__(self):super().__init__();self.tags=set();self.sections=0;self.external=False
    def handle_starttag(self,tag,attrs):
        self.tags.add(tag);self.sections+=tag in ('section','article');a=dict(attrs)
        if tag=='script' and a.get('src'):self.external=True
        if tag=='link' and a.get('rel')=='stylesheet' and a.get('href'):self.external=True

def validate_html(html):
    c=Check();c.feed(html)
    if not {'html','head','body','title'}.issubset(c.tags):raise ValueError('Website needs complete HTML, head, title and body elements.')
    if c.sections<3:raise ValueError('Website needs at least three substantive sections; a cube-only demo is not a portfolio.')
    if c.external:raise ValueError('This draft mode requires self-contained styles/scripts without external dependencies.')
    if re.search(r'\bTHREE\s*\.',html):raise ValueError('Three.js dependency is not supported in self-contained draft mode. Use CSS 3D transforms or native canvas.')
    return ['Complete document elements','At least three sections','No external script/style dependency','No unresolved Three.js reference']

async def prepare_code(engine,text,model):
    if engine.planning or (engine.runner and not engine.runner.done()):raise ValueError('Finish or stop the active task first.')
    engine.planning=True;engine.planner=asyncio.current_task()
    try:
        messages=[{'role':'system','content':'You are a website developer, separate from the concise voice assistant. Return JSON title and html matching schema. Build a complete self-contained HTML portfolio with embedded CSS/JS, responsive navigation and at least three substantive sections. For 3D use CSS transforms or native canvas, no Three.js or external dependencies. Include accessible controls, reduced-motion handling and a useful mobile layout. Use clearly labeled sample content; do not invent owner achievements. Code may be long; do not replace the site with a cube demo. Do not execute anything.'},{'role':'user','content':text}]
        for attempt in range(2):
            draft=Website.model_validate_json(await engine.model_call(messages,model,Website.model_json_schema()))
            try:checks=validate_html(draft.html);break
            except ValueError as e:
                if attempt:raise
                messages.extend([{'role':'assistant','content':draft.model_dump_json()},{'role':'user','content':'Repair this validation failure: '+str(e)}])
        folder='Website-'+secrets.token_hex(3)
        task=engine.save_plan(Plan(summary='Create '+draft.title+'. Static checks passed; rendering and JavaScript behavior still need browser testing.',steps=[{'tool':'folder.create','target':folder},{'tool':'file.write','target':folder+'/index.html','text':draft.html}]),text,model)
        task['code_checks']=checks;engine.store(task);return task
    finally:engine.planning=False;engine.planner=None
