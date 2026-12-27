"""Exclusive local Engine ownership. Never steal based on an elapsed timer."""
import os,secrets
from pathlib import Path

class RuntimeLease:
    def __init__(self,root):
        self.owner_id=secrets.token_hex(16);self.handle=None
        path=Path(root)/'task-engine.lock'
        handle=path.open('a+b')
        try:
            if path.stat().st_size==0:handle.write(b'0');handle.flush()
            handle.seek(0)
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(handle.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(handle.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError as exc:
            handle.close()
            raise ValueError('ENGINE_ALREADY_RUNNING: Another task engine owns this data folder. Close that instance before starting another.') from exc
        self.handle=handle
    def close(self):
        handle=self.handle
        if handle is None:return
        self.handle=None
        try:
            handle.seek(0)
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(handle.fileno(),msvcrt.LK_UNLCK,1)
            else:
                import fcntl
                fcntl.flock(handle.fileno(),fcntl.LOCK_UN)
        finally:handle.close()
    def __del__(self):self.close()
