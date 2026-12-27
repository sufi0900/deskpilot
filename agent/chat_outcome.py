"""Find an outgoing message and its adjacent reply in the original conversation."""
from pathlib import Path
import re
from time import monotonic
from urllib.parse import urlsplit
from .action_outcome import wait_for_observation

EVIDENCE = Path(__file__).with_name('chat_message_evidence.js').read_text(encoding='utf-8')
WAIT_SECONDS = 14


def conversation_path(address):
    url = urlsplit(address)
    if url.scheme!='https' or url.netloc not in ('chatgpt.com','www.chatgpt.com'):
        return None
    path = url.path.rstrip('/') or '/'
    if path=='/' or re.fullmatch(r'/g/[^/]+|(?:/g/[^/]+)?/(?:c|uc)/[^/]+',path):
        return path
    return None


async def capture_send_anchor(page, text):
    path = conversation_path(page.url)
    before = await page.evaluate(EVIDENCE, {'text':text})
    if not path or not isinstance(before,dict) or conversation_path(page.url)!=path or (before['path'].rstrip('/') or '/')!=path:
        raise ValueError('TARGET_CHANGED: The conversation changed before sending.')
    return {'origin_path':path,'document_id':before['document_id'],'occurrence':before['count']+1}


async def observe_chat_outcome(page, text, anchor, *, initial=False, timeout=None):
    anchor = dict(anchor)
    # Old releases recorded the final thread URL, but no pre-send message count.
    # A unique pair there is visible evidence, not proof that the send created it.
    legacy = not anchor.get('occurrence')
    latest = {}
    steady_text = None
    changed_at = None

    async def read():
        nonlocal steady_text, changed_at
        path = conversation_path(page.url)
        bound = anchor.get('thread_path') or anchor.get('origin_path')
        if not bound or not path:
            raise ValueError('TARGET_CHANGED: Cannot identify the original conversation.')
        landing = bound=='/' or bool(bound and re.fullmatch(r'/g/[^/]+',bound))
        same_flow = path and re.fullmatch(r'(?:/g/[^/]+)?/(?:c|uc)/[^/]+',path) and (bound=='/' or path.startswith(bound+'/') or path.startswith('/c/'))
        if path!=bound and not (initial and landing and same_flow):
            raise ValueError('TARGET_CHANGED: The original conversation is no longer in this tab.')
        sample = await page.evaluate(EVIDENCE,{'text':text,'occurrence':anchor.get('occurrence',1),'messageId':anchor.get('message_id','')})
        if not isinstance(sample,dict) or (sample['path'].rstrip('/') or '/')!=path or conversation_path(page.url)!=path:
            return None
        if landing and (legacy or (not initial and sample.get('document_id')!=anchor.get('document_id'))):
            raise ValueError('TARGET_CHANGED: Cannot link the current thread to that send.')
        if not landing or path!=bound:
            anchor['thread_path']=path
        if not sample['matched'] or (not anchor.get('message_id') and sample['count']!=anchor.get('occurrence',1)):
            return None
        if legacy and not sample.get('reply'):
            return None
        if sample.get('message_id'):
            anchor['message_id']=sample['message_id']
        reply = sample.get('reply','').strip()
        if reply!=steady_text or sample.get('streaming'):
            steady_text,changed_at=reply,monotonic()
        stable = bool(reply and not sample.get('streaming') and (sample.get('complete') or monotonic()-changed_at>=1.4))
        latest.update(submission_status='visible_pair' if legacy else 'confirmed',
                      reply_state='visible' if stable else 'partial' if reply else 'pending',
                      reply_text=reply,reply_truncated=bool(sample.get('truncated')))
        return stable

    try:
        await wait_for_observation(read,bool,WAIT_SECONDS if timeout is None else timeout)
    except ValueError:
        if not initial:
            raise
    return {'submission_status':'unconfirmed','reply_state':'unseen',**latest,'send_anchor':anchor}
