"""Native settings launch with truthful process/window evidence; no elevation bypass."""
import asyncio,os,subprocess
from pathlib import Path

async def open_settings(page,windows,launch=None,startfile=None,system=None,wait=None):
    if os.name!='nt' and launch is None:raise ValueError('PC settings requires Windows.')
    uris={'sound':'ms-settings:sound','microphone':'ms-settings:sound-devices','apps':'ms-settings:appsfeatures','storage':'ms-settings:storagesense','devices':'ms-settings:bluetooth','network':'ms-settings:network-status'}
    spawn=launch or subprocess.Popen;open_uri=startfile or getattr(os,'startfile',None)
    try:
        if page in uris:
            open_uri(uris[page]);return {'status':'dispatched','page':page,'launch_requested':True,'note':'Settings launch requested; no selected device or setting change is inferred.'}
        if page=='control_panel':process=spawn(['control.exe'])
        elif page=='device_manager':
            folder=Path(system or os.environ.get('SystemRoot',r'C:\Windows'))/'System32';console=folder/'devmgmt.msc';mmc=folder/'mmc.exe'
            if not mmc.is_file() or not console.is_file():raise ValueError('SETTINGS_LAUNCH_FAILED: Device Manager files are absent from Windows System32.')
            process=spawn([str(mmc),str(console)])
        else:raise ValueError('INVALID_TARGET: Choose a supported settings page.')
    except OSError as exc:
        code=getattr(exc,'winerror',None) or exc.errno
        raise ValueError('SETTINGS_LAUNCH_FAILED: Windows rejected launch; OS code '+str(code)+'. No assumption of missing administrator permission.') from exc
    for _ in range(10):
        try:rows=windows()[1]
        except ValueError:rows=[]
        matching=[r for r in rows if r['pid']==process.pid]
        if matching:return {'status':'completed','verified':True,'page':page,'pid':process.pid,'windows':matching,'note':'A window of the launched process was observed. Foreground and settings changes are separate outcomes.'}
        if process.poll() is not None:
            return {'status':'dispatched','page':page,'pid':process.pid,'exit_code':process.returncode,'note':'Launcher exited; no target window was verified. It may have delegated to an existing process. Inspect current windows before retrying.'}
        await (wait or asyncio.sleep)(.2)
    return {'status':'dispatched','page':page,'pid':process.pid,'note':'Process launched, but its window was not observed within two seconds. Do not claim Device Manager is visible.'}
