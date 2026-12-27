"""Resolve personal web tabs across sharing profiles without switching the default profile."""
import asyncio
import base64
import hashlib
import json
import secrets
from urllib.parse import urlsplit
from pathlib import Path
from .browser_registry import BrowserRegistry
from .browser_targets import find_tabs


async def personal_tabs(root, chrome, body):
    if set(body)-{'operation','query','choice','browser'} or ('choice' in body and not isinstance(body['choice'],dict)) or ('browser' in body and body['browser'] not in ('chrome','edge','brave')):
        raise ValueError('Invalid browser target fields.')
    kind = body.get('operation')
    query = body.get('query', '')
    if kind not in ('presence', 'list', 'count', 'select', 'close', 'capture', 'read', 'note') or not isinstance(query, str) or len(query) > 200:
        raise ValueError('Invalid tab request.')
    profiles = await asyncio.to_thread(BrowserRegistry(root).connections)
    live = [p for p in profiles if p['available'] and p.get('sharing', True)]
    browser = body.get('browser')
    if browser:
        live = [p for p in live if p['browser_name'].casefold() == browser.casefold()]
    if not live:
        return dict(ok=False, code='NO_SHARING_PROFILE', summary='No fresh personal browser connection with sharing enabled. Load tab-extension in this profile, register its extension ID with Install-Tab-Bridge.ps1, then enable sharing and refresh the connection.')
    matches = []
    for profile in live:
        tabs = sorted(profile['tabs'], key=lambda t: (t['windowId'], t.get('index', 0)))
        for tab in tabs:
            if find_tabs({'tabs':[tab]}, query=query)['match_count']:
                matches.append((profile, tab))
    def identity(pair):
        p,t=pair
        return dict(connection=p['connection_id'],session=p['browser_session_id'],window=t['windowId'],tab=t['id'],url_key=t.get('url_key'))
    choice=body.get('choice')
    if choice is not None:
        matches=[pair for pair in matches if identity(pair)==choice and choice.get('url_key')]
    def label(pair):
        p,t = pair
        return f"{t['title']} ({urlsplit(t['url']).hostname}, {p['browser_name']}, {p['profile_label']}, window {t['windowId']}, tab {t.get('index', -1)+1})"
    scope = 'in the connected sharing profiles'
    limited = any(p.get('inventory_truncated') for p in live)
    if kind in ('count','list','presence'):
        count = len(matches)
        windows = {(p['connection_id'],t['windowId']) for p,t in matches}
        summary = f"{'At least ' if limited else ''}{count} matching web tab(s) across {len(windows)} window(s) {scope}."
        if not query and all('normal_tab_count' in p and 'normal_window_count' in p for p in live):
            total=sum(p['normal_tab_count'] for p in live)
            window_count=sum(p['normal_window_count'] for p in live)
            summary=f'{total} tab(s) in {window_count} browser window(s) across {len(live)} connected profile(s). {count} web tab title(s) available.'
        if query and not count:
            summary = f'I found no match for “{query}” in the reported web tabs {scope}.'
        if kind != 'count' and matches:
            summary += '\n' + '\n'.join(label(x) for x in matches[:60])
            if len(matches)>60: summary += f'\nShowing the first 60 of {count}.'
        if limited: summary += ' Inventory is partial.'
        return dict(ok=True, summary=summary, tab_choices=[identity(x) for x in matches[:60]] if kind!='count' else [])
    if kind == 'note':
        if not query and not choice:
            selected = await asyncio.to_thread(BrowserRegistry(root).state)
            if selected and selected.get('connection_id'):
                matches = [pair for pair in matches if pair[0]['connection_id'] == selected['connection_id']]
            elif selected and not selected.get('available'):
                return dict(ok=False, summary='The selected browser profile is disconnected.')
            focused = [pair for pair in matches if pair[1].get('windowFocused')]
            matches = [pair for pair in (focused or matches) if pair[1].get('active')]
        if limited and not choice:
            return dict(ok=False, summary='Browser inventory is partial. Refresh the connected profile and try again.')
        if len(matches) != 1:
            choices = matches[:6]
            prompt = ('Which tab should I save? Reply with its number.\n' +
                      '\n'.join(f'{i}. {label(pair)}' for i, pair in enumerate(choices, 1)))
            return dict(ok=False, summary=prompt if choices else 'No matching readable tab was found in the connected profiles.',
                        tab_choices=[identity(pair) for pair in choices])
        return await read_note(chrome, *matches[0], current=not query and not choice)
    if (not query.strip() and not choice) or (limited and not choice) or len(matches)!=1:
        return dict(ok=False,summary=f'Could not resolve a unique tab for “{query}” {scope}. '+('Inventory is partial.' if limited else '\n'.join(label(x) for x in matches[:6])))
    profile, tab = matches[0]
    result = await chrome.run(kind, str(tab['id']), bound=(profile, tab))
    if not result.get('verified') or result.get('tab_id')!=tab['id'] or result.get('window_id')!=tab['windowId']:
        raise ValueError('Browser did not verify the requested tab identity.')
    content=result.get('content',{})
    if kind=='read':
        return dict(ok=True, summary=label(matches[0])+'\n'+str(content.get('text',''))[:4000])
    if kind=='capture':
        from io import BytesIO
        from PIL import Image
        data=base64.b64decode(content['jpeg'],validate=True)
        with Image.open(BytesIO(data)) as img:
            if img.format!='JPEG': raise ValueError('Invalid capture format.')
            img.load()
        directory=Path(root)/'screenshots'
        directory.mkdir(parents=True,exist_ok=True)
        path=directory/('tab-'+secrets.token_hex(10)+'.jpg')
        with path.open('xb') as out: out.write(data)
        digest=hashlib.sha256(data).hexdigest()
        if hashlib.sha256(path.read_bytes()).hexdigest()!=digest: raise ValueError('Capture write verification failed.')
        return dict(ok=True,summary=f'Captured {label(matches[0])}. Saved to {path.resolve()}',preview='data:image/jpeg;base64,'+content['jpeg'],artifact=dict(verified=True,path=str(path.resolve()),filename=path.name,title='Browser tab screenshot',sha256=digest,format='jpg',bytes=len(data)))
    if kind=='select' and not content.get('window_focused'):
        return dict(ok=False,summary=f'Selected {label(matches[0])}, but Windows did not foreground its window.')
    return dict(ok=True,summary=('Selected ' if kind=='select' else 'Closed ')+label(matches[0])+'.')

async def read_note(chrome, profile, tab, *, current=False):
    """Assemble bounded packets belonging to the same observed document."""
    if not tab.get('url_key'):
        return dict(ok=False, summary='Refresh browser sharing to bind the tab to its current URL.')
    spec = {'scope': 'page_note', 'offset': 0, 'current': current}
    parts = []
    total = None
    while True:
        result = await chrome.run('read', str(tab['id']), json.dumps(spec), bound=(profile, tab))
        if not result.get('verified') or result.get('tab_id') != tab['id'] or result.get('window_id') != tab['windowId']:
            raise ValueError('The browser did not verify the selected tab.')
        part = result.get('content', {})
        if part.get('scope') != 'page_note':
            raise ValueError('Reload the updated tab extension before saving this note.')
        chunk = part.get('text')
        if (not isinstance(chunk, str) or not 0 < len(chunk) <= 16000 or
                part.get('offset') != spec['offset'] or type(part.get('total')) is not int or
                not 0 < part['total'] <= 500000):
            raise ValueError('The browser returned incomplete page data.')
        if total is None:
            total = part['total']
            title = part.get('title') or tab['title']
            spec.update(sha256=part.get('sha256'), document=part.get('document'))
        if (part['total'] != total or part.get('sha256') != spec['sha256'] or
                part.get('document') != spec['document'] or spec['offset'] + len(chunk) > total):
            raise ValueError('The selected page changed during reading.')
        parts.append(chunk)
        spec['offset'] += len(chunk)
        if spec['offset'] == total:
            break
    text = ''.join(parts)
    if not text.strip() or hashlib.sha256(text.encode()).hexdigest() != spec['sha256']:
        raise ValueError('The complete page text could not be verified.')
    return dict(ok=True, title=title, url=tab['url'], text=text, sha256=spec['sha256'])
