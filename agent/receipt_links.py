"""Display links for browser receipts. Full navigation evidence stays in the journal."""
import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

# Match Markdown links before bare addresses so a rewritten link is never nested.
ADDRESS = r'https?://(?:[^\s()<>\[\]]|\([^\s()<>]*\))+'
LINK = re.compile(r'(?P<code>`{1,3}[^`]*?`{1,3})|\[(?P<label>[^\]\n]*)\]\((?P<target>'+ADDRESS+r')\)|(?P<bare>'+ADDRESS+r')', re.I)
PRIVATE_PARAMETER = re.compile(r'(?:token|signature|credential|session|password|secret|auth|^code$|^sig$)', re.I)
TRACKING = {'sca_esv','sxsrf','ei','ved','iflsig','gs_lp','sclient','sei','source','uact','oq','gclid','fbclid'}


def display_link(address, label=None):
    try:
        parts = urlsplit(address)
        host = parts.hostname or ''
        if parts.scheme not in ('http','https') or not host:
            return 'the page'
        name = host.removeprefix('www.')
        site = {'google.com':'Google','bing.com':'Bing','duckduckgo.com':'DuckDuckGo'}.get(name)
        if parts.path.startswith('/sorry/') and site == 'Google':
            return 'Google’s verification page'
        clean_lbl = re.sub(r'[\[\]\r\n]+', ' ', str(label or '')).strip()
        readable = clean_lbl if clean_lbl and not re.search(r'https?://',clean_lbl,re.I) else site or name
        params = parse_qsl(parts.query, keep_blank_values=True)
        if parts.username or parts.password or any(PRIVATE_PARAMETER.search(k) for k,_ in params):
            return readable
        if site and parts.path in ('/search','/','/html/'):
            params = [(k,v) for k,v in params if k not in TRACKING and not k.startswith('utm_')]
            address = urlunsplit((parts.scheme,parts.netloc,parts.path,urlencode(params),''))
        if len(address)>480:
            return readable
        return '['+readable+']('+address.replace('(','%28').replace(')','%29')+')'
    except ValueError:
        return 'the page'


def readable_receipt(text):
    def replace(match):
        code, label, target, bare = match.groups()
        if code:
            return readable_receipt(code.strip('`')) if '://' in code else code
        if target:
            return display_link(target, label)
        address = bare.rstrip('.,;!')
        return display_link(address) + bare[len(address):]
    return LINK.sub(replace, text)
