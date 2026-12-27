# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec bundling DeskPilot's Python FastAPI engine + Chrome Tab Host."""
from pathlib import Path
from PyInstaller.utils.hooks import collect_submodules

ROOT = Path(SPECPATH).resolve().parent
ICON = ROOT / 'assets' / 'deskpilot.ico'

hiddenimports = [
    'uvicorn.logging',
    'uvicorn.loops',
    'uvicorn.loops.auto',
    'uvicorn.loops.asyncio',
    'uvicorn.protocols',
    'uvicorn.protocols.http',
    'uvicorn.protocols.http.auto',
    'uvicorn.protocols.http.h11_impl',
    'uvicorn.protocols.websockets',
    'uvicorn.protocols.websockets.auto',
    'uvicorn.protocols.websockets.websockets_impl',
    'uvicorn.lifespan',
    'uvicorn.lifespan.on',
    'pycaw',
    'comtypes',
    'comtypes.stream',
    'pywinauto',
    'jwt',
    'cryptography',
] + collect_submodules('agent')

datas = []
for rel in (
    'agent/page_text.js',
    'agent/chat_composer.js',
    'agent/chat_message_evidence.js',
    'standing-orders.json',
    'browser-tool-schema.json',
    'tool-registry.json',
    'package.json',
):
    p = ROOT / rel
    if p.is_file():
        datas.append((str(p), str(Path(rel).parent) if '/' in rel else '.'))
for folder in ('knowledge', 'contracts', 'tab-extension'):
    d = ROOT / folder
    if d.is_dir():
        datas.append((str(d), folder))

engine_a = Analysis(
    [str(ROOT / 'agent' / 'engine_main.py')],
    pathex=[str(ROOT)],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['pytest', 'tkinter'],
    noarchive=False,
)

tab_a = Analysis(
    [str(ROOT / 'agent' / 'tab_host.py')],
    pathex=[str(ROOT)],
    binaries=[],
    datas=[],
    hiddenimports=[],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['pytest', 'tkinter', 'playwright', 'fastapi', 'uvicorn', 'PIL'],
    noarchive=False,
)

def _strip_os_crt(binaries):
    """Exclude OS-provided Universal CRT / api-ms-win-* DLLs from the runner so
    Windows 10 / Windows 11 22H2-23H2 machines never load mismatched Server 2025
    ucrtbase.dll (which causes ntdll.dll 0xC0000005 on startup)."""
    kept = []
    for entry in binaries:
        name = Path(entry[0]).name.lower()
        if name.startswith('api-ms-win-') or name in ('ucrtbase.dll', 'ucrtbase_enclave.dll'):
            continue
        kept.append(entry)
    return kept


engine_a.binaries = _strip_os_crt(engine_a.binaries)
tab_a.binaries = _strip_os_crt(tab_a.binaries)

MERGE(
    (engine_a, 'deskpilot-engine', 'deskpilot-engine'),
    (tab_a, 'deskpilot-tab-host', 'deskpilot-tab-host'),
)

engine_exe = EXE(
    PYZ(engine_a.pure),
    engine_a.scripts,
    [],
    exclude_binaries=True,
    name='deskpilot-engine',
    debug=False,
    strip=False,
    upx=False,
    console=True,
    icon=str(ICON) if ICON.is_file() else None,
)

tab_exe = EXE(
    PYZ(tab_a.pure),
    tab_a.scripts,
    [],
    exclude_binaries=True,
    name='deskpilot-tab-host',
    debug=False,
    strip=False,
    upx=False,
    console=True,
    icon=str(ICON) if ICON.is_file() else None,
)

coll = COLLECT(
    engine_exe,
    engine_a.binaries,
    engine_a.datas,
    tab_exe,
    tab_a.binaries,
    tab_a.datas,
    strip=False,
    upx=False,
    name='deskpilot-engine',
)
