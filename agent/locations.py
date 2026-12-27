"""Discover the current Windows user's folders; never guess a username."""
import os
from pathlib import Path

def known_locations():
    if os.name!='nt':return {}
    import winreg
    keys={'desktop':'Desktop','documents':'Personal','downloads':'{374DE290-123F-4565-9164-39C4925E467B}','videos':'My Video','pictures':'My Pictures','music':'My Music','screenshots':'{B7BEDE81-DF94-4682-A7D8-57A52620B86F}'}
    result={'profile':str(Path.home()),'appdata':os.environ.get('APPDATA',''),'local_appdata':os.environ.get('LOCALAPPDATA','')}
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,r'Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders') as key:
            for label,name in keys.items():
                try:result[label]=os.path.expandvars(winreg.QueryValueEx(key,name)[0])
                except OSError:pass
    except OSError:pass
    if 'screenshots' not in result and result.get('pictures'):
        candidate=Path(result['pictures'])/'Screenshots'
        if candidate.is_dir():result['screenshots']=str(candidate)
    result['appdata_root']=str(Path(result['appdata']).parent) if result['appdata'] else ''
    return {k:v for k,v in result.items() if v and Path(v).is_dir()}
