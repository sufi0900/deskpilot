"""Read-only device diagnostics; never installs, resets or disables an adapter."""
import asyncio,json,os
async def inspect_network_devices():
 if os.name!='nt':raise ValueError('NETWORK_DIAGNOSTIC_FAILED: Windows required.')
 script="$ErrorActionPreference='Stop';$rows=@(Get-CimInstance Win32_PnPEntity -Filter \"PNPClass='Net'\" | Select-Object Name,DeviceID,Status,ConfigManagerErrorCode);ConvertTo-Json -InputObject $rows -Compress"
 try:
  process=await asyncio.create_subprocess_exec('powershell.exe','-NoProfile','-NonInteractive','-Command',script,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.PIPE)
  try:stdout,stderr=await asyncio.wait_for(process.communicate(),20)
  except asyncio.TimeoutError:process.kill();await process.communicate();raise ValueError('NETWORK_DIAGNOSTIC_FAILED: Device inventory timed out.')
  if process.returncode or len(stdout)>200000:raise ValueError('NETWORK_DIAGNOSTIC_FAILED: Windows could not return the device inventory.')
  rows=json.loads(stdout.decode('utf-8-sig'));return {'devices':rows,'note':'Read-only inventory. Problem codes are evidence for diagnosis, not authority to reinstall drivers or reset an adapter.'}
 except (OSError,json.JSONDecodeError) as exc:raise ValueError('NETWORK_DIAGNOSTIC_FAILED: Device inventory unavailable.') from exc
