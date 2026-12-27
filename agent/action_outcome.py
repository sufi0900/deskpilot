"""Bounded, read-only observations after a browser action. Never dispatch on retry."""
import asyncio
from time import monotonic


async def wait_for_observation(read, ready, timeout, interval=0.35):
    deadline = monotonic() + timeout
    last = None
    while (remaining := deadline - monotonic()) > 0:
        try:
            sample = await asyncio.wait_for(read(), remaining)
            if sample is not None:
                last = sample
                if ready(sample):
                    break
        except (ValueError, asyncio.CancelledError):
            raise
        except Exception:
            # A page can briefly have no execution context during navigation.
            pass
        await asyncio.sleep(min(interval, max(0, deadline-monotonic())))
    return last


def recorded_output(record):
    if record.get('output_to_check'):
        return record['output_to_check']
    outputs = {a['path']:a for a in record.get('artifacts',[]) if a.get('kind') in
               ('downloaded_file','saved_disk_file','exported_data_file') and a.get('verified') and a.get('path') and a.get('sha256')}
    return next(iter(outputs.values())) if len(outputs)==1 else None


def check_output(artifact):
    """Compare a previously produced file with its recorded size and digest."""
    from pathlib import Path
    from hashlib import sha256
    path=Path(artifact['path'])
    state='unavailable'
    try:
        if path.is_file() and not path.is_symlink():
            state='changed'
            if path.stat().st_size==artifact['bytes']:
                digest=sha256()
                with path.open('rb') as reader:
                    for chunk in iter(lambda:reader.read(1024*1024),b''):
                        digest.update(chunk)
                if digest.hexdigest()==artifact['sha256']:
                    state='matches'
    except OSError:
        state='unavailable'
    return {'action_performed':'inspect_output','file_state':state,'filename':path.name,
            **({'artifact':artifact} if state=='matches' else {})}
