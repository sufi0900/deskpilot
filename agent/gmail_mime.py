"""Bounded semantic MIME editing; attachment bytes and threading headers are preserved."""
import base64,hashlib,html,re
from email import policy
from email.parser import BytesParser
from email.message import EmailMessage
from email.utils import getaddresses

HEADERS={'recipient':'To','cc':'Cc','bcc':'Bcc','subject':'Subject'}
ALLOWED=set(HEADERS)|{'body'}
def decode(raw):
    if not isinstance(raw,str) or len(raw)>14*1024*1024:raise ValueError('MIME_LIMIT: Draft exceeds the bounded raw-message size.')
    try:data=base64.b64decode(raw+'='*(-len(raw)%4),altchars=b'-_',validate=True)
    except Exception as e:raise ValueError('MIME_INVALID: Gmail returned invalid raw data.') from e
    msg=BytesParser(policy=policy.default).parsebytes(data)
    if any(p.get_content_type()=='message/rfc822' or p.is_multipart() and p.get_content_disposition()=='attachment' for p in msg.walk()):raise ValueError('MIME_UNSUPPORTED: Attached messages and multipart attachment bundles require manual review.')
    if msg.defects or any(p.get_content_type() in ('multipart/signed','multipart/encrypted') for p in msg.walk()):raise ValueError('MIME_UNSUPPORTED: Malformed, signed or encrypted drafts cannot be edited here.')
    return msg,data

def encode(msg):return base64.urlsafe_b64encode(msg.as_bytes(policy=policy.SMTP)).decode().rstrip('=')
def text_parts(msg):return [p for p in msg.walk() if not p.is_multipart() and not p.get_filename() and p.get_content_disposition()!='attachment' and p.get_content_type() in ('text/plain','text/html')]
def body_value(part):
    try:return part.get_content().replace('\r\n','\n').removesuffix('\n')
    except Exception as e:raise ValueError('MIME_UNSUPPORTED: The draft text encoding is unsupported.') from e

def view(msg):
    attachments=[]
    for p in msg.walk():
        if p.is_multipart():continue
        if p.get_filename() or p.get_content_disposition()=='attachment' or p.get_content_type() not in ('text/plain','text/html'):
            data=p.get_payload(decode=True) or b'';attachments.append({'name':p.get_filename(),'content_type':p.get_content_type(),'content_id':str(p.get('Content-ID','')),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
    parts=text_parts(msg);plain=next((p for p in parts if p.get_content_type()=='text/plain'),None);chosen=plain if plain is not None else next(iter(parts),None)
    return {'fields':{**{key:str(msg.get(header,'')) for key,header in HEADERS.items()},'body':body_value(chosen) if chosen is not None else ''},'body_format':chosen.get_content_type() if chosen is not None else 'text/plain','attachments':attachments,'thread_headers':{h:msg.get_all(h,[]) for h in ('From','Reply-To','In-Reply-To','References','Message-ID')},'ready_for_manual_send':bool(str(msg.get('To','')).strip()),'note':'Draft content only. Empty fields may be intentional; sending remains disabled.'}

def validate(changes):
    if not isinstance(changes,list) or not 1<=len(changes)<=5:raise ValueError('INVALID_ARGUMENTS: Supply one to five distinct Gmail field operations.')
    seen=set()
    for op in changes:
        if not isinstance(op,dict) or set(op)-{'field','operation','value'} or op.get('field') not in ALLOWED or op.get('operation') not in ('replace','append','clear'):raise ValueError('INVALID_ARGUMENTS: Use typed draft field operations.')
        if op['field'] in seen:raise ValueError('INVALID_ARGUMENTS: One operation per draft field.')
        seen.add(op['field']);value=op.get('value','')
        if not isinstance(value,str) or len(value)>16000:raise ValueError('INVALID_ARGUMENTS: Draft field text exceeds its bound.')
        if op['operation']=='clear' and value:raise ValueError('INVALID_ARGUMENTS: Clear cannot include replacement text.')
        if op['operation']!='clear' and 'value' not in op:raise ValueError('INVALID_ARGUMENTS: An explicit replacement/append value is required.')
        if op['field']!='body' and ('\r' in value or '\n' in value):raise ValueError('MIME_INVALID: Header line injection is not allowed.')
        if op['field'] in ('recipient','cc','bcc') and op['operation']=='append':raise ValueError('INVALID_ARGUMENTS: Replace the explicit recipient list rather than concatenate addresses.')
        if op['field'] in ('recipient','cc','bcc') and value:
            addresses=getaddresses([value])
            if not addresses or any(not re.fullmatch(r'[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+',address) for _,address in addresses):raise ValueError('MIME_INVALID: Use valid explicit email addresses.')

def set_body(part,value,subtype):
    kept={h:part.get_all(h,[]) for h in ('Content-ID','Content-Location','Content-Disposition')}
    part.set_content(value,subtype=subtype,charset='utf-8')
    for h,values in kept.items():
        if h in part:del part[h]
        for v in values:part[h]=v

def update(msg,changes):
    validate(changes)
    for op in changes:
        field=op['field'];value=op.get('value','');mode=op['operation']
        if field in HEADERS:
            header=HEADERS[field];old=str(msg.get(header,''));value='' if mode=='clear' else old+value if mode=='append' else value
            if header in msg:del msg[header]
            if value:msg[header]=value
        else:
            parts=text_parts(msg);plain=[p for p in parts if p.get_content_type()=='text/plain'];html_parts=[p for p in parts if p.get_content_type()=='text/html']
            if len(plain)>1 or len(html_parts)>1:raise ValueError('MIME_UNSUPPORTED: Multiple text bodies require a reviewed MIME editor.')
            if mode=='append' and not plain and html_parts:raise ValueError('MIME_UNSUPPORTED: HTML-only body append is not supported; request an explicit replacement.')
            value='' if mode=='clear' else (plain[0].get_content().replace('\r\n','\n') if plain else '')+value if mode=='append' else value
            if not parts:
                if msg.is_multipart():raise ValueError('MIME_UNSUPPORTED: No identifiable editable text body exists.')
                msg.set_content(value)
            for p in plain:set_body(p,value,'plain')
            for p in html_parts:set_body(p,'<div>'+html.escape(value).replace('\n','<br>')+'</div>','html')
    return msg

def make(account_email,operation_id,changes):
    msg=EmailMessage();msg['From']=account_email;msg['Message-ID']='<'+operation_id+'@pcvoiceagent.local>';msg.set_content('');return update(msg,changes)

def fingerprint(raw):return hashlib.sha256(decode(raw)[1]).hexdigest()
