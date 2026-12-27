"""Phase 1 containment: observed navigation and honest status, never synthetic work.
General model-directed execution is intentionally deferred to recovery phase 2.
"""
import asyncio
import os
import re
import time
from urllib.parse import urlsplit
from .chat_memory_store import ChatMemoryStore

RECEIPT_VERSION = 'phase1-0.44.1'


def blocked_workflow(kind):
    return {'status': 'blocked', 'executed': False, 'requested_satisfied': False,
            'error_code': 'EXECUTOR_NOT_IMPLEMENTED', 'artifacts': [],
            'note': f'{kind} execution is not connected to verified live tools. No generation, download or upload was performed.'}


class UnifiedAgentLoop:
    def __init__(self, engine):
        self.engine = engine
        self.memory_store = ChatMemoryStore(engine.db)
        self.live_progress = {}
        self.running = {}
        self.navigation_lock = asyncio.Lock()

    def get_live_progress(self, chat_id):
        p = dict(self.live_progress.get(str(chat_id or 'default'),
                 {'active': False, 'status': 'idle', 'steps': [], 'current_highlight': ''}))
        if p.get('active'):
            p['elapsed_seconds'] = round(time.monotonic() - p['started_monotonic'], 2)
        return p

    async def cancel(self, chat_id):
        task = self.running.get(str(chat_id or 'default'))
        if task and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
            return {'cancelled': True}
        return {'cancelled': False}

    def _status(self, cid):
        rec = self.memory_store.get(cid).get('last_execution_receipt') or {}
        if rec.get('receipt_version') != RECEIPT_VERSION:
            return {'status': 'unverified', 'requested_satisfied': False,
                    'assistant_reply': 'There is no verified current execution receipt for this chat. Earlier success claims and generated files are unverified; they do not prove that the requested website task completed. Existing files have been preserved.'}
        # A receipt is historical evidence, never a fresh filesystem or remote check.
        return {'status': rec.get('status', 'unverified'), 'requested_satisfied': False,
                'assistant_reply': 'Last recorded result (not a fresh verification): ' + rec['assistant_reply']}

    async def execute_turn(self, chat_id, text, model='auto', modality='text', history=None):
        cid = str(chat_id or 'default')
        raw = str(text or '').strip()
        if self.running.get(cid) and not self.running[cid].done():
            return {**blocked_workflow('Concurrent task'), 'assistant_reply': 'A task is already active in this chat. Stop it or wait for its result.'}
        task = asyncio.current_task()
        self.running[cid] = task
        started = time.monotonic()
        p = {'active': True, 'status': 'running', 'started_monotonic': started,
             'steps': [], 'current_highlight': 'Checking available execution capability'}
        self.live_progress[cid] = p
        try:
            if re.search(r"^(?:where\b|what.?s the name|is it done|done\??$|status\b|continue\b|did .*finish|i don.?t see|i dont see)", raw, re.I):
                result = self._status(cid)
            else:
                # A full match prevents a compound generate/download request becoming
                # a successful navigation-only task. No extraction of user subgoals here.
                match = re.fullmatch(r'(?:please\s+)?(?:(?:can|could|would)\s+(?:you|u)\s+)?(?:open|visit|navigate to)\s+(?:a new tab (?:at|for)\s+)?(https?://[^\s<>]+|chatgpt|gemini)[.!?]?', raw, re.I)
                result = {**blocked_workflow('This task'), 'assistant_reply': 'I have not completed this task. General browser actions, image/video generation, downloads and uploads in the unified chat are paused while the execution system is repaired. No substitute file was created. Verified navigation-only requests remain available; the existing reviewed Tasks workspace is unchanged.'}
                if match:
                    target = match.group(1).rstrip('.!?')
                    url = {'chatgpt': 'https://chatgpt.com', 'gemini': 'https://gemini.google.com'}.get(target.lower(), target)
                    control = getattr(self.engine.tools, 'control', None)
                    pref = self.memory_store.get(cid).get('browser_preference')
                    if os.environ.get('PCVA_DISABLE_OS_BROWSER_LAUNCH') == '1' or not control:
                        result['assistant_reply'] = 'I could not open the page: the browser controller is unavailable. No website task was completed.'
                    elif pref not in (None, 'dedicated_agent_browser'):
                        result['assistant_reply'] = 'The requested browser route is not supported by this recovery release. I have not switched to another browser or completed the task.'
                    else:
                        p['current_highlight'] = 'Opening the requested page; awaiting browser observation'
                        async with self.navigation_lock:
                            control.bind_chat_profile(cid)
                            observation = await control.open(url, visible=True)
                        observed_url = observation.get('url', '') if isinstance(observation, dict) else ''
                        if not observed_url or observed_url.rstrip('/') != url.rstrip('/'):
                            result['assistant_reply'] = 'The browser did not confirm the requested destination. Navigation is unverified; no further action was taken.'
                        else:
                            result = {'status': 'completed', 'executed': True, 'requested_satisfied': True,
                                      'evidence': {'kind': 'navigation_observation', 'url': observed_url},
                                      'assistant_reply': f'Opened the requested page and observed its address: {observed_url}. This confirms navigation only.'}
                            p['steps'].append({'label': 'Observed requested browser destination', 'at_seconds': round(time.monotonic()-started, 2)})
            result.update(receipt_version=RECEIPT_VERSION, chat_id=cid,
                          elapsed_seconds=round(time.monotonic()-started, 2))
            # A status query cannot bless an old record by writing it as a new receipt.
            if not result['assistant_reply'].startswith(('Last recorded result', 'There is no verified')):
                memory = self.memory_store.get(cid)
                memory['last_execution_receipt'] = result
                memory['pending_clarification'] = None
                self.memory_store.save(cid, memory)
            p.update(status=result['status'], current_highlight=result['status'].capitalize())
            return result
        except asyncio.CancelledError:
            p.update(status='cancelled', current_highlight='Cancelled; any dispatched navigation may already have occurred')
            raise
        except Exception:
            p.update(status='failed', current_highlight='Browser operation failed; completion is unverified')
            return {'status': 'failed', 'executed': False, 'requested_satisfied': False,
                    'assistant_reply': 'The browser operation failed. I could not verify completion and have not generated or downloaded any file.'}
        finally:
            p['active'] = False
            p['elapsed_seconds'] = round(time.monotonic()-started, 2)
            if self.running.get(cid) is task:
                self.running.pop(cid, None)
