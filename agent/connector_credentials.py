"""Windows user-bound DPAPI storage. Other platforms stay session-only."""
import ctypes,json,os
from pathlib import Path
class CredentialStore:
    def __init__(self,root):self.path=Path(root)/'GmailCredentials.enc';self.available=os.name=='nt'
    def transform(self,data,decrypt=False):
        if not self.available:raise ValueError('CREDENTIAL_STORAGE_UNAVAILABLE: Persistent credentials require Windows DPAPI.')
        from ctypes import wintypes
        class Blob(ctypes.Structure):_fields_=[('size',wintypes.DWORD),('data',ctypes.POINTER(ctypes.c_ubyte))]
        buffer=ctypes.create_string_buffer(data);source=Blob(len(data),ctypes.cast(buffer,ctypes.POINTER(ctypes.c_ubyte)));out=Blob();lib=ctypes.WinDLL('crypt32',use_last_error=True)
        fn=lib.CryptUnprotectData if decrypt else lib.CryptProtectData
        fn.argtypes=[ctypes.POINTER(Blob),ctypes.c_void_p,ctypes.c_void_p,ctypes.c_void_p,ctypes.c_void_p,wintypes.DWORD,ctypes.POINTER(Blob)];fn.restype=wintypes.BOOL
        if not fn(ctypes.byref(source),None,None,None,None,1,ctypes.byref(out)):raise ValueError('CREDENTIAL_STORAGE_UNAVAILABLE: Windows credential encryption failed.')
        kernel=ctypes.WinDLL('kernel32');kernel.LocalFree.argtypes=[ctypes.c_void_p];kernel.LocalFree.restype=ctypes.c_void_p
        try:return ctypes.string_at(out.data,out.size)
        finally:kernel.LocalFree(out.data)
    def load(self):
        if not self.path.exists():return None
        return json.loads(self.transform(self.path.read_bytes(),True))
    def save(self,data):
        self.path.parent.mkdir(exist_ok=True,parents=True);temporary=self.path.with_suffix('.tmp');temporary.write_bytes(self.transform(json.dumps(data).encode()));os.replace(temporary,self.path)
    def clear(self):self.path.unlink(missing_ok=True)
