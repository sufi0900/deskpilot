def evidence_state(output):
    """Transport success is not action success. Retain uncertainty."""
    if not isinstance(output,dict):return 'failed'
    nested=output.get('content')
    if output.get('status') == 'dispatched' and not output.get('error') and not (isinstance(nested,dict) and (nested.get('error') or nested.get('status') in ('failed','partial','rejected','blocked','uncertain','cancelled'))):
        return 'dispatched'
    if output.get('verified') is False or output.get('status') in ('failed','partial','rejected','blocked','uncertain','cancelled') or output.get('error'):
        return 'failed'
    if output.get('status') == 'dispatched' or output.get('dispatched') is True or output.get('launched') is True:
        return 'dispatched'
    content=output.get('content')
    if isinstance(content,dict) and (content.get('verified') is False or content.get('status') in ('failed','partial','rejected','blocked','uncertain','cancelled') or content.get('error')):
        return 'failed'
    return 'completed'
