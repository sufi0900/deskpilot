"""Read-only Windows endpoint catalog; no guessed default-device changes."""
import os

def audio_devices():
    if os.name!='nt':raise ValueError('Audio endpoint inspection requires Windows.')
    import winreg
    rows=[]
    for direction,branch in [('input','Capture'),('output','Render')]:
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,r'SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio'+'\\'+branch) as catalog:
                for index in range(winreg.QueryInfoKey(catalog)[0]):
                    id=winreg.EnumKey(catalog,index)
                    with winreg.OpenKey(catalog,id) as endpoint:
                        try:state=winreg.QueryValueEx(endpoint,'DeviceState')[0]
                        except OSError:state=None
                        name=None
                        try:
                            with winreg.OpenKey(endpoint,'Properties') as properties:name=winreg.QueryValueEx(properties,'{a45c254e-df1c-4efd-8020-67d146a850e0},14')[0]
                        except OSError:pass
                        rows.append({'id':id,'direction':direction,'name':name,'state':state,'active':state==1})
        except OSError:pass
    return {'devices':rows,'note':'Registered audio endpoints; current per-app/default selection is not inferred. Open sound/microphone settings and inspect fresh UI controls to change supported settings.'}
