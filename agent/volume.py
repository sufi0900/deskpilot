import os

def change_volume(target):
    if os.name!='nt':raise ValueError('Volume control requires Windows.')
    import comtypes
    from pycaw.pycaw import AudioUtilities
    comtypes.CoInitialize()
    try:
        device=AudioUtilities.GetSpeakers();endpoint=device.EndpointVolume
        before=endpoint.GetMasterVolumeLevelScalar()
        if target=='up':level=min(1,before+.1)
        elif target=='down':level=max(0,before-.1)
        else:
            try:level=int(target)/100
            except ValueError:raise ValueError('Choose up, down or a percentage from 0 to 100.')
            if not 0<=level<=1:raise ValueError('Volume percentage must be between 0 and 100.')
        endpoint.SetMasterVolumeLevelScalar(level,None);actual=endpoint.GetMasterVolumeLevelScalar()
        if abs(actual-level)>.02:raise ValueError('Windows did not confirm the volume change.')
        return {'verified':True,'device':device.FriendlyName,'before_percent':round(before*100),'volume_percent':round(actual*100),'note':'Windows default playback endpoint only. This does not change the phone hardware volume.'}
    finally:comtypes.CoUninitialize()
