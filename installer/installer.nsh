; Custom NSIS configuration for DeskPilot
; Defaults interactive installations to C:\DeskPilot while always preserving
; explicit /D=<path> overrides used by silent in-app auto-updates.

!ifndef BUILD_UNINSTALLER
Function _dp_contains_temp
  Exch $R0 ; input path
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  StrLen $R1 $R0
  StrCpy $R2 0
  StrCpy $R3 "0"
  _dp_loop:
    IntCmp $R2 $R1 _dp_done _dp_cont _dp_done
  _dp_cont:
    StrCpy $R4 $R0 6 $R2
    StrCmp $R4 "\Temp\" _dp_found
    IntOp $R2 $R2 + 1
    Goto _dp_loop
  _dp_found:
    StrCpy $R3 "1"
  _dp_done:
    StrCpy $R0 $R3
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Exch $R0 ; leave result on top of stack
FunctionEnd
!endif

!macro customInit
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${Silent}
      ${If} $INSTDIR == ""
      ${OrIf} $INSTDIR == "$LOCALAPPDATA\Programs\DeskPilot"
      ${OrIf} $INSTDIR == "$PROGRAMFILES64\DeskPilot"
      ${OrIf} $INSTDIR == "$PROGRAMFILES\DeskPilot"
        StrCpy $INSTDIR "C:\DeskPilot"
      ${Else}
        Push $INSTDIR
        Call _dp_contains_temp
        Pop $R9
        ${If} $R9 == "1"
          StrCpy $INSTDIR "C:\DeskPilot"
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !endif
!macroend
