import sys,types
from pathlib import Path
import pytest
from agent import locations,volume

def test_known_folders_use_registered_paths_without_guessed_username(tmp_path,monkeypatch):
    redirected=tmp_path/'My redirected videos';redirected.mkdir()
    class Key:
        def __enter__(self):return self
        def __exit__(self,*args):pass
    fake=types.SimpleNamespace(HKEY_CURRENT_USER=1,OpenKey=lambda *a:Key())
    def query(key,name):
        if name=='My Video':return (str(redirected),1)
        raise OSError()
    fake.QueryValueEx=query;monkeypatch.setitem(sys.modules,'winreg',fake)
    monkeypatch.setattr(locations,'os',types.SimpleNamespace(name='nt',environ={},path=types.SimpleNamespace(expandvars=lambda v:v)))
    result=locations.known_locations();assert result['videos']==str(redirected);assert 'downloads' not in result

def test_volume_change_verifies_default_endpoint_and_bounds(monkeypatch):
    class Endpoint:
        value=.4
        def GetMasterVolumeLevelScalar(self):return self.value
        def SetMasterVolumeLevelScalar(self,x,_):self.value=x
    endpoint=Endpoint();device=types.SimpleNamespace(EndpointVolume=endpoint,FriendlyName='Virtual Output')
    monkeypatch.setattr(volume,'os',types.SimpleNamespace(name='nt'))
    monkeypatch.setitem(sys.modules,'comtypes',types.SimpleNamespace(CoInitialize=lambda:None,CoUninitialize=lambda:None))
    monkeypatch.setitem(sys.modules,'pycaw',types.ModuleType('pycaw'))
    monkeypatch.setitem(sys.modules,'pycaw.pycaw',types.SimpleNamespace(AudioUtilities=types.SimpleNamespace(GetSpeakers=lambda:device)))
    assert volume.change_volume('up')['volume_percent']==50
    assert volume.change_volume('20')['volume_percent']==20
    with pytest.raises(ValueError):volume.change_volume('110')
