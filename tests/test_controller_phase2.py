import asyncio, sqlite3, sys, unittest
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.task_controller import TaskController

class ControllerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:');self.calls=[];self.clipboard_val=''
        async def start(**kwargs):self.calls.append('start');return {}
        async def opened(url,**kwargs):self.calls.append(url);return {'url':url,'text':'Sample'}
        async def open_tabs(urls,**kwargs):
            self.calls.append(f'open_tabs:{len(urls)}')
            return {'url':urls[-1],'title':'Multi Tab','action_performed':'open_tabs','opened_tabs':[{'tab_id':f't{i+1}','url':u,'title':f'Tab {i+1}','excerpt':'Content'} for i,u in enumerate(urls)],'text':'Combined tab content'}
        async def scroll(direction='down',amount=None):self.calls.append(f'scroll:{direction}');return {'url':'https://example.com','text':'Scrolled section content','viewport':{'direction':direction,'scroll_y':600,'viewport_height':800,'document_height':2000}}
        async def select(tab_id):self.calls.append(f'select:{tab_id}');return {'tab_id':tab_id,'url':'https://example.com/tab2','text':'Tab 2 content'}
        async def close_tab(tab_id=None):self.calls.append(f'close_tab:{tab_id}');return {'closed_tab_id':tab_id or 'tab1','tabs':[],'url':'about:blank','text':'Closed the browser tab.'}
        async def go_back():self.calls.append('go_back');return {'url':'https://example.com/prev','text':'Previous page content'}
        async def copy_from_tab(tab_id=None,target='',slot='default'):
            self.clipboard_val=f'Copied {target or "title"} from {tab_id or "current"}'
            self.calls.append(f'copy:{tab_id}:{target}')
            return {'url':'https://example.com/tab1','title':'Tab 1','action_performed':'copy_from_tab','copied_text':self.clipboard_val,'text':self.clipboard_val}
        async def paste_to_tab(tab_id=None,target='search box',ref='',slot='default',submit_key=''):
            self.calls.append(f'paste:{tab_id}:{target}:{self.clipboard_val}')
            return {'url':'https://example.com/tab2','title':'Tab 2','action_performed':'paste_to_tab','pasted_text':self.clipboard_val,'verified':True,'text':f'Pasted {self.clipboard_val}'}
        async def compare_tabs(tab_ids=None):
            self.calls.append('compare_tabs')
            return {'url':'https://example.com/tab2','title':'Tab Comparison','action_performed':'compare_tabs','tabs_compared':[{'index':1,'title':'Tab 1','url':'https://example.com/1','excerpt':'A'},{'index':2,'title':'Tab 2','url':'https://example.com/2','excerpt':'B'}],'text':'Compared 2 tabs'}
        async def download_from_tab(tab_id=None,target='',ref='',url='',save_dir=''):
            self.calls.append(f'download:{tab_id}:{target}')
            art={'kind':'downloaded_file','path':'/tmp/report.csv','filename':'report.csv','bytes':1024,'sha256':'abcdef1234567890','verified':True}
            return {'url':'https://example.com/tab1','title':'Tab 1','action_performed':'download','downloaded_file':'/tmp/report.csv','artifact':art,'verified':True,'text':'Downloaded report.csv'}
        async def upload_to_tab(tab_id=None,target='',ref='',file_path=''):
            self.calls.append(f'upload:{tab_id}:{file_path}')
            art={'kind':'uploaded_file','path':'/tmp/report.csv','filename':'report.csv','bytes':1024,'sha256':'abcdef1234567890','verified':True}
            return {'url':'https://example.com/tab2','title':'Tab 2','action_performed':'upload','uploaded_file':'/tmp/report.csv','artifact':art,'verified':True,'text':'Uploaded report.csv'}
        async def save_to_disk(file_path='',content='',from_clipboard=False,tab_id=None):
            self.calls.append(f'save_to_disk:{file_path}')
            art={'kind':'saved_disk_file','path':file_path or '/tmp/saved.txt','filename':'saved.txt','bytes':512,'sha256':'1234567890abcdef','verified':True}
            return {'url':'https://example.com','title':'Saved','action_performed':'save_to_disk','saved_file':art['path'],'artifact':art,'verified':True,'text':'Saved to disk'}
        async def export_table_or_list_to_disk(tab_id=None,file_path='',fmt='csv',target='',folder_hint=''):
            self.calls.append(f'export_data:{tab_id}:{fmt}:{file_path}')
            art={'kind':'exported_data_file','format':fmt,'rows':5,'path':file_path or '/tmp/exported.csv','filename':'exported.csv','bytes':640,'sha256':'fedcba0987654321','verified':True}
            return {'url':'https://example.com/tab1','title':'Tab 1','action_performed':'export_data','exported_file':art['path'],'format':fmt,'rows_exported':5,'artifact':art,'verified':True,'text':'Exported 5 rows'}
        async def read_from_disk(file_path='',copy_to_clipboard=True,paste_to_target='',tab_id=None,folder_hint=''):
            self.calls.append(f'read_from_disk:{file_path}:{paste_to_target}')
            return {'url':'https://example.com','title':'Read','action_performed':'read_from_disk','read_file':file_path,'copied_text':'Disk file content','verified':True,'text':'Disk file content'}
        async def interact(kind,ref='',target='',text='',key=''):
            self.calls.append(f'interact:{kind}:{target or ref}:{text or key}')
            return {'url':'https://example.com/interacted','title':'Interacted Page','text':f'Executed {kind} on {target or ref}','action_performed':kind,'target_label':target or ref,'verified':kind=='fill','entered_text':text,'key':key}
        self.control=SimpleNamespace(
            bind_chat_profile=lambda chat:self.calls.append(chat),start=start,open=opened,open_tabs=open_tabs,
            scroll=scroll,select=select,close_tab=close_tab,go_back=go_back,
            copy_from_tab=copy_from_tab,paste_to_tab=paste_to_tab,compare_tabs=compare_tabs,
            download_from_tab=download_from_tab,upload_to_tab=upload_to_tab,
            save_to_disk=save_to_disk,read_from_disk=read_from_disk,export_table_or_list_to_disk=export_table_or_list_to_disk,interact=interact
        )
        self.c=TaskController(SimpleNamespace(db=self.db,tools=SimpleNamespace(control=self.control),runner=None))
    def tearDown(self):self.db.close()
    def new(self,chat='a',request='1',max_actions=None):return self.c.start(chat,'Read example',request,'gemini','gemini-test',max_actions=max_actions)
    async def action(self,r,aid='1'):return await self.c.act(r['id'],r['chat_id'],aid,'open',{'url':'https://example.com'})
    def test_admission_idempotency(self):
        r=self.new();self.assertEqual(self.new()['id'],r['id']);self.assertTrue(self.new()['reused'])
        with self.assertRaisesRegex(ValueError,'ALREADY_RUNNING'):self.new(request='2')
        with self.assertRaisesRegex(ValueError,'CONFLICT'):self.c.start('a','Other','1')
    async def test_duplicate_does_not_dispatch(self):
        r=self.new();await self.action(r)
        with self.assertRaisesRegex(ValueError,'ALREADY_DISPATCHED'):await self.action(r)
        self.assertEqual(self.calls.count('https://example.com'),1)
    async def test_scope_and_restricted_tools(self):
        r=self.new()
        with self.assertRaisesRegex(ValueError,'NOT_FOUND'):self.c.get(r['id'],'b')
        for kind in ('upload','click','download','fill'):
            with self.assertRaisesRegex(ValueError,'UNSUPPORTED'):await self.c.act(r['id'],'a','1',kind,{})
        self.assertEqual(self.calls,[])
    async def test_invalid_url(self):
        r=self.new()
        for url in ('file:///etc/passwd','javascript:alert(1)','https://user:secret@example.com'):
            with self.assertRaisesRegex(ValueError,'INVALID_URL'):await self.c.act(r['id'],'a','1','open',{'url':url})
        self.assertEqual(self.calls,[])
    async def test_receipts_have_evidence_not_success(self):
        r=self.new();await self.action(r);receipt=self.c.finish(r['id'],'a','observed')
        self.assertIn('> Sample',receipt['assistant_reply']);self.assertFalse(receipt['requested_satisfied'])
        self.assertEqual(receipt['provider'],'gemini');self.assertEqual(receipt['artifacts'],[])
        file=self.c.receipt(self.c.latest('a'),True)
        self.assertIn("haven't saved a file",file['assistant_reply']);self.assertNotIn('> Sample',file['assistant_reply'])
    async def test_status_is_not_new_execution(self):
        r=self.new();await self.action(r);self.c.finish(r['id'],'a','observed')
        receipt=self.c.status('a');self.assertFalse(receipt['executed']);self.assertTrue(receipt['recorded_executed']);self.assertNotIn('> Sample',receipt['assistant_reply'])
    def test_empty_finish_rejected(self):
        r=self.new()
        with self.assertRaisesRegex(ValueError,'NO_OBSERVATION'):self.c.finish(r['id'],'a','observed')
    async def test_restart_no_replay(self):
        r=self.new();await self.action(r)
        newer=TaskController(self.c.engine)
        self.assertEqual(newer.latest('a')['status'],'interrupted');self.assertEqual(self.calls.count('https://example.com'),1)
    async def test_cancel_inflight(self):
        entered=asyncio.Event()
        async def pending(*a,**kw):entered.set();await asyncio.Event().wait()
        self.control.open=pending;r=self.new();task=asyncio.create_task(self.action(r));await entered.wait()
        self.assertTrue((await self.c.cancel('a'))['cancelled'])
        with self.assertRaises(asyncio.CancelledError):await task
        stored=self.c.get(r['id'],'a');self.assertEqual(stored['status'],'cancelled');self.assertEqual(stored['actions']['1']['status'],'uncertain')
    async def test_cancel_queued(self):
        r=self.new();await self.c.lock.acquire();task=asyncio.create_task(self.action(r));await asyncio.sleep(0)
        await self.c.cancel('a');self.c.lock.release()
        with self.assertRaisesRegex(ValueError,'NOT_RUNNING'):await task
        self.assertEqual(self.calls,[])
    async def test_failed_action_never_success(self):
        async def fail(*a,**kw):raise RuntimeError('browser unavailable')
        self.control.open=fail;r=self.new()
        with self.assertRaisesRegex(ValueError,'BROWSER_ACTION_FAILED'):await self.action(r)
        self.assertEqual(self.c.finish(r['id'],'a','observed')['status'],'failed')
    async def test_unlimited_default_and_explicit_budget(self):
        r_unlim=self.new('unlim','u1')
        for i in range(28):
            await self.action(r_unlim,str(i))
        self.assertEqual(len(self.c.get(r_unlim['id'],'unlim')['actions']),28)
        self.c.finish(r_unlim['id'],'unlim','observed')
        r=self.new('a','1',max_actions=12)
        for i in range(12):await self.action(r,str(i))
        with self.assertRaisesRegex(ValueError,'BUDGET'):await self.action(r,'13')
    async def test_profile_switch_precedes_open(self):
        a=self.new();await self.action(a);self.c.finish(a['id'],'a','observed')
        b=self.new('b');await self.action(b)
        self.assertEqual(self.calls,['a','start','https://example.com','b','start','https://example.com'])
    def test_latest_stable_after_old_record_update(self):
        a=self.new();self.c.finish(a['id'],'a','blocked');b=self.new(request='2');self.c.save(self.c.get(a['id'],'a'))
        self.assertEqual(self.c.latest('a')['id'],b['id'])
    async def test_contextual_progress_and_waiting_phase(self):
        r=self.new();await self.action(r)
        self.c.phase(r['id'],'a','planning');p=self.c.progress('a')
        self.assertEqual(p['current_highlight'],'Choosing the next browser action')
        self.assertEqual(p['steps'][-1]['state'],'running');self.assertTrue(all(isinstance(e['at_seconds'],(int,float)) for e in p['steps']))
        self.assertFalse(any('Observed observe' in e['label'] for e in p['steps']))
    async def test_readable_receipt_deduplicates_evidence_and_validates_points(self):
        r=self.new()
        for i in range(4):await self.action(r,str(i))
        receipt=self.c.finish(r['id'],'a','partial','Repeated reads stopped.',points=['invented words absent from source'])
        self.assertNotIn(r['id'][:8],receipt['assistant_reply']);self.assertEqual(receipt['assistant_reply'].count('> Sample'),1)
        self.assertNotIn('invented words',receipt['assistant_reply']);self.assertLess(len(receipt['assistant_reply']),1500)
        self.assertEqual(len(self.c.get(r['id'],'a')['actions']),4)
    async def test_browser_dns_failure_is_structured_and_persisted(self):
        async def fail(*a,**kw):raise RuntimeError('net::ERR_NAME_NOT_RESOLVED')
        self.control.open=fail;r=self.new()
        with self.assertRaisesRegex(ValueError,'ADDRESS_NOT_FOUND'):await self.action(r)
        receipt=self.c.finish(r['id'],'a','failed','Browser failed')
        self.assertEqual(receipt['error_code'],'ADDRESS_NOT_FOUND');self.assertIn('check its spelling',receipt['assistant_reply'])
        events=self.c.get(r['id'],'a')['events'];self.assertEqual(next(e for e in events if e['label'].startswith('Opening'))['state'],'failed')
        self.assertEqual(self.c.get(r['id'],'a')['reason'],'Browser failed')
    async def test_long_page_does_not_claim_whole_page_read(self):
        async def opened(*a,**kw):return {'url':'https://example.com','text':'long content '*5000,'text_truncated':True}
        self.control.open=opened;r=self.new();await self.action(r)
        reply=self.c.finish(r['id'],'a','observed')['assistant_reply']
        self.assertLess(len(reply),1500);self.assertIn('not read the entire page',reply)
    async def test_exact_key_passages_are_grounded(self):
        r=self.new();await self.action(r)
        receipt=self.c.finish(r['id'],'a','observed',points=['Sample','Fabricated passage'])
        self.assertNotIn('Fabricated',receipt['assistant_reply'])
    async def test_subphase_2d_scroll_tab_and_history_actions(self):
        r=self.new()
        out_scroll=await self.c.act(r['id'],'a','s1','scroll',{'direction':'down'})
        self.assertEqual(out_scroll['viewport']['scroll_y'],600)
        out_tab=await self.c.act(r['id'],'a','s2','select_tab',{'tab_id':'tab2'})
        self.assertEqual(out_tab['url'],'https://example.com/tab2')
        out_back=await self.c.act(r['id'],'a','s3','go_back',{})
        self.assertEqual(out_back['url'],'https://example.com/prev')
        out_close=await self.c.act(r['id'],'a','s4','close_tab',{'tab_id':'tab2'})
        self.assertEqual(out_close['closed_tab_id'],'tab2')
        with self.assertRaisesRegex(ValueError,'INVALID_SCROLL_DIRECTION'):
            await self.c.act(r['id'],'a','s5','scroll',{'direction':'sideways'})
        with self.assertRaisesRegex(ValueError,'INVALID_TAB_ID'):
            await self.c.act(r['id'],'a','s6','select_tab',{'tab_id':''})
    async def test_subphase_2e_interactive_dom_click_fill_key_and_safety_guards(self):
        r=self.new()
        out_click=await self.c.act(r['id'],'a','d1','click',{'target':'Pricing'})
        self.assertEqual(out_click['action_performed'],'click')
        self.assertEqual(out_click['target_label'],'Pricing')
        out_fill=await self.c.act(r['id'],'a','d2','fill',{'target':'search box','text':'AI tools'})
        self.assertTrue(out_fill['verified'])
        self.assertEqual(out_fill['entered_text'],'AI tools')
        out_key=await self.c.act(r['id'],'a','d3','key',{'key':'Enter'})
        self.assertEqual(out_key['key'],'Enter')
        with self.assertRaisesRegex(ValueError,'RESTRICTED_CONTROL'):
            await self.c.act(r['id'],'a','d4','fill',{'target':'password field','text':'secret'})
        with self.assertRaisesRegex(ValueError,'INVALID_KEY'):
            await self.c.act(r['id'],'a','d5','key',{'key':'F12'})
    async def test_subphase_2g_and_2h_multitab_clipboard_and_disk_download_upload(self):
        r=self.new()
        out_open_tabs=await self.c.act(r['id'],'a','m1','open_tabs',{'urls':['https://example.com/1','https://example.com/2']})
        self.assertEqual(len(out_open_tabs['opened_tabs']),2)
        out_copy=await self.c.act(r['id'],'a','m2','copy_from_tab',{'tab_id':'1','target':'heading'})
        self.assertIn('Copied heading',out_copy['copied_text'])
        out_paste=await self.c.act(r['id'],'a','m3','paste_to_tab',{'tab_id':'2','target':'search box'})
        self.assertTrue(out_paste['verified'])
        out_dl=await self.c.act(r['id'],'a','m4','download',{'tab_id':'1','target':'report'})
        self.assertEqual(out_dl['downloaded_file'],'/tmp/report.csv')
        out_ul=await self.c.act(r['id'],'a','m5','upload',{'tab_id':'2','file_path':'latest'})
        self.assertEqual(out_ul['uploaded_file'],'/tmp/report.csv')
        out_exp=await self.c.act(r['id'],'a','m6','export_data',{'tab_id':'1','format':'csv','file_path':'/tmp/pricing.csv'})
        self.assertEqual(out_exp['rows_exported'],5)
        receipt=self.c.finish(r['id'],'a','observed')
        self.assertEqual(len(receipt['artifacts']),3)
        file_receipt=self.c.receipt(self.c.latest('a'),True)
        self.assertIn('report.csv',file_receipt['assistant_reply'])
    async def test_subphase_2j_browser_control_step_level_dom_self_healing(self):
        from agent.browser_control import BrowserControl
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            bc=BrowserControl(tmp)
            class DummyNode:
                async def is_visible(self):return True
                async def evaluate(self,script):
                    if "e.isContentEditable?e.innerText:e.value" in script:
                        return "WebGPU compute"
                    if "editable:e.isContentEditable" in script:
                        return {"type":"search","editable":True,"tag":"input"}
                    return {"tag":"input","type":"search","role":"searchbox","label":"Ask anything...","disabled":False}
                async def fill(self,txt):pass
            class DummyPage:
                url="https://example.org/search"
                def is_closed(self):return False
                async def title(self):return "Search Page"
            dummy_page=DummyPage()
            class DummyCtx:
                pages=[dummy_page]
            bc.context=DummyCtx()
            bc.tabs={"t1":dummy_page}
            bc.current="t1"
            async def fake_observe():
                bc.snapshot_id="snap1"
                bc.snapshot_page=dummy_page
                bc.snapshot_url=dummy_page.url
                bc.refs={"snap1:0":DummyNode()}
                bc.ref_info={"snap1:0":{"tag":"input","type":"search","role":"searchbox","label":"Ask anything...","disabled":False}}
                return {"tab_id":"t1","url":dummy_page.url,"title":"Search Page","snapshot_id":"snap1","controls":[{"ref":"snap1:0","tag":"input","label":"Ask anything...","editable":True}],"links":[{"index":1,"title":"Documentation Portal","url":"https://example.org/docs"}],"text":"Welcome"}
            bc.observe=fake_observe
            # A missing named field must not silently redirect text to a different input.
            with self.assertRaisesRegex(ValueError, 'CONTROL_NOT_FOUND'):
                await bc.interact("fill",target="custom query box",text="WebGPU compute")
            res_fill=await bc.interact("fill",target="Ask anything...",text="WebGPU compute")
            self.assertTrue(res_fill["verified"])
            # 2. Self-heal click via captured link navigation fallback when button control is not in refs
            async def fake_open(url,visible=True):
                return {"tab_id":"t1","url":url,"title":"Documentation Portal","text":"Docs content"}
            bc.open=fake_open
            res_click=await bc.interact("click",target="Documentation Portal")
            self.assertTrue(res_click.get("self_healed"))
            self.assertEqual(res_click["url"],"https://example.org/docs")
    async def test_phase_3d_rich_media_and_image_download_from_tab(self):
        from agent.browser_control import BrowserControl
        import tempfile, base64
        with tempfile.TemporaryDirectory() as tmp:
            bc=BrowserControl(tmp)
            class DummyPage:
                url="https://www.google.com/search?q=engaging+seo+visuals&tbm=isch"
                def is_closed(self):return False
                async def title(self):return "engaging seo visuals - Google Search"
            dummy_page=DummyPage()
            class DummyCtx:
                pages=[dummy_page]
            bc.context=DummyCtx()
            bc.tabs={"t1":dummy_page}
            bc.current="t1"
            png_b64=base64.b64encode(b"\x89PNG\r\n\x1a\nFAKE_PNG_DATA").decode("ascii")
            async def fake_observe():
                bc.snapshot_id="snap_img"
                bc.snapshot_page=dummy_page
                bc.snapshot_url=dummy_page.url
                bc.refs={}
                bc.ref_info={}
                return {
                    "tab_id":"t1",
                    "url":dummy_page.url,
                    "title":"engaging seo visuals - Google Search",
                    "snapshot_id":"snap_img",
                    "controls":[],
                    "media":[
                        {"index":1,"kind":"image","title":"Engaging SEO Visual Infographic","url":f"data:image/png;base64,{png_b64}"}
                    ],
                    "text":"Image results for engaging seo visuals"
                }
            bc.observe=fake_observe
            dl_res=await bc.download_from_tab(target="first image")
            self.assertTrue(dl_res["verified"])
            self.assertTrue(dl_res["downloaded_file"].endswith(".png"))
            self.assertEqual(dl_res["artifact"]["media_title"],"Engaging SEO Visual Infographic")
            self.assertIn(b"FAKE_PNG_DATA",Path(dl_res["downloaded_file"]).read_bytes())
    async def test_phase_3e_v0500_clipboard_history_across_tabs(self):
        from agent.browser_control import BrowserControl
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            bc=BrowserControl(tmp)
            class DummyPage:
                url="https://news.ycombinator.com/"
                def is_closed(self):return False
                async def title(self):return "Hacker News"
                async def evaluate(self,*a,**kw):return None
            dummy_page=DummyPage()
            class DummyCtx:
                pages=[dummy_page]
            bc.context=DummyCtx()
            bc.tabs={"t1":dummy_page}
            bc.current="t1"
            async def fake_observe():
                return {
                    "tab_id":"t1",
                    "url":dummy_page.url,
                    "title":"Hacker News",
                    "ranked_stories":[{"rank":i,"title":title} for i,title in enumerate(["1st Story: Alpha","2nd Story: Beta","3rd Story: Gamma"],1)],
                    "headings":[
                        {"level":"h2","title":"1st Story: Alpha"},
                        {"level":"h2","title":"2nd Story: Beta"},
                        {"level":"h2","title":"3rd Story: Gamma"}
                    ],
                    "links":[],
                    "text":"Hacker News frontpage"
                }
            bc.observe=fake_observe
            c1=await bc.copy_from_tab(target="1st line heading")
            self.assertEqual(c1["copied_text"],"1st Story: Alpha")
            c3=await bc.copy_from_tab(target="3rd line heading")
            self.assertEqual(c3["copied_text"],"3rd Story: Gamma")
            self.assertEqual(len(c3["clipboard_history"]),2)
            self.assertEqual(c3["clipboard_history"][0]["text"],"1st Story: Alpha")
            self.assertEqual(c3["clipboard_history"][1]["text"],"3rd Story: Gamma")
    async def test_phase_4a_v0510_smart_form_autofill_from_disk_and_live_tab_diff(self):
        from agent.browser_control import BrowserControl
        import tempfile, json
        with tempfile.TemporaryDirectory() as tmp:
            bc=BrowserControl(tmp)
            profile_file=Path(tmp)/"Workspace"/"Downloads"/"profile.json"
            profile_file.parent.mkdir(parents=True,exist_ok=True)
            profile_file.write_text(json.dumps({"name":"Zain","company":"Orion-9","password":"secret-must-be-skipped"}),encoding="utf-8")
            filled={}
            class DummyPage:
                url="https://example.org/form"
                def is_closed(self):return False
                async def title(self):return "Registration Form"
            dummy_page=DummyPage()
            class DummyCtx:
                pages=[dummy_page]
            bc.context=DummyCtx()
            bc.tabs={"t1":dummy_page}
            bc.current="t1"
            async def fake_interact(kind,ref="",target="",text="",key=""):
                filled[target]=text
                return {"url":dummy_page.url,"title":"Registration Form","target_label":target,"entered_text":text,"verified":True}
            async def fake_observe():
                return {"tab_id":"t1","url":dummy_page.url,"title":"Registration Form","headings":[{"level":"h2","title":"Signup"}],"text":"Form"}
            bc.interact=fake_interact
            bc.observe=fake_observe
            res=await bc.read_from_disk(file_path=str(profile_file),paste_to_target="form")
            self.assertTrue(res["verified"])
            self.assertEqual(len(res["filled_fields"]),2)
            self.assertEqual(filled.get("name"),"Zain")
            self.assertEqual(filled.get("company"),"Orion-9")
            self.assertNotIn("password",filled)
    async def test_phase_4b_v0520_cross_tab_merge_export_and_multi_slot_clipboard(self):
        from agent.browser_control import BrowserControl
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            bc=BrowserControl(tmp)
            class DummyPage:
                def __init__(self,url,title):
                    self.url=url
                    self._title=title
                def is_closed(self):return False
                async def title(self):return self._title
                async def evaluate(self,*a,**kw):return None
            p1=DummyPage("https://news.ycombinator.com/","Hacker News")
            p2=DummyPage("https://github.com/trending","Trending on GitHub")
            class DummyCtx:
                pages=[p1,p2]
            bc.context=DummyCtx()
            bc.tabs={"t1":p1,"t2":p2}
            bc.current="t1"
            async def fake_observe():
                cur_p=bc.tabs[bc.current]
                return {
                    "tab_id":bc.current,
                    "url":cur_p.url,
                    "title":cur_p._title,
                    "ranked_stories":[{"rank":1,"title":f"Top item from {cur_p._title}"}],
                    "headings":[{"level":"h2","title":f"Top item from {cur_p._title}","url":cur_p.url}],
                    "links":[{"index":1,"title":f"Link from {cur_p._title}","url":cur_p.url}],
                    "text":f"Content of {cur_p._title}"
                }
            bc.observe=fake_observe
            await bc.copy_from_tab(tab_id="t1",target="1st line heading",slot="slot1")
            await bc.copy_from_tab(tab_id="t2",target="1st line heading",slot="slot2")
            pasted_val={}
            async def fake_interact(kind,ref="",target="",text="",key=""):
                if kind=="fill":pasted_val["text"]=text
                return {"url":p2.url,"title":p2._title,"entered_text":text,"verified":True}
            bc.interact=fake_interact
            res_paste=await bc.paste_to_tab(tab_id="t2",target="search box",slot="all")
            self.assertIn("Top item from Hacker News | Top item from Trending on GitHub",res_paste["pasted_text"])
            res_exp=await bc.export_table_or_list_to_disk(tab_id="all",file_path="merged_links.csv",fmt="csv",target="links")
            self.assertEqual(res_exp["tabs_merged"],2)
            csv_text=Path(res_exp["exported_file"]).read_text(encoding="utf-8")
            self.assertIn("Tab 1,Hacker News",csv_text)
            self.assertIn("Tab 2,Trending on GitHub",csv_text)
    async def test_phase_4c_v0530_cross_tab_research_report_to_disk(self):
        from agent.browser_control import BrowserControl
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            bc=BrowserControl(tmp)
            class DummyPage:
                def __init__(self,url,title):
                    self.url=url
                    self._title=title
                def is_closed(self):return False
                async def title(self):return self._title
                async def evaluate(self,*a,**kw):return None
            p1=DummyPage("https://news.ycombinator.com/","Hacker News")
            p2=DummyPage("https://chatgpt.com/","ChatGPT")
            class DummyCtx:
                pages=[p1,p2]
            bc.context=DummyCtx()
            bc.tabs={"t1":p1,"t2":p2}
            bc.current="t1"
            async def fake_observe():
                cur_p=bc.tabs[bc.current]
                return {
                    "tab_id":bc.current,
                    "url":cur_p.url,
                    "title":cur_p._title,
                    "headings":[{"level":"h2","title":f"Section on {cur_p._title}"}],
                    "links":[{"index":1,"title":f"Resource on {cur_p._title}","url":cur_p.url}],
                    "text":f"Detailed excerpt for {cur_p._title}."
                }
            bc.observe=fake_observe
            res_rep=await bc.save_to_disk(file_path="research_report.md",tab_id="all")
            self.assertEqual(res_rep["tabs_synthesized"],2)
            md_text=Path(res_rep["saved_file"]).read_text(encoding="utf-8")
            self.assertIn("# Cross-Tab Research Synthesis Report",md_text)
            self.assertIn("## Tab 1: [Hacker News](https://news.ycombinator.com/)",md_text)
            self.assertIn("## Tab 2: [ChatGPT](https://chatgpt.com/)",md_text)
    async def test_phase_4d_v0540_smart_clipboard_transformations(self):
        from agent.browser_control import BrowserControl
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            bc=BrowserControl(tmp)
            class DummyPage:
                url="https://example.org/notes"
                def is_closed(self):return False
                async def title(self):return "Notes App"
                async def evaluate(self,*a,**kw):return None
            p1=DummyPage()
            class DummyCtx:
                pages=[p1]
            bc.context=DummyCtx()
            bc.tabs={"t1":p1}
            bc.current="t1"
            bc.clipboard["history"]=[
                {"text":"Ahrefs (https://ahrefs.com)"},
                {"text":"Semrush (https://semrush.com)"},
                {"text":"Ahrefs (https://ahrefs.com)"}
            ]
            async def fake_observe():
                return {"tab_id":"t1","url":p1.url,"title":"Notes App","text":"Notes"}
            async def fake_interact(kind,ref="",target="",text="",key=""):
                return {"url":p1.url,"title":"Notes App","entered_text":text,"verified":True}
            bc.observe=fake_observe
            bc.interact=fake_interact
            res_num=await bc.paste_to_tab(tab_id="t1",target="editor",slot="numbered")
            self.assertEqual(res_num["pasted_text"],"1. Ahrefs (https://ahrefs.com)\n2. Semrush (https://semrush.com)")
            res_bul=await bc.paste_to_tab(tab_id="t1",target="editor",slot="bulleted")
            self.assertEqual(res_bul["pasted_text"],"- Ahrefs (https://ahrefs.com)\n- Semrush (https://semrush.com)")
            res_urls=await bc.paste_to_tab(tab_id="t1",target="editor",slot="urls")
            self.assertEqual(res_urls["pasted_text"],"https://ahrefs.com\nhttps://semrush.com")
    async def test_phase_4e_v0550_grand_master_qualification(self):
        from agent.browser_control import BrowserControl
        import tempfile, json
        with tempfile.TemporaryDirectory() as tmp:
            bc=BrowserControl(tmp)
            class DummyPage:
                def __init__(self,url,title):
                    self.url=url
                    self._title=title
                def is_closed(self):return False
                async def title(self):return self._title
                async def evaluate(self,*a,**kw):return None
            p1=DummyPage("https://news.ycombinator.com/","Hacker News")
            p2=DummyPage("https://chatgpt.com/","ChatGPT")
            class DummyCtx:
                pages=[p1,p2]
            bc.context=DummyCtx()
            bc.tabs={"t1":p1,"t2":p2}
            bc.current="t1"
            async def fake_observe():
                cur_p=bc.tabs[bc.current]
                return {
                    "tab_id":bc.current,
                    "url":cur_p.url,
                    "title":cur_p._title,
                    "ranked_stories":[{"rank":1,"title":f"Headline from {cur_p._title}"}],
                    "headings":[{"level":"h2","title":f"Headline from {cur_p._title}","url":cur_p.url}],
                    "links":[{"index":1,"title":f"Link from {cur_p._title}","url":cur_p.url}],
                    "text":f"Summary text for {cur_p._title}."
                }
            async def fake_interact(kind,ref="",target="",text="",key=""):
                return {"url":bc.tabs[bc.current].url,"title":bc.tabs[bc.current]._title,"target_label":target,"entered_text":text,"verified":True}
            bc.observe=fake_observe
            bc.interact=fake_interact
            # 1. Copy from both tabs into clipboard history
            await bc.copy_from_tab(tab_id="t1",target="1st line heading")
            await bc.copy_from_tab(tab_id="t2",target="1st line heading")
            # 2. Paste formatted numbered list into Tab 2
            pasted=await bc.paste_to_tab(tab_id="t2",target="prompt",slot="numbered")
            self.assertIn("1. Headline from Hacker News",pasted["pasted_text"])
            self.assertIn("2. Headline from ChatGPT",pasted["pasted_text"])
            # 3. Export merged CSV from all tabs
            exp=await bc.export_table_or_list_to_disk(tab_id="all",file_path="grand_merged.csv",fmt="csv",target="links")
            self.assertEqual(exp["tabs_merged"],2)
            # 4. Save cross-tab research synthesis report to disk
            rep=await bc.save_to_disk(file_path="grand_report.md",tab_id="all")
            self.assertEqual(rep["tabs_synthesized"],2)
            # 5. Auto-fill form from JSON disk file
            form_json=Path(tmp)/"Workspace"/"Downloads"/"user_form.json"
            form_json.parent.mkdir(parents=True,exist_ok=True)
            form_json.write_text(json.dumps({"Name":"Kashif","Project":"Sovereign-AI"}),encoding="utf-8")
            ff=await bc.read_from_disk(file_path=str(form_json),paste_to_target="form")
            self.assertEqual(len(ff["filled_fields"]),2)
    def test_no_legacy_artifact_claim(self):self.assertEqual(self.c.receipt(None)['status'],'unverified')

if __name__=='__main__':unittest.main()
